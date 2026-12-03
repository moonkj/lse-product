/**
 * 제품 조회 (/products) — 제품 목록을 기기·단계·전압 등급과 묶고, 검색·필터·정렬한다. 순수 함수 (화면·테스트 공용).
 * 원본은 기존 데이터뿐: products.json · equipment-types.json(기기 → 제품 연결 resolveProducts) · stages.json · specs.json.
 */
import type { AppData, SpecsMap } from '../../data/load';
import { getData, resolveProducts } from '../../data/load';
import type { EquipmentType, Layer, Product, ProductSource, ProductSpecs, SpecItem } from '../schema';
import { normalizeModel, splitRatingQuery } from '../search';
import { MONITORING_LABEL, MONITORING_LAYER, STAGE_DEFS, stageOf } from '../stages';
import { csvCell } from './catalog';
import { specLabel } from './compare';
import { parseSpecs, searchBySpec, type SpecRequest } from '../counter/spec';
import { currentLang, t, tTable } from '../i18n';

export type VoltageClass = 'ehv' | 'mv' | 'lv' | 'system';
export const VOLTAGE_LABELS: Record<VoltageClass, string> = tTable({
  ehv: '초고압·송변전 (154kV 이상)',
  mv: '특고압·고압 (22.9·6.6kV)',
  lv: '저압 (1kV 이하)',
  system: '시스템·신재생·감시',
});
export const VOLTAGE_ORDER: VoltageClass[] = ['ehv', 'mv', 'lv', 'system'];

/** 기기 계층 → 전압 등급 (변압 L5 는 1차 특고압·2차 저압이라 둘 다) */
export function voltageOfLayer(layer: Layer): VoltageClass[] {
  switch (layer) {
    case 'L1':
    case 'L2':
      return ['ehv'];
    case 'L3':
    case 'L4':
      return ['mv'];
    case 'L5':
      return ['mv', 'lv'];
    case 'L6':
    case 'L7':
      return ['lv'];
    default:
      return ['system'];
  }
}

export const BUSINESS_LABELS: Record<Product['business'], string> = tTable({ power: '전력', automation: '자동화' });
export const SOURCE_ORDER: ProductSource[] = ['ko', 'en', 'ssq', 'us'];

export interface ProductRow {
  product: Product;
  source: ProductSource;
  /** 이 제품이 연결된 기기 (계통도 순서) */
  equipment: EquipmentType[];
  /** 기기 단계 id = 단계별 보기 열 (L1·L2·L3·customer·REN·MON) */
  stages: string[];
  voltages: VoltageClass[];
  /** 북미 UL 제품 (미국 법인 출처 또는 이름에 UL) */
  ul: boolean;
  /** 정격 사양 등록 여부 */
  hasSpecs: boolean;
  /** 정격 사양 (CSV 대표 정격·정격 검색용 — 사양을 아직 못 불렀으면 없음) */
  specs?: ProductSpecs;
  /** 연결 기기의 약어·검색 별칭 정규화 — 정격 검색에서 'VFD'·'인버터'·'busway' 같은 일반어를 기기로 잇는 데만 씀 */
  eqKeys: string[];
  /** 검색용 정규화 문자열 */
  haystack: string;
  /** 계통 순서 정렬 키 (첫 기기의 계통도 순서, 기기 없으면 뒤) */
  order: number;
}

export function buildProductRows(data: AppData, specs?: SpecsMap): ProductRow[] {
  const eqByProduct = new Map<string, EquipmentType[]>();
  const eqOrder = new Map<string, number>();
  data.equipmentTypes.forEach((eq, i) => {
    eqOrder.set(eq.id, i);
    for (const p of resolveProducts(eq, data)) {
      const list = eqByProduct.get(p.id) ?? [];
      list.push(eq);
      eqByProduct.set(p.id, list);
    }
  });
  return data.products.map((p) => {
    const equipment = eqByProduct.get(p.id) ?? [];
    const stages = [...new Set(equipment.map((e) => stageOf(e)).filter((s): s is string => !!s))];
    const voltages = [...new Set(equipment.flatMap((e) => voltageOfLayer(e.layer)))];
    const source = p.source ?? 'ko';
    const sp = specs?.get(p.id);
    const optionLabels = sp?.variants?.map((v) => v.label) ?? [];
    return {
      product: p,
      source,
      equipment,
      stages,
      voltages,
      ul: source === 'us' || /\bUL\b/.test(p.name),
      hasSpecs: !!sp,
      specs: sp,
      eqKeys: [
        ...new Set(
          equipment
            .flatMap((e) => [e.abbr ?? '', ...(e.abbr ?? '').split('/'), e.name, ...(e.searchAliases ?? [])])
            .map(normalizeModel)
            .filter(Boolean),
        ),
      ],
      haystack: normalizeModel(
        // 기기 검색 별칭(브랜드명)은 넣지 않음 — 넣으면 'Susol' 이 그 기기의 모든 제품(Metasol 포함)에 걸린다
        [p.name, p.id, ...p.categoryPath, ...equipment.flatMap((e) => [e.name, e.abbr ?? '']), ...optionLabels].join(' '),
      ),
      order: equipment.length ? Math.min(...equipment.map((e) => eqOrder.get(e.id) ?? 9999)) : 10000,
    };
  });
}

export type SortKey = 'system' | 'name' | 'specs';
export const SORT_LABELS: Record<SortKey, string> = tTable({ system: '계통 순서', name: '이름순', specs: '사양 있는 제품 먼저' });

export interface ProductFilters {
  q: string;
  business: Product['business'][];
  stage: string[];
  voltage: VoltageClass[];
  source: ProductSource[];
  ul: boolean;
  specsOnly: boolean;
  /** 단종 제품도 보기 (기본 숨김) */
  showDiscontinued: boolean;
  sort: SortKey;
}

export const EMPTY_FILTERS: ProductFilters = {
  q: '',
  business: [],
  stage: [],
  voltage: [],
  source: [],
  ul: false,
  specsOnly: false,
  showDiscontinued: false,
  sort: 'system',
};

const listOf = <T extends string>(v: string | null, allowed: readonly T[]): T[] =>
  (v ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s): s is T => (allowed as readonly string[]).includes(s));

// 필터 순서는 계통맵 층 순서 (L1~L7 → 신재생 → 감시·제어). 단계별 보기의 줄 배치와는 별개
export const STAGE_FILTER_IDS = [...STAGE_DEFS.filter((d) => d.code).map((d) => d.id), ...STAGE_DEFS.filter((d) => !d.code).map((d) => d.id), MONITORING_LAYER];
/** '단계' 필터 이름 = 단계별 보기 열 = 계통맵 층 이름 (예 'L1 초고압 발전·송전', 'L4~L7 수용가') */
export const STAGE_FILTER_LABELS: Record<string, string> = tTable(
  Object.fromEntries([...STAGE_DEFS.map((d) => [d.id, d.code ? `${d.code} ${d.label}` : d.label]), [MONITORING_LAYER, MONITORING_LABEL]]),
);

/** 주소(?q&biz&stage&volt&src&ul=1&specs=1&disc=1&sort) → 필터. 모르는 값은 버린다 */
export function parseProductFilters(params: URLSearchParams): ProductFilters {
  const sort = params.get('sort');
  return {
    q: (params.get('q') ?? '').slice(0, 100),
    business: listOf(params.get('biz'), ['power', 'automation'] as const),
    stage: listOf(params.get('stage'), STAGE_FILTER_IDS),
    voltage: listOf(params.get('volt'), VOLTAGE_ORDER),
    // 출처·정격 사양·단종 필터는 화면에서 없앴다 (2026-11-20 사용자) — 옛 주소의 src·specs·disc 는 무시해 보이지 않는 필터가 남지 않게
    source: [],
    ul: params.get('ul') === '1',
    specsOnly: false,
    showDiscontinued: false,
    sort: sort === 'name' || sort === 'specs' ? sort : 'system',
  };
}

export function productFiltersToParams(f: ProductFilters): URLSearchParams {
  const p = new URLSearchParams();
  if (f.q.trim()) p.set('q', f.q.trim());
  if (f.business.length) p.set('biz', f.business.join(','));
  if (f.stage.length) p.set('stage', f.stage.join(','));
  if (f.voltage.length) p.set('volt', f.voltage.join(','));
  if (f.source.length) p.set('src', f.source.join(','));
  if (f.ul) p.set('ul', '1');
  if (f.specsOnly) p.set('specs', '1');
  if (f.showDiscontinued) p.set('disc', '1');
  if (f.sort !== 'system') p.set('sort', f.sort);
  return p;
}

export type Facet = 'business' | 'stage' | 'voltage' | 'source';

/**
 * 정격 검색 (2026-12-03 P0 — "ACB 4000A"·"VFD 37kW"·"인버터 37kW"·"몰드변압기 1000kVA"·"VCB 25.8kV"·"busway 4000A"·"50kA 차단기" 가 0건).
 * 검색어에 정격 토큰(숫자+A·AF·kA·kV·V·kW·kVA·MVA·P)과 다른 낱말이 함께 있으면:
 *  - 정격 토큰을 뺀 낱말로 제품을 좁히고 (제품명·분류·기기 이름 + 기기 약어·검색 별칭 일치),
 *  - 정격은 경쟁 대응 사양 검색(searchBySpec)과 같은 판정으로 비교 — 충족 제품은 표시·맨 앞, 미충족이 확인된 제품은 뺌,
 *    사양 데이터가 없는 제품은 '확인 필요'로 남김 (정격으로 단정하지 않음).
 */
export interface RatingMatch {
  /** 정격 조건 표기 (예: '4000A', '25.8kV') */
  spec: string;
  requests: SpecRequest[];
  /** 정격 토큰을 뺀 낱말 (정규화) */
  terms: string[];
  /** 정격을 충족하는 제품 id */
  okIds: Set<string>;
  /** 정격 미충족이 확인된 제품 id (결과에서 뺌) */
  failIds: Set<string>;
  /** 정격 사양을 불러와 비교했는지 (아직이면 낱말로만 좁힘) */
  checked: boolean;
}

const wordHit = (r: ProductRow, term: string) => r.haystack.includes(term) || r.eqKeys.includes(term);

export function ratingMatch(rows: readonly ProductRow[], q: string): RatingMatch | null {
  const { words, ratings } = splitRatingQuery(q);
  if (ratings.length === 0) return null;
  const terms = words.split(/\s+/).map(normalizeModel).filter(Boolean);
  const requests = parseSpecs(ratings.join(' '));
  if (terms.length === 0 || requests.length === 0) return null;
  const okIds = new Set<string>();
  const failIds = new Set<string>();
  const checked = rows.some((r) => r.specs);
  const cands = rows.filter((r) => r.specs && terms.every((tm) => wordHit(r, tm)));
  if (cands.length > 0) {
    const specMap = new Map(cands.map((r) => [r.product.id, r.specs!] as const));
    const equipment = [...new Map(cands.flatMap((r) => r.equipment).map((e) => [e.id, e] as const)).values()];
    const found = searchBySpec('', specMap, getData(), { equipment, requests, found: {}, notInLineup: [] });
    for (const pr of found.results) {
      if (!specMap.has(pr.product.id)) continue;
      if (pr.verdict === 'ok') okIds.add(pr.product.id);
      else if (pr.verdict === 'fail') failIds.add(pr.product.id);
    }
    for (const id of okIds) failIds.delete(id);
  }
  return { spec: requests.map((r) => r.text).join(' '), requests, terms, okIds, failIds, checked };
}

/** 필터 적용. skip 으로 한 묶음을 빼고 계산 → 그 묶음 체크박스 옆 개수용. rating 은 미리 계산한 정격 검색 (생략하면 여기서 계산) */
export function filterProducts(rows: readonly ProductRow[], f: ProductFilters, skip?: Facet, rating: RatingMatch | null = ratingMatch(rows, f.q)): ProductRow[] {
  // 띄어 쓴 낱말마다 정규화(normalizeModel 은 공백까지 지움) → 모두 포함해야 결과
  const terms = f.q.split(/\s+/).map(normalizeModel).filter(Boolean);
  const textHit = (r: ProductRow) =>
    rating ? rating.terms.every((tm) => wordHit(r, tm)) && !rating.failIds.has(r.product.id) : terms.every((tm) => r.haystack.includes(tm));
  const out = rows.filter((r) => {
    if (!f.showDiscontinued && r.product.discontinued) return false;
    if (skip !== 'business' && f.business.length && !f.business.includes(r.product.business)) return false;
    if (skip !== 'stage' && f.stage.length && !r.stages.some((s) => f.stage.includes(s))) return false;
    if (skip !== 'voltage' && f.voltage.length && !r.voltages.some((v) => f.voltage.includes(v))) return false;
    if (skip !== 'source' && f.source.length && !f.source.includes(r.source)) return false;
    if (f.ul && !r.ul) return false;
    if (f.specsOnly && !r.hasSpecs) return false;
    return textHit(r);
  });
  if (skip) return out;
  const byName = (a: ProductRow, b: ProductRow) => a.product.name.localeCompare(b.product.name, 'ko');
  // 정격 검색이면 충족 제품을 맨 앞에 (같은 묶음 안은 고른 정렬)
  const okFirst = (a: ProductRow, b: ProductRow) => (rating ? Number(rating.okIds.has(b.product.id)) - Number(rating.okIds.has(a.product.id)) : 0);
  if (f.sort === 'name') out.sort((a, b) => okFirst(a, b) || byName(a, b));
  else if (f.sort === 'specs') out.sort((a, b) => okFirst(a, b) || Number(b.hasSpecs) - Number(a.hasSpecs) || a.order - b.order || byName(a, b));
  else out.sort((a, b) => okFirst(a, b) || a.order - b.order || byName(a, b));
  return out;
}

/** 묶음별 값 → 개수 (그 묶음 선택은 빼고 다른 조건은 적용) */
export function facetCounts(rows: readonly ProductRow[], f: ProductFilters, facet: Facet, rating: RatingMatch | null = ratingMatch(rows, f.q)): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of filterProducts(rows, f, facet, rating)) {
    const keys = facet === 'business' ? [r.product.business] : facet === 'stage' ? r.stages : facet === 'voltage' ? r.voltages : [r.source];
    for (const k of keys) m.set(k, (m.get(k) ?? 0) + 1);
  }
  return m;
}

/** CSV 대표 정격 항목 (전압·전류·차단전류·프레임, 변압기·인버터는 용량·전동기 출력) */
const RATING_KEYS = ['ratedVoltage', 'ratedCurrent', 'breakingCapacity', 'frame', 'capacity', 'motorPower'] as const;

/** 값의 본 숫자 (괄호 안 조건·'3상' 같은 상 수 제외) */
const ratingNums = (v: string) =>
  [...v.replace(/\([^)]*\)/g, ' ').replace(/\d\s*상/g, ' ').replace(/(\d),(?=\d{3})/g, '$1').matchAll(/\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));

const itemText = (it: Pick<SpecItem, 'value' | 'unit'>) => (it.unit ? `${t(it.value)} ${it.unit}` : t(it.value));

/**
 * 대표 정격 한 줄 (CSV '대표 정격' 열, 2026-12-03 — 예전에는 '있음'만 적혀 쓸모가 없었음).
 * 공통 사양은 카탈로그 표기 그대로, 옵션마다 다른 값은 옵션 전체의 최소~최대 범위(단위가 섞이면 값 목록).
 */
export function representativeRatings(sp?: ProductSpecs): string {
  if (!sp) return '';
  const parts: string[] = [];
  for (const key of RATING_KEYS) {
    const common = sp.items.find((i) => i.key === key);
    let text: string | undefined;
    if (common) text = itemText(common);
    else {
      const its = (sp.variants ?? []).flatMap((v) => v.items.filter((i) => i.key === key));
      if (its.length === 0) continue;
      const units = new Set(its.map((i) => i.unit ?? ''));
      const nums = its.flatMap((i) => ratingNums(i.value));
      if (units.size === 1 && nums.length > 0) {
        const lo = Math.min(...nums);
        const hi = Math.max(...nums);
        const u = [...units][0];
        text = `${lo === hi ? lo : `${lo}~${hi}`}${u ? ` ${u}` : ''}`;
      } else text = [...new Set(its.map(itemText))].join(' / ');
    }
    parts.push(`${specLabel(key)} ${text}`);
  }
  return parts.join('; ');
}

/**
 * 국문 사이트가 영어로 적는 분류 이름 → 한국어 CSV 표기 (2026-12-03: 한국어 CSV 에 'Power Transmission' 이 그대로 나옴).
 * 약어·브랜드형 이름(GIS·HVDC·SCADA·CARE·E-House 등)은 그대로 둔다.
 */
const KO_CATEGORY_NAMES: Record<string, string> = {
  'Power Transmission': '송변전',
  'Power Distribution': '배전',
  'Power Transformer': '전력용 변압기',
  Transformer: '변압기',
  Substation: '변전소',
  'Modular Substation': '모듈형 변전소',
  'MV SWGR': '특고압 수배전반',
  'LV SWGR & MCC': '저압 배전반·MCC',
  'Busway System': '버스웨이',
  'PV System': '태양광 발전 시스템',
  'Micro Grid': '마이크로그리드',
  'Railway Power Supply': '철도 전력공급',
  'AC System': '교류 급전 시스템',
  'DC System': '직류 급전 시스템',
  'EV-CHARGER': '전기차 충전기',
  'EV-CHARGER Solution': '전기차 충전 솔루션',
  'Servo/Motion': '서보/모션',
  SOFTWARE: '소프트웨어',
};
const categoryText = (path: readonly string[]) => (currentLang() === 'ko' ? path.map((s) => KO_CATEGORY_NAMES[s] ?? s) : path).join(' > ');

/** 지금 결과 → CSV (UTF-8 BOM, 수식 주입 방지 — 공백 표 CSV 와 같은 규칙). 보유 상태 열은 없음 (고객 보기에서도 그대로 써도 됨) */
export function buildProductCsv(rows: readonly ProductRow[]): string {
  const header = ['제품 ID', '제품명', '분류', '사업', '연결 기기', 'UL', '대표 정격', '단종', '공식 페이지'].map((h) => t(h));
  const body = rows.map((r) => [
    r.product.id,
    r.product.name,
    categoryText(r.product.categoryPath),
    BUSINESS_LABELS[r.product.business],
    r.equipment.map((e) => e.name).join(' / '),
    r.ul ? 'UL' : '',
    representativeRatings(r.specs),
    r.product.discontinued ? t('단종') : '',
    r.product.url,
  ]);
  return '﻿' + [header, ...body].map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
