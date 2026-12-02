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
import { getSourceData, resolveProducts, type SpecsMap } from '../../data/load';
import type { AppData } from '../../data/load';
import type { EquipmentType, Product, SpecItem } from '../schema';
import { t, tTable } from '../i18n';
import { findNotInLineup, matchText, notInLineupLabel, type NotInLineup } from './match';

export type SpecField = 'current' | 'frame' | 'breaking' | 'voltage' | 'poles' | 'power' | 'capacity' | 'sensitivity';

export interface SpecRequest {
  field: SpecField;
  value: number;
  /** 화면 표기 (예: '250A', '24kV') */
  text: string;
}

export const FIELD_LABEL: Record<SpecField, string> = tTable({
  current: '정격전류',
  frame: '프레임',
  breaking: '정격차단전류',
  voltage: '정격전압',
  poles: '극수',
  power: '전동기 출력',
  capacity: '용량',
  sensitivity: '정격감도전류',
});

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
  // 감도전류가 A 로 적힌 카탈로그(예: '0.03/0.1/0.3/0.5' A)는 mA 로 — 30mA 누전차단기가 '개발 필요'로 나오던 문제 (2026-12-02 페르소나 검토)
  if (field === 'sensitivity' && unit === 'a') ns = ns.map((n) => Math.round(n * 1000 * 1000) / 1000);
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
  /** 입력의 제품 종류가 자사 라인업에 없음 (예: 정류기) — 이때 다른 자사 제품은 '참고'일 뿐 대응 제품이 아님 */
  notInLineup: NotInLineup[];
  /** 기기 id → 그 기기를 찾은 말 (화면 '읽은 내용') */
  found: Record<string, string[]>;
  /** 사양 데이터가 없는 자사 제품 (이것 때문에 '개발 필요'라 단정하지 않음) */
  unspecified: Product[];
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
  return { field: req.field, verdict: req.value <= max ? 'ok' : 'fail', have: t('최대 {v}', { v: UNIT_TEXT[req.field](max) }), closeness: Math.min(1, max / req.value) };
}

const rank = (v: Verdict) => (v === 'ok' ? 0 : v === 'unknown' ? 1 : 2);
/** 판정 순, 같은 판정이면 더 가까운 것 먼저 */
const order = (a: { verdict: Verdict; closeness: number }, b: { verdict: Verdict; closeness: number }) => rank(a.verdict) - rank(b.verdict) || b.closeness - a.closeness;
const closenessOf = (cs: FieldCheck[]) => (cs.length ? cs.reduce((p, c) => p * c.closeness, 1) : 0);
const combine = (cs: FieldCheck[]): Verdict => (cs.some((c) => c.verdict === 'fail') ? 'fail' : cs.every((c) => c.verdict === 'ok') ? 'ok' : 'unknown');

export function searchBySpec(
  q: string,
  specs: SpecsMap,
  data: AppData,
  over?: { equipment?: EquipmentType[]; requests?: SpecRequest[]; found?: Record<string, string[]>; notInLineup?: NotInLineup[] },
): SpecSearch {
  const requests = over?.requests ?? parseSpecs(q);
  const notInLineup = over?.notInLineup ?? findNotInLineup(q);
  const hits = over?.equipment ? [] : matchText(q).hits.filter((h) => !h.adjacentTo && !h.companionOf);
  const equipment = over?.equipment ?? hits.map((h) => data.equipmentTypeById.get(h.eq)).filter((e): e is EquipmentType => !!e);
  const found: Record<string, string[]> = over?.found ?? Object.fromEntries(hits.map((h) => [h.eq, h.terms]));
  const results: ProductResult[] = [];
  const noSpecData: EquipmentType[] = [];
  const unspecified: Product[] = [];
  for (const eq of equipment) {
    let n = 0;
    for (const product of resolveProducts(eq, data)) {
      const sp = specs.get(product.id);
      if (!sp) {
        unspecified.push(product);
        continue;
      }
      n += 1;
      const opts = sp.variants?.length ? sp.variants.map((v) => ({ id: v.id, label: v.label, items: [...sp.items, ...v.items] })) : [{ id: undefined, label: undefined, items: sp.items }];
      const options: OptionResult[] = opts
        .map((o) => {
          const checks = requests.map((r) => checkOne(o.items, r));
          return { productId: product.id, variantId: o.id, variantLabel: o.label, checks, verdict: combine(checks), closeness: closenessOf(checks) };
        })
        .sort(order);
      results.push({ product, eq, options, verdict: options[0]?.verdict ?? 'unknown', closeness: options[0]?.closeness ?? 0 });
    }
    if (n === 0) noSpecData.push(eq);
  }
  results.sort(order);
  return { requests, equipment, results, noSpecData, notInLineup, found, unspecified };
}

// ───────── 여러 줄·파일 분석 ─────────

export type ItemVerdict = 'ok' | 'unknown' | 'dev' | 'incomplete';
export interface SpecLineResult {
  /** 원문 줄 (문서 하나로 판단하면 '문서 전체') */
  line: string;
  search: SpecSearch;
  verdict: ItemVerdict;
}
/**
 * 분석 방식
 *  - single   : 한 줄 입력
 *  - list     : 견적·사양 목록 — 제품 종류(구체어)와 사양 숫자가 함께 있는 줄을 항목마다 판단
 *  - document : 사양서·카탈로그 한 부 — 가장 많이 나온 제품 종류를 주 제품으로, 사양은 문서에 나온 최대값(그 제품이 감당하는 범위)
 */
export interface SpecAnalysis {
  mode: 'single' | 'list' | 'document';
  items: SpecLineResult[];
  lineCount: number;
  /** document: 주 제품을 고른 이유 */
  why?: string;
  /** document: 분석 과정 (2026-12-02 사용자: PDF를 넣으면 상세 분석 없이 바로 판단하는 것 같음) */
  trace?: DocTrace;
  /** document: 파일명·표지에 자사 제품명이 있는 자사 카탈로그·매뉴얼 (2026-12-02 사용자: 자사 카탈로그를 넣었는데 대응 제품 없다고 나옴) */
  own?: OwnCatalog;
}

/** 문서 분석 과정 — 화면 '분석 과정'에 그대로 보여 줌 */
export interface DocTrace {
  /** 제품 종류 후보 (점수순 상위 5) — 점수·찾은 말·근거(파일명/표지/본문/자사 제품명)·나온 줄 수 */
  candidates: { eq: EquipmentType; score: number; terms: string[]; via: string[]; lines: number }[];
  /** 문서에서 찾은 자사 제품명 (어디서) */
  models: { name: string; eq: string; where: '파일명' | '표지' | '본문' }[];
  /** 비교에 쓴 사양 — 값, 읽은 줄, 문서에서 읽은 그 항목 값의 범위·개수 */
  specs: { field: SpecField; text: string; line: string; min: string; count: number; rated: boolean }[];
  /** 시험·절연·주파수 등 정격이 아니라서 뺀 줄 수 */
  skipped: number;
  /** 자사 자료 판단 근거 */
  ownSignals: string[];
}

/** 자사 카탈로그·매뉴얼로 판단한 결과 — 그 제품군 자체가 자사 제품 */
export interface OwnCatalog {
  eq: EquipmentType;
  /** 문서·파일명에 이름이 나온 자사 제품 (없으면 그 기기의 자사 제품 전체) */
  products: Product[];
  /** products 가 이름으로 찾은 것인지 */
  named: boolean;
  /** 판단에 쓴 자사 제품명 (by='brand'면 회사명) */
  key: string;
  /** name: 파일명·표지의 자사 제품명 / brand: 앞쪽에 자사 회사명(LS ELECTRIC)이 있는 자료 */
  by: 'name' | 'brand';
}

/** 자사 회사명 — 자사 카탈로그 앞쪽(표지·목차)에 나옴 */
const OWN_BRAND = /ls\s*electric|ls\s*산전|\blsis\b|ls\s*일렉트릭|엘에스\s*일렉트릭/i;

/** 한 검색 결과의 판정: 대응 가능 / 확인 필요 / 개발 필요 / 종류·사양 부족 */
/** 분류 대표 항목(예: '저압 소프트스타터' BBB008001) — 개별 모델이 아님 */
const isCategoryEntry = (id: string) => /^[A-Z]{3}\d{3,}$/.test(id);

export function verdictOf(s: SpecSearch, mode: SpecAnalysis['mode'] = 'single'): ItemVerdict {
  // 자사 라인업에 없는 종류(정류기 등)가 주제면, 문서에 함께 나온 다른 자사 제품이 사양을 맞춰도 대응 제품이 아님 → 개발 필요
  if (s.notInLineup.length > 0) return 'dev';
  if (s.equipment.length === 0 || s.requests.length === 0) return 'incomplete';
  if (s.results.some((r) => r.verdict === 'ok')) return 'ok';
  const owned = s.equipment.some((e) => e.coverage === 'owned' || e.coverage === 'partial');
  if (s.results.some((r) => r.verdict === 'unknown') || (s.noSpecData.length > 0 && owned)) return 'unknown';
  // 사양서·카탈로그 한 부는 문서 최대값과 비교한 근사 — 자사 보유 제품군이면 '개발 필요'라 단정하지 않고 확인 필요
  if (mode === 'document' && owned) return 'unknown';
  // 사양 데이터가 없는 개별 모델이 있으면 그 모델이 충족할 수도 있음
  if (s.unspecified.some((p) => !isCategoryEntry(p.id))) return 'unknown';
  return 'dev';
}

// ── 문서 모드 보조 ──
/** 자사 제품명 → 기기 (예: 'susol acb' → acb, 'xgipam' → 보호계전기). 사양서·카탈로그의 표지·파일명에서 주 제품을 찾는 데 씀 */
let ownIndex: { key: string; eqs: string[] }[] | null = null;
/** 낱말 경계를 살린 정규화 ('Susol_ACB' → ' susol acb ') — 짧은 제품명이 다른 낱말 안에 걸리지 않게 */
const nameKey = (s: string) => ` ${s.toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[^a-z0-9가-힣]+/g, ' ').trim()} `;
function ownNames(_data: AppData) {
  if (ownIndex) return ownIndex;
  // 자사 제품명 색인은 언어와 상관없이 한국어 원문 데이터로 (영어 제품명은 'MV general switchgear' 같은 일반어라 문서에 잘못 걸림 — 2026-12-02 페르소나 검토)
  const data = getSourceData();
  const m = new Map<string, Set<string>>();
  for (const e of data.equipmentTypes)
    for (const pr of resolveProducts(e, data)) {
      const k = nameKey(pr.name);
      if (k.trim().length < 3 || /^\s*\d+\s*$/.test(k)) continue;
      const set = m.get(k) ?? new Set<string>();
      set.add(e.id);
      m.set(k, set);
    }
  ownIndex = [...m.entries()].map(([key, eqs]) => ({ key, eqs: [...eqs] })).sort((a, b) => b.key.length - a.key.length);
  return ownIndex;
}
function ownCatalogOf(eq: EquipmentType, key: string, texts: string[], data: AppData, by: OwnCatalog['by'] = 'name'): OwnCatalog {
  const all = resolveProducts(eq, data);
  const src = getSourceData();
  const named = all.filter((p) => {
    // 문서 글자와는 한국어 원문 제품명으로 맞춰 봄 (영어판에서도 같은 제품을 찾게)
    const k = nameKey(src.productById.get(p.id)?.name ?? p.name);
    return k.trim().length >= 3 && texts.some((t) => t.includes(k));
  });
  return { eq, products: named.length ? named : all, named: named.length > 0, key: key.trim(), by };
}

/** 파일명만으로 자사 제품 찾기 — 글자 정보가 없는 PDF(스캔·그림)용. 가장 긴 자사 제품명이 먼저 */
export function ownFromTitle(title: string, data: AppData): OwnCatalog | undefined {
  const fileKey = nameKey(title);
  for (const { key, eqs } of ownNames(data)) {
    if (!fileKey.includes(key)) continue;
    const eq = eqs.map((id) => data.equipmentTypeById.get(id)).find((e) => e && e.coverage !== 'na');
    if (eq) return ownCatalogOf(eq, key, [fileKey], data);
  }
  return undefined;
}

/** 정격이 아닌 줄 (임펄스·내전압·절연·시험·주파수·EMC 등) — 문서 최대값에서 뺌 */
const NOT_RATING = /(임펄스|impulse|withstand|내전압|절연|insulation|dielectric|시험|test|\bbil\b|uimp|\bui\b|주파수|frequency|lightning|뇌|surge immunity|esd|emc|정전기|discharge|creepage|altitude|고도|온도|temperature|humidity|습도|진동|vibration)/i;
/** 이 말이 있는 줄의 값이 그 항목의 정격 (예: '정격전압 Ue 690V') */
const RATING_KEY: Partial<Record<SpecField, RegExp>> = {
  voltage: /(정격\s*전압|사용\s*전압|rated\s*(operational\s*)?voltage|operational voltage|\bue\b|\bur\b)/i,
  current: /(정격\s*전류|rated\s*(normal\s*)?current|\bin\s*[:=(]|\bir\b)/i,
  breaking: /(차단\s*(전류|용량)|breaking|\bicu\b|\bics\b|\bisc\b)/i,
};
const isPlaceholder = (t: string) => /^9{3,}(\.9+)?/.test(t.replace(/[^\d.]/g, ''));
const PLAUSIBLE: Record<SpecField, (v: number) => boolean> = {
  current: (v) => v <= 10000,
  frame: (v) => v <= 10000,
  breaking: (v) => v <= 300,
  voltage: (v) => v <= 800000,
  poles: (v) => v >= 1 && v <= 4,
  power: (v) => v <= 100000,
  capacity: (v) => v <= 2000000,
  sensitivity: (v) => v <= 1000,
};

const HAS_SPEC = /\d\s*(?:ka|ma|af|a|at|kv|v|kw|kva|mva|p|극)(?![a-z])/i;

/** 줄에서 '구체적인' 자사 범위 제품 종류만 (점수 3 이상, 사업 범위 밖·연관·함께 쓰는 기기 제외) */
function strongHits(line: string, data: AppData) {
  return matchText(line).hits.filter((h) => !h.adjacentTo && !h.companionOf && h.score >= 3 && data.equipmentTypeById.get(h.eq)?.coverage !== 'na');
}

export function analyzeSpecText(text: string, specs: SpecsMap, data: AppData, opts: { title?: string; maxItems?: number } = {}): SpecAnalysis {
  const maxItems = opts.maxItems ?? 60;
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/[,;](?!\d{3})/g, ' ').replace(/\s+/g, ' ').trim())
    .filter((l) => l.length >= 2 && l.length <= 300)
    .slice(0, 3000);
  if (lines.length <= 1) {
    const search = searchBySpec(text, specs, data);
    return { mode: 'single', items: [{ line: text.trim(), search, verdict: verdictOf(search) }], lineCount: lines.length };
  }
  // 목록 후보: 사양 숫자 + (구체 제품 종류 또는 라인업 밖 종류)가 같은 줄에
  const cands: string[] = [];
  const seen = new Set<string>();
  for (const line of lines) {
    if (seen.has(line) || !HAS_SPEC.test(line)) continue;
    if (strongHits(line, data).length > 0 || findNotInLineup(line).length > 0) {
      seen.add(line);
      cands.push(line);
    }
  }
  const isList = cands.length >= 2 && (lines.length <= 80 || cands.length >= lines.length * 0.3);
  const docNot = findNotInLineup(text);
  if (isList) {
    const items = cands.slice(0, maxItems).map((line) => {
      let search = searchBySpec(line, specs, data);
      // 문서가 라인업 밖 제품(정류기 등)의 사양서면, 구체어 없이 일반어로만 걸린 줄은 그 제품 사양으로 본다
      if (docNot.length > 0 && search.notInLineup.length === 0 && strongHits(line, data).length === 0) search = { ...search, notInLineup: docNot };
      return { line, search, verdict: verdictOf(search) };
    });
    return { mode: 'list', items, lineCount: lines.length };
  }
  // 문서 하나: 주 제품 = 가장 많이 나온 구체 제품 종류 (앞 10줄 = 제목·표지는 3배)
  type Cand = { n: number; terms: Set<string>; via: Set<string>; lines: number };
  const count = new Map<string, Cand>();
  const cand = (id: string): Cand => {
    let c = count.get(id);
    if (!c) count.set(id, (c = { n: 0, terms: new Set<string>(), via: new Set<string>(), lines: 0 }));
    return c;
  };
  let notScore = 0;
  lines.forEach((line, i) => {
    const w = i < 10 ? 3 : 1;
    for (const h of strongHits(line, data)) {
      const c = cand(h.eq);
      c.n += w;
      c.lines += 1;
      c.via.add(i < 10 ? '표지' : '본문');
      h.terms.forEach((t) => c.terms.add(t));
    }
    if (findNotInLineup(line).length > 0) notScore += w;
  });
  // 자사 제품명: 파일명·표지(앞 15줄)에 있으면 결정적, 본문에도 나오면 조금 더
  const fileKey = nameKey(opts.title ?? '');
  const head = nameKey(lines.slice(0, 15).join(' '));
  const bodyKey = nameKey(lines.slice(15, 400).join(' '));
  const ownHit = new Map<string, string>();
  for (const { key, eqs } of ownNames(data)) {
    const inFile = !!fileKey && fileKey.includes(key);
    const inHead = inFile || head.includes(key);
    const inBody = !inHead && key.trim().length >= 5 && bodyKey.includes(key);
    if (!inHead && !inBody) continue;
    for (const id of eqs) {
      if (data.equipmentTypeById.get(id)?.coverage === 'na') continue;
      const c = cand(id);
      // 파일명의 자사 제품명이 가장 확실, 그다음 표지 — 본문에 되풀이되는 일반어(VCB·분전반 등)보다 무겁게
      c.n += inFile ? 300 : inHead ? 100 : 2;
      c.via.add(inFile ? '파일명 자사 제품명' : inHead ? '표지 자사 제품명' : '본문 자사 제품명');
      if (!ownHit.has(id)) ownHit.set(id, key);
    }
  }
  // 파일명의 기기 종류 말도 표지처럼 무겁게
  if (opts.title)
    for (const h of strongHits(opts.title, data)) {
      const c = cand(h.eq);
      c.n += 30;
      c.via.add('파일명');
      h.terms.forEach((t) => c.terms.add(t));
    }
  const top = [...count.entries()].sort((a, b) => b[1].n - a[1].n)[0];
  // 사양 = 줄마다 읽은 값 중 최대 (그 제품군이 감당하는 범위)
  const max = new Map<SpecField, SpecRequest>();
  // 정격 표기가 있는 줄의 값을 우선 (없으면 정격 아닌 줄을 뺀 나머지 중 최대)
  const keyed = new Map<SpecField, SpecRequest>();
  const srcLine = new Map<SpecRequest, string>();
  const seenVals = new Map<SpecField, SpecRequest[]>();
  let skipped = 0;
  for (const line of lines) {
    if (NOT_RATING.test(line)) {
      if (HAS_SPEC.test(line)) skipped += 1;
      continue;
    }
    for (const r of parseSpecs(line)) {
      if (isPlaceholder(r.text) || !PLAUSIBLE[r.field](r.value)) continue;
      srcLine.set(r, line);
      const sv = seenVals.get(r.field) ?? [];
      sv.push(r);
      seenVals.set(r.field, sv);
      const cur = max.get(r.field);
      if (!cur || r.value > cur.value) max.set(r.field, r);
      const kw = r.field === 'voltage' ? RATING_KEY.voltage : undefined;
      if (kw && kw.test(line)) {
        const k = keyed.get(r.field);
        if (!k || r.value > k.value) keyed.set(r.field, r);
      }
    }
  }
  for (const [f, r] of keyed) max.set(f, r);
  const requests = [...max.values()].filter((r) => r.field !== 'sensitivity' || top?.[0] === 'elcb');
  if (docNot.length > 0 && (!top || notScore >= top[1].n)) {
    const search = searchBySpec('', specs, data, { equipment: [], requests, found: {}, notInLineup: docNot });
    return { mode: 'document', items: [{ line: t('문서 전체'), search, verdict: 'dev' }], lineCount: lines.length, why: t('{names} — 문서에서 가장 많이 나온 제품 종류', { names: docNot.map(notInLineupLabel).join(', ') }) };
  }
  const eq = top ? data.equipmentTypeById.get(top[0]) : undefined;
  // 문서 모드: 그 기기의 자사 사양 데이터에 있는 항목만 비교 (ACB 카탈로그의 kW·kVA 같은 곁가지 숫자는 뺌)
  if (eq) {
    const fields = new Set<SpecField>();
    for (const pr of resolveProducts(eq, data)) {
      const sp = specs.get(pr.id);
      if (!sp) continue;
      for (const it of [...sp.items, ...(sp.variants ?? []).flatMap((v) => v.items)]) if (KEY_FIELD[it.key]) fields.add(KEY_FIELD[it.key]);
    }
    if (fields.size > 0) for (let i = requests.length - 1; i >= 0; i--) if (!fields.has(requests[i].field)) requests.splice(i, 1);
  }
  const search = searchBySpec('', specs, data, { equipment: eq ? [eq] : [], requests, found: eq ? { [eq.id]: [...top![1].terms, ...(ownHit.has(eq.id) ? [ownHit.get(eq.id)!] : [])] } : {}, notInLineup: [] });
  // 파일명·표지에 자사 제품명 → 자사 카탈로그·매뉴얼: 그 제품이 곧 대응 제품 (문서 최대 정격과 개별 모델 비교는 참고)
  const ownKey = eq ? ownHit.get(eq.id) : undefined;
  const ownEq = !!eq && (eq.coverage === 'owned' || eq.coverage === 'partial');
  // 제품명이 없어도 앞쪽(표지·목차, 앞 40줄)에 자사 회사명이 있으면 자사 자료
  //  카탈로그는 회사명이 뒤쪽(주소·연락처)에만 있는 경우가 많음 → 자사 누리집 주소가 있거나 회사명이 3번 이상이어도 자사 자료
  //  (고객 사양서의 'LS ELECTRIC 동등 이상' 같은 한 번 언급은 자사 자료로 보지 않음)
  const brandIn = (t: string) => t.match(OWN_BRAND)?.[0];
  const brandAll = text.match(new RegExp(OWN_BRAND.source, 'gi')) ?? [];
  const brand =
    ownEq && !ownKey
      ? brandIn(opts.title ?? '') ?? brandIn(lines.slice(0, 40).join(' ')) ?? (/ls-electric\.com|lsis\.com/i.test(text) || brandAll.length >= 3 ? brandAll[0] ?? 'LS ELECTRIC' : undefined)
      : undefined;
  const own =
    ownEq && ownKey && (fileKey.includes(ownKey) || head.includes(ownKey))
      ? ownCatalogOf(eq!, ownKey, [fileKey, head, bodyKey], data)
      : ownEq && brand
        ? ownCatalogOf(eq!, brand, [fileKey, head, bodyKey], data, 'brand')
        : undefined;
  // 분석 과정
  const models: DocTrace['models'] = [];
  const seenModel = new Set<string>();
  for (const e of data.equipmentTypes) {
    if (e.coverage === 'na') continue;
    for (const pr of resolveProducts(e, data)) {
      const k = nameKey(getSourceData().productById.get(pr.id)?.name ?? pr.name);
      if (k.trim().length < 3 || seenModel.has(pr.id)) continue;
      const where = fileKey.includes(k) ? '파일명' : head.includes(k) ? '표지' : k.trim().length >= 5 && bodyKey.includes(k) ? '본문' : undefined;
      if (!where) continue;
      seenModel.add(pr.id);
      models.push({ name: pr.name, eq: e.id, where });
    }
  }
  const rank = { 파일명: 0, 표지: 1, 본문: 2 } as const;
  models.sort((a, b) => rank[a.where] - rank[b.where]);
  const ownSignals: string[] = [];
  if (ownKey && fileKey.includes(ownKey)) ownSignals.push(t("파일명에 자사 제품명 '{name}'", { name: ownKey.trim() }));
  else if (ownKey && head.includes(ownKey)) ownSignals.push(t("표지(앞 15줄)에 자사 제품명 '{name}'", { name: ownKey.trim() }));
  if (brandAll.length) ownSignals.push(t('자사 회사명 {n}번', { n: brandAll.length }));
  if (/ls-electric\.com|lsis\.com/i.test(text)) ownSignals.push(t('자사 누리집 주소(ls-electric.com)'));
  const trace: DocTrace = {
    candidates: [...count.entries()]
      .sort((a, b) => b[1].n - a[1].n)
      .slice(0, 5)
      .map(([id, c]) => ({ eq: data.equipmentTypeById.get(id)!, score: c.n, terms: [...c.terms].slice(0, 4), via: [...c.via], lines: c.lines }))
      .filter((c) => c.eq),
    models: models.slice(0, 15),
    specs: requests.map((r) => {
      const vals = seenVals.get(r.field) ?? [r];
      const lo = vals.reduce((m, v) => (v.value < m.value ? v : m), vals[0]);
      return { field: r.field, text: r.text, line: srcLine.get(r) ?? '', min: lo.text, count: vals.length, rated: keyed.get(r.field) === r };
    }),
    skipped,
    ownSignals,
  };
  return {
    mode: 'document',
    own,
    trace,
    items: [{ line: t('문서 전체'), search, verdict: own ? 'ok' : verdictOf(search, 'document') }],
    lineCount: lines.length,
    why: eq
      ? ownHit.has(eq.id) && (fileKey.includes(ownHit.get(eq.id)!) || head.includes(ownHit.get(eq.id)!))
        ? t('{name} — 파일명·표지의 자사 제품명으로 판단', { name: eq.name })
        : top![1].terms.size
          ? t('{name} — 문서에서 가장 많이 나온 제품 종류 (찾은 말: {terms})', { name: eq.name, terms: [...top![1].terms].slice(0, 4).map((w) => `'${w}'`).join(', ') })
          : t('{name} — 문서에서 가장 많이 나온 제품 종류', { name: eq.name })
      : undefined,
  };
}
