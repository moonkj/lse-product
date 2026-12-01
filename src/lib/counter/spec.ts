/**
 * 경쟁 대응 — 사양으로 자사 대응 제품 찾기 (2026-12-01 사용자: "제품스펙이나 사양 넣으면 자사 대응 가능 제품 표기", "대응이 안 되면 개발이 필요하다고 알려 주기")
 *
 * 입력 예: "MCCB 3P 250A 50kA", "ACB 4000A 100kA", "VCB 24kV 630A 25kA", "인버터 37kW", "ELCB 30mA", "몰드변압기 2000kVA"
 *  1) 제품 종류: 경쟁 대응 사전(matchText)으로 기기를 찾는다 (직접 걸린 기기만).
 *  2) 숫자 사양: A·AF·kA·kV/V·P(극)·kW·kVA/MVA·mA 를 읽는다.
 *  3) 그 기기의 자사 제품 중 사양 데이터(specs.json)가 있는 제품·옵션마다 비교:
 *     - 전류·차단전류·전압·출력·용량 = 요청값 ≤ 카탈로그 최대값이면 충족
 *     - 극수·감도전류 = 카탈로그 목록에 있으면 충족
 *     - 그 사양이 데이터에 없으면 '확인 필요' (충족으로 치지 않음)
 * 결과는 카탈로그 대표 정격 기준의 참고이며, 최종 대응 여부는 사업부 확인이 필요하다.
 */
import { resolveProducts, type SpecsMap } from '../../data/load';
import type { AppData } from '../../data/load';
import type { EquipmentType, Product, SpecItem } from '../schema';
import { matchText } from './match';

export type SpecField = 'current' | 'frame' | 'breaking' | 'voltage' | 'poles' | 'power' | 'capacity' | 'sensitivity';

export interface SpecRequest {
  field: SpecField;
  value: number;
  /** 화면 표기 (예: '250A', '24kV') */
  text: string;
}

export const FIELD_LABEL: Record<SpecField, string> = {
  current: '정격전류',
  frame: '프레임',
  breaking: '정격차단전류',
  voltage: '정격전압',
  poles: '극수',
  power: '전동기 출력',
  capacity: '용량',
  sensitivity: '정격감도전류',
};

/** 사양 키 → 비교 항목 */
const KEY_FIELD: Record<string, SpecField> = {
  ratedCurrent: 'current',
  frame: 'frame',
  breakingCapacity: 'breaking',
  ratedVoltage: 'voltage',
  poles: 'poles',
  motorPower: 'power',
  capacity: 'capacity',
  distributionCapacity: 'capacity',
  sensitivity: 'sensitivity',
};

const num = (s: string) => Number(s.replace(/,/g, ''));

/** 입력에서 숫자 사양을 읽는다 */
export function parseSpecs(q: string): SpecRequest[] {
  const out: SpecRequest[] = [];
  const t = q.replace(/,(?=\d{3})/g, '');
  const push = (field: SpecField, value: number, text: string) => {
    if (Number.isFinite(value) && value > 0 && !out.some((r) => r.field === field)) out.push({ field, value, text });
  };
  for (const m of t.matchAll(/(\d+(?:\.\d+)?)\s*ka(?![a-z])/gi)) push('breaking', num(m[1]), `${m[1]}kA`);
  for (const m of t.matchAll(/(\d+(?:\.\d+)?)\s*ma(?![a-z])/gi)) push('sensitivity', num(m[1]), `${m[1]}mA`);
  for (const m of t.matchAll(/(\d+(?:\.\d+)?)\s*af(?![a-z])/gi)) push('frame', num(m[1]), `${m[1]}AF`);
  for (const m of t.matchAll(/(?<![kKmM\d.])(\d+(?:\.\d+)?)\s*(?:a|at)(?![a-z])/gi)) push('current', num(m[1]), `${m[1]}A`);
  for (const m of t.matchAll(/(\d+(?:\.\d+)?)\s*kv(?!a)(?![a-z])/gi)) push('voltage', num(m[1]) * 1000, `${m[1]}kV`);
  for (const m of t.matchAll(/(?<![kK\d.])(\d+(?:\.\d+)?)\s*v(?![a-z])/gi)) push('voltage', num(m[1]), `${m[1]}V`);
  for (const m of t.matchAll(/(\d)\s*(?:p(?![a-z])|극)/gi)) push('poles', num(m[1]), `${m[1]}P`);
  for (const m of t.matchAll(/(\d+(?:\.\d+)?)\s*kw(?![a-z])/gi)) push('power', num(m[1]), `${m[1]}kW`);
  for (const m of t.matchAll(/(\d+(?:\.\d+)?)\s*mva(?![a-z])/gi)) push('capacity', num(m[1]) * 1000, `${m[1]}MVA`);
  for (const m of t.matchAll(/(\d+(?:\.\d+)?)\s*kva(?![a-z])/gi)) push('capacity', num(m[1]), `${m[1]}kVA`);
  return out;
}

/** 사양 값 문자열의 숫자들 (단위 환산: kV → V) */
function valuesOf(it: SpecItem, field: SpecField): number[] {
  const unit = (it.unit ?? '').toLowerCase();
  // 괄호 안 조건(예: '65 (690/600/550V)')의 전압 숫자는 빼고 본값만
  const main = it.value.replace(/\([^)]*\)/g, ' ');
  let ns = [...main.matchAll(/\d+(?:\.\d+)?/g)].map((m) => num(m[0]));
  if (field === 'voltage' && unit.startsWith('kv')) ns = ns.map((n) => n * 1000);
  if (field === 'capacity' && unit.startsWith('mva')) ns = ns.map((n) => n * 1000);
  return ns;
}

export type Verdict = 'ok' | 'fail' | 'unknown';
export interface FieldCheck {
  field: SpecField;
  verdict: Verdict;
  /** 카탈로그 값 표기 (예: '최대 50kA') */
  have?: string;
  /** 가까운 정도 0~1 (충족 1, 숫자 미충족 = 최대값/요청값, 목록 미충족 0) — 미충족 중 '가장 가까운' 고르기용 */
  closeness: number;
}
export interface OptionResult {
  productId: string;
  variantId?: string;
  variantLabel?: string;
  checks: FieldCheck[];
  verdict: Verdict;
  closeness: number;
}
export interface ProductResult {
  product: Product;
  eq: EquipmentType;
  /** 가장 잘 맞는 옵션 순 */
  options: OptionResult[];
  verdict: Verdict;
  closeness: number;
}
export interface SpecSearch {
  requests: SpecRequest[];
  equipment: EquipmentType[];
  results: ProductResult[];
  /** 제품 종류는 찾았지만 사양 데이터가 있는 자사 제품이 없음 */
  noSpecData: EquipmentType[];
}

const UNIT_TEXT: Record<SpecField, (n: number) => string> = {
  current: (n) => `${n}A`,
  frame: (n) => `${n}AF`,
  breaking: (n) => `${n}kA`,
  voltage: (n) => (n >= 1000 ? `${+(n / 1000).toFixed(2)}kV` : `${n}V`),
  poles: (n) => `${n}P`,
  power: (n) => `${n}kW`,
  capacity: (n) => (n >= 1000 ? `${+(n / 1000).toFixed(2)}MVA` : `${n}kVA`),
  sensitivity: (n) => `${n}mA`,
};

function checkOne(items: SpecItem[], req: SpecRequest): FieldCheck {
  const vals = items.filter((it) => KEY_FIELD[it.key] === req.field).flatMap((it) => valuesOf(it, req.field));
  if (vals.length === 0) return { field: req.field, verdict: 'unknown', closeness: 0.5 };
  if (req.field === 'poles' || req.field === 'sensitivity') {
    const set = [...new Set(vals)].sort((a, b) => a - b);
    const hit = set.includes(req.value);
    return { field: req.field, verdict: hit ? 'ok' : 'fail', have: set.map(UNIT_TEXT[req.field]).join('·'), closeness: hit ? 1 : 0 };
  }
  const max = Math.max(...vals);
  return { field: req.field, verdict: req.value <= max ? 'ok' : 'fail', have: `최대 ${UNIT_TEXT[req.field](max)}`, closeness: Math.min(1, max / req.value) };
}

const rank = (v: Verdict) => (v === 'ok' ? 0 : v === 'unknown' ? 1 : 2);
/** 판정 순, 같은 판정이면 더 가까운 것 먼저 */
const order = (a: { verdict: Verdict; closeness: number }, b: { verdict: Verdict; closeness: number }) => rank(a.verdict) - rank(b.verdict) || b.closeness - a.closeness;
const closenessOf = (cs: FieldCheck[]) => (cs.length ? cs.reduce((p, c) => p * c.closeness, 1) : 0);
const combine = (cs: FieldCheck[]): Verdict => (cs.some((c) => c.verdict === 'fail') ? 'fail' : cs.every((c) => c.verdict === 'ok') ? 'ok' : 'unknown');

export function searchBySpec(q: string, specs: SpecsMap, data: AppData): SpecSearch {
  const requests = parseSpecs(q);
  const hits = matchText(q).hits.filter((h) => !h.adjacentTo && !h.companionOf);
  const equipment = hits.map((h) => data.equipmentTypeById.get(h.eq)).filter((e): e is EquipmentType => !!e);
  const results: ProductResult[] = [];
  const noSpecData: EquipmentType[] = [];
  for (const eq of equipment) {
    let found = 0;
    for (const product of resolveProducts(eq, data)) {
      const sp = specs.get(product.id);
      if (!sp) continue;
      found += 1;
      const opts = sp.variants?.length ? sp.variants.map((v) => ({ id: v.id, label: v.label, items: [...sp.items, ...v.items] })) : [{ id: undefined, label: undefined, items: sp.items }];
      const options: OptionResult[] = opts
        .map((o) => {
          const checks = requests.map((r) => checkOne(o.items, r));
          return { productId: product.id, variantId: o.id, variantLabel: o.label, checks, verdict: combine(checks), closeness: closenessOf(checks) };
        })
        .sort(order);
      results.push({ product, eq, options, verdict: options[0]?.verdict ?? 'unknown', closeness: options[0]?.closeness ?? 0 });
    }
    if (found === 0) noSpecData.push(eq);
  }
  results.sort(order);
  return { requests, equipment, results, noSpecData };
}

// ───────── 여러 줄·파일 분석 ─────────

export type ItemVerdict = 'ok' | 'unknown' | 'dev' | 'incomplete';
export interface SpecLineResult {
  /** 원문 줄 (전체 분석이면 '파일 전체') */
  line: string;
  search: SpecSearch;
  verdict: ItemVerdict;
}

/** 한 검색 결과의 판정: 대응 가능 / 확인 필요 / 개발 필요 / 종류·사양 부족 */
export function verdictOf(s: SpecSearch): ItemVerdict {
  if (s.equipment.length === 0 || s.requests.length === 0) return 'incomplete';
  if (s.results.some((r) => r.verdict === 'ok')) return 'ok';
  if (s.results.some((r) => r.verdict === 'unknown') || (s.noSpecData.length > 0 && s.equipment.some((e) => e.coverage === 'owned' || e.coverage === 'partial'))) return 'unknown';
  return 'dev';
}

/**
 * 붙여 넣은 글·파일 글자 분석. 줄마다 제품 종류와 사양 숫자가 함께 있으면 그 줄을 한 항목으로 (견적·사양 목록),
 * 그런 줄이 없으면 글 전체를 한 제품의 사양서로 보고 한 번에 판단.
 */
export function analyzeSpecText(text: string, specs: SpecsMap, data: AppData, maxItems = 60): SpecLineResult[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/[,;](?!\d{3})/g, ' ').replace(/\s+/g, ' ').trim())
    .filter((l) => l.length >= 3 && l.length <= 300);
  const seen = new Set<string>();
  const items: SpecLineResult[] = [];
  for (const line of lines) {
    if (seen.has(line) || items.length >= maxItems) continue;
    const search = searchBySpec(line, specs, data);
    if (search.equipment.length > 0 && search.requests.length > 0) {
      seen.add(line);
      items.push({ line, search, verdict: verdictOf(search) });
    }
  }
  if (items.length > 0) return items;
  const whole = text.replace(/\s+/g, ' ').slice(0, 20000);
  const search = searchBySpec(whole, specs, data);
  return [{ line: lines.length > 1 ? '입력 전체' : whole, search, verdict: verdictOf(search) }];
}
