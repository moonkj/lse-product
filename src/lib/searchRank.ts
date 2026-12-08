/**
 * 헤더 검색 순위 매기기 — SearchBox 에서 분리한 순수 함수 (단위 테스트로 Enter 대상 = 1위를 고정하기 위함).
 *
 * 규칙 (UX 라운드 U 리뷰 M1):
 *  - 기기 약어·이름이 질의와 정확히 같으면 그 기기가 1위 ("VCB"·"ACB"·"MCCB"·"진공차단기").
 *  - 제품명 모델 토큰 정확 일치(점수 0)는 숫자가 든 질의에만 ("TS250"·"GIPAM 1000").
 *    영문자만 있는 질의("ACB")는 "Susol ACB" 같은 제품명 토큰과 겹쳐 기기를 밀어내므로 제외한다.
 *    숫자 없는 형식명("ABN")은 옵션 색인의 접두 일치로 계속 찾는다 (searchOptions).
 *  - 점수가 같으면 기기 → 제품 → 옵션.
 *  - 검색 별칭(equipment.searchAliases — 대표 브랜드·카테고리형 라인 모델명, 2026-11-18 사용자 결정):
 *    별칭 전체가 질의와 같으면 ALIAS_SCORE.exact, 별칭의 모델 토큰이 같으면 ALIAS_SCORE.token.
 *    별칭으로 맞은 기기는 최대 MAX_ALIAS_EQ 개까지 결과에 보장한다 (예: XGT → PLC, Susol → ACB·MCCB).
 *    질의가 기기 약어·이름과 정확히 같으면(VCB·ACB·MCCB) 토큰 일치는 보지 않는다 — 그 기기 1위를 흔들지 않기 위함.
 */
import Fuse from 'fuse.js';
import { getData, getSourceData, peekSpecs, type SpecsMap } from '../data/load';
import { getDiagramModel, type NodeItem } from './diagram/model';
import { GRID_IDS, getActiveGrid, type GridId } from './diagram/grid';
import { equipmentForProduct, productsForEquipment } from './pages/catalog';
import { modelTokens, normalizeModel, productNameExact, searchOptions, splitRatingQuery, OPTION_SCORE, type OptionDoc } from './search';
import { parseSpecs, searchBySpec } from './counter/spec';
import { currentLang, t } from './i18n';

export type SearchResult = { score: number } & (
  | { kind: 'equipment'; key: string; node: NodeItem }
  | { kind: 'product'; key: string; id: string; name: string; path: string; rating?: string }
  | { kind: 'option'; key: string; doc: OptionDoc; rating?: string }
);

const KIND_ORDER: Record<SearchResult['kind'], number> = { equipment: 0, product: 1, option: 2 };

export const MAX_EACH = 6;
export const MAX_TOTAL = 10;
/** 한국어 화면에서 영문 사이트 전용 제품에 더하는 점수 (Fuse 점수 0~1, 낮을수록 위) */
const EN_SITE_PENALTY = 0.2;
/** 영숫자(모델명) 질의에서 기기 설명문 퍼지 매칭 잡음을 거르는 점수 상한 (0 = 완전 일치) */
const ASCII_EQ_MAX_SCORE = 0.2;
/** 정확 일치로 볼 점수 상한 — 이 무리는 맨 위에 두고, 기기 1줄은 그 바로 뒤에 보장 */
const EXACT_MAX_SCORE = 0.05;
/** 별칭 일치 점수 — 정확 일치 무리(EXACT_MAX_SCORE 이하) 안에 들되 기기 약어·이름 정확 일치(0)보다는 아래 */
export const ALIAS_SCORE = { exact: 0.005, token: 0.04 } as const;
/** 별칭으로 맞은 기기를 결과에 보장하는 최대 개수 */
export const MAX_ALIAS_EQ = 2;
/** 별칭 매칭 최소 글자 수 (정규화 후) */
const ALIAS_MIN_QUERY = 3;
/** 별칭 전체 일치 최소 글자 수 */
const ALIAS_EXACT_MIN_QUERY = 2;

interface AliasDoc {
  node: NodeItem;
  /** 정규화한 별칭 전체 */
  norms: Set<string>;
  /** 별칭들의 모델 토큰 (예: "GIMAC-B Branch" → GIMAC, B, BRANCH, GIMACB…) */
  tokens: Set<string>;
}

interface EqDoc {
  node: NodeItem;
  abbr?: string;
  name: string;
  description: string;
  /** 연결 제품 이름 — 모델명(GIPAM·Susol·iS7)으로 기기를 찾기 위함 */
  productNames: string[];
  /** 영어 화면일 때 한국어 원문 이름 — 한국어 질의도 맞도록 */
  nameKo?: string;
}

/** 제품 색인 문서 — 영어 화면이면 한국어 원문 이름·분류도 함께 */
type ProductDoc = ReturnType<typeof getData>['products'][number] & { nameKo?: string; categoryPathKo?: string[] };

export interface SearchIndexes {
  eq: Fuse<EqDoc>;
  products: Fuse<ProductDoc>;
  nodeByEq: Map<string, NodeItem>;
  /** 정규화한 기기 약어·이름 → 노드 (정확 일치 1위용) */
  eqExact: Map<string, NodeItem>;
  /** 검색 별칭 색인 (equipment-types.json 순서) */
  aliases: AliasDoc[];
}

/**
 * 검색 대상 기기 노드 — 지금 계통도 노드 + 다른 계통도에만 있는 기기 노드 (2026-12-07: 데이터센터 전용 정류기가
 * 국내 표준 화면에서 검색 안 됨). 같은 기기는 지금 계통도 노드를 쓴다. 다른 계통 노드를 고르면 그 계통으로 넘어간다.
 */
function searchNodes(grid: GridId): NodeItem[] {
  const own = getDiagramModel(undefined, grid).nodes;
  const seen = new Set(own.map((n) => n.eq.id));
  const out = [...own];
  for (const g of GRID_IDS) {
    if (g === grid) continue;
    for (const n of getDiagramModel(undefined, g).nodes) {
      if (seen.has(n.eq.id)) continue;
      seen.add(n.eq.id);
      out.push(n);
    }
  }
  return out;
}

export function buildSearchIndexes(grid: GridId = getActiveGrid()): SearchIndexes {
  const model = { nodes: searchNodes(grid) };
  // 영어 화면: 표시는 영어, 한국어 원문 이름도 색인에 넣어 한국어 질의가 계속 맞게 (2026-12-02 영문판)
  const data = getData();
  const src = getSourceData();
  const ko = src !== data;
  const nameKo = (eqId: string) => (ko ? src.equipmentTypeById.get(eqId)?.name : undefined);
  const docs: EqDoc[] = model.nodes.map((node) => ({
    node,
    abbr: node.eq.abbr,
    name: node.eq.name,
    description: node.eq.description,
    productNames: productsForEquipment(node.eq.id).map((p) => p.name),
    nameKo: nameKo(node.eq.id),
  }));
  const eq = new Fuse(docs, {
    keys: [
      { name: 'abbr', weight: 3 },
      { name: 'name', weight: 3 },
      { name: 'nameKo', weight: 3 },
      { name: 'productNames', weight: 1 },
      { name: 'description', weight: 0.5 },
    ],
    threshold: 0.34,
    ignoreLocation: true,
    includeScore: true,
    minMatchCharLength: 2,
  });
  const productDocs = ko
    ? data.products.map((p) => {
        const s = src.productById.get(p.id);
        return { ...p, nameKo: s?.name, categoryPathKo: s?.categoryPath };
      })
    : data.products;
  const products = new Fuse<ProductDoc>(productDocs, {
    keys: [
      { name: 'name', weight: 3 },
      { name: 'nameKo', weight: 3 },
      { name: 'categoryPath', weight: 1 },
      { name: 'categoryPathKo', weight: 1 },
    ],
    threshold: 0.3,
    ignoreLocation: true,
    includeScore: true,
    minMatchCharLength: 2,
  });
  const nodeByEq = new Map(model.nodes.map((n) => [n.eq.id, n] as const));
  const eqExact = new Map<string, NodeItem>();
  for (const n of model.nodes) {
    for (const s of [n.eq.abbr, n.eq.name, nameKo(n.eq.id)]) {
      const k = s ? normalizeModel(s) : '';
      if (k && !eqExact.has(k)) eqExact.set(k, n);
    }
  }
  const aliases: AliasDoc[] = model.nodes
    .filter((n) => (n.eq.searchAliases?.length ?? 0) > 0 || (ko && (src.equipmentTypeById.get(n.eq.id)?.searchAliases?.length ?? 0) > 0))
    .map((node) => {
      const list = [...(node.eq.searchAliases ?? []), ...((ko && src.equipmentTypeById.get(node.eq.id)?.searchAliases) || [])];
      return {
        node,
        norms: new Set(list.map(normalizeModel).filter(Boolean)),
        tokens: new Set(list.flatMap((a) => modelTokens(a))),
      };
    });
  return { eq, products, nodeByEq, eqExact, aliases };
}

/** 별칭으로 맞은 기기 (정확 일치 먼저, 같으면 데이터 순서) */
export function aliasMatches(qn: string, idx: Pick<SearchIndexes, 'aliases'>, allowToken: boolean): { node: NodeItem; score: number }[] {
  // 별칭 전체 일치는 2글자부터 (CT·PT·VT·MC 같은 업계 약어), 토큰 일치는 3글자부터
  if (qn.length < ALIAS_EXACT_MIN_QUERY) return [];
  const out: { node: NodeItem; score: number }[] = [];
  for (const a of idx.aliases) {
    if (a.norms.has(qn)) out.push({ node: a.node, score: ALIAS_SCORE.exact });
    else if (qn.length < ALIAS_MIN_QUERY) continue;
    else if (allowToken && a.tokens.has(qn)) out.push({ node: a.node, score: ALIAS_SCORE.token });
  }
  return out.sort((x, y) => x.score - y.score);
}

/**
 * 기기 결과 1줄 보장 (UX 토론 B6 절충) — 정확 일치 무리 바로 뒤에 기기 1줄이 오게 한다.
 * 기기 검색 결과가 없으면 맨 위 제품·옵션이 속한 기기를 대신 보여 준다 (예: TS250 → MCCB).
 */
function withEquipmentRow(merged: SearchResult[], eqs: SearchResult[], nodeByEq: Map<string, NodeItem>): SearchResult[] {
  const firstEq = merged.findIndex((r) => r.kind === 'equipment');
  let eqRow: SearchResult | undefined = firstEq >= 0 ? merged[firstEq] : undefined;
  if (!eqRow && eqs.length === 0) {
    const top = merged.find((r) => r.kind !== 'equipment');
    const productId = top?.kind === 'option' ? top.doc.productId : top?.kind === 'product' ? top.id : undefined;
    const eq = productId ? equipmentForProduct(productId)[0] : undefined;
    const node = eq ? nodeByEq.get(eq.id) : undefined;
    if (node) eqRow = { kind: 'equipment', key: `e-${node.id}`, node, score: 1 };
  }
  if (!eqRow) return merged;
  const exactCount = merged.findIndex((r) => r.score > EXACT_MAX_SCORE);
  // 맨 위(Enter 대상)는 점수 1위 그대로 두고, 정확 일치 무리(없으면 1위) 바로 뒤
  const slot = Math.min(Math.max(1, exactCount < 0 ? merged.length : exactCount), MAX_TOTAL - 1);
  if (firstEq >= 0 && firstEq <= slot) return merged;
  const rest = merged.filter((r) => r !== eqRow);
  return [...rest.slice(0, slot), eqRow, ...rest.slice(slot)];
}

/**
 * 질의 → 검색 결과 (0번 = Enter 대상). optionIndex 는 specs 지연 로딩 전이면 빈 배열.
 *
 * 정격 검색 (2026-12-03 P0 — "ACB 4000A"·"VFD 37kW"·"몰드변압기 1000kVA"·"50kA 차단기" 가 0건):
 *  질의에 정격 토큰(숫자+A·AF·kA·kV·V·kW·kVA·MVA·P)과 다른 낱말이 함께 있고 질의 전체로는 정확 일치가 없으면,
 *  정격 토큰을 뺀 낱말로 기기·별칭·제품을 찾은 뒤, 그 기기의 자사 제품 중 정격 사양(specs.json)을 충족하는 제품·옵션을
 *  맨 위에 둔다 (경쟁 대응 사양 검색 searchBySpec 과 같은 판정). specs 를 생략하면 이미 불러온 사양(peekSpecs),
 *  아직 없으면 낱말 결과만.
 */
export function rankSearch(query: string, idx: SearchIndexes, optionIndex: readonly OptionDoc[], specs: SpecsMap | undefined = peekSpecs()): SearchResult[] {
  const q = query.trim();
  if (!q) return [];
  const { words, ratings } = splitRatingQuery(q);
  if (ratings.length === 0 || !words) return rankCore(q, idx, optionIndex);
  const full = rankCore(q, idx, optionIndex);
  // 질의 전체가 제품·옵션 이름과 정확히 맞으면 (예: 형식명에 단위가 붙은 경우) 그대로
  if (full.some((r) => r.kind !== 'equipment' && r.score <= EXACT_MAX_SCORE)) return full;
  const base = rankCore(words, idx, optionIndex);
  const requests = parseSpecs(ratings.join(' '));
  const data = getData();
  const equipment = base
    .filter((r): r is Extract<SearchResult, { kind: 'equipment' }> => r.kind === 'equipment')
    .map((r) => data.equipmentTypeById.get(r.node.eq.id))
    .filter((e): e is NonNullable<typeof e> => !!e);
  if (!specs || requests.length === 0 || equipment.length === 0) return base.length ? base : full;
  const found = searchBySpec('', specs, data, { equipment, requests, found: {}, notInLineup: [] });
  const specText = requests.map((r) => r.text).join(' ');
  const note = t('{spec} 충족', { spec: specText });
  const top: SearchResult[] = [];
  const seenIds = new Set<string>();
  for (const r of found.results) {
    if (r.verdict !== 'ok' || seenIds.has(r.product.id)) continue;
    if (top.length >= MAX_EACH) break;
    seenIds.add(r.product.id);
    const o = r.options[0];
    const doc = o?.variantId ? optionIndex.find((d) => d.productId === r.product.id && d.variantId === o.variantId) : undefined;
    if (doc) top.push({ kind: 'option', key: `o-${doc.productId}-${doc.variantId}`, doc: { ...doc, label: `${t(doc.label)} · ${note}` }, score: 0, rating: specText });
    else
      top.push({
        kind: 'product',
        key: `p-${r.product.id}`,
        id: r.product.id,
        name: r.product.name,
        path: `${r.product.categoryPath.join(' › ')} · ${note}`,
        score: 0,
        rating: specText,
      });
  }
  const rest = base.filter((r) => !(r.kind === 'product' && seenIds.has(r.id)) && !(r.kind === 'option' && seenIds.has(r.doc.productId)));
  return [...top, ...rest].slice(0, MAX_TOTAL);
}

function rankCore(query: string, idx: SearchIndexes, optionIndex: readonly OptionDoc[]): SearchResult[] {
  const q = query.trim();
  if (!q) return [];
  const ascii = /^[\x20-\x7e]+$/.test(q);
  const exactNode = idx.eqExact.get(normalizeModel(q));
  const eqs: SearchResult[] = idx.eq
    .search(q, { limit: MAX_EACH })
    .filter((r) => !ascii || (r.score ?? 1) <= ASCII_EQ_MAX_SCORE || r.item.node === exactNode)
    .map((r) => ({
      kind: 'equipment',
      key: `e-${r.item.node.id}`,
      node: r.item.node,
      // 기기 약어·이름 정확 일치 = 점수 0 (같은 점수면 기기가 먼저 → 1위)
      score: r.item.node === exactNode ? 0 : (r.score ?? 1),
    }));
  if (exactNode && !eqs.some((r) => r.kind === 'equipment' && r.node === exactNode)) {
    eqs.unshift({ kind: 'equipment', key: `e-${exactNode.id}`, node: exactNode, score: 0 });
  }
  // 검색 별칭 — 대표 브랜드·카테고리형 라인 (최대 MAX_ALIAS_EQ 개 보장)
  const aliasEqs = aliasMatches(normalizeModel(q), idx, !exactNode).slice(0, MAX_ALIAS_EQ);
  for (const a of aliasEqs) {
    const hit = eqs.find((r) => r.kind === 'equipment' && r.node === a.node);
    if (hit) hit.score = Math.min(hit.score, a.score);
    else eqs.push({ kind: 'equipment', key: `e-${a.node.id}`, node: a.node, score: a.score });
  }
  // 한국어 화면에서는 영문 사이트 전용 제품(EN-…)을 같은 수준의 국문 제품 아래로 (2026-12-08 모바일 검토: "vcb"에 영문 제품이 먼저)
  const enPenalty = (id: string) => (currentLang() === 'ko' && id.startsWith('EN-') ? EN_SITE_PENALTY : 0);
  const prods: SearchResult[] = idx.products
    .search(q, { limit: MAX_EACH * 2 })
    .map((r): SearchResult => ({
      kind: 'product',
      key: `p-${r.item.id}`,
      id: r.item.id,
      name: r.item.name,
      path: r.item.categoryPath.join(' › '),
      // 숫자가 든 모델 질의만: 제품명 모델 토큰이 정확히 같으면 정확 일치로 올림 (예: "GIPAM 1000" → GIPAM1000)
      score: productNameExact(r.item.name, q) ? OPTION_SCORE.exact : (r.score ?? 1) + enPenalty(r.item.id),
    }))
    .sort((a, b) => a.score - b.score)
    .slice(0, MAX_EACH);
  const opts: SearchResult[] = searchOptions(optionIndex, q, MAX_EACH).map((h) => ({
    kind: 'option',
    key: `o-${h.doc.productId}-${h.doc.variantId}`,
    doc: h.doc,
    score: h.score,
  }));
  // 기기·제품·옵션을 점수 하나로 합쳐 정렬 (같은 점수면 기기 → 제품 → 옵션) → Enter = 가장 잘 맞는 결과
  const merged = [...eqs, ...prods, ...opts].sort((a, b) => a.score - b.score || KIND_ORDER[a.kind] - KIND_ORDER[b.kind]);
  return withEquipmentRow(merged, eqs, idx.nodeByEq).slice(0, MAX_TOTAL);
}
