/** 단선도 그리기 — 편집 동작(순수 함수), 제안대로 고치기, 제품 목록 */
import { getData, getSourceData, type SpecsMap } from '../../data/load';
import { t } from '../i18n';
import { busOffset } from './geometry';
import { COVERAGE_LABELS } from '../schema';
import { csvCell } from '../pages/catalog';
import { candidateProducts, clampQty, DISCLAIMER, isInstrumentProduct } from '../builder/validate';
import { maxOf, productRatings, trSecondaryA } from '../builder/specParse';
import { POWER_ORIGIN_EQ, TERMINAL_EQ, TRANSFORMERS, eqName, isTransformer, makeNode, newId, nodeSize, nodeTitle, panelTypeById, snap, voltageLabel, voltageOf, type DEdge, type DNode, type Diagram, type PanelItem } from './model';
import { upstreamTransformer } from './validate';
import { RATED_EQ, ampsInRange, ampsOptions, defaultRating, itemSpecText, kaText, stdAtLeast, variantFor, variantForKA, variantLabel } from './ratings';
import { shortCircuitKA, trTerminalKA } from './sc';
import { isCustomerView } from '../audience';
import { balancePhases } from './load';

/** 반 하나의 단상 회로를 상에 고르게 나눈다 */
export function balanceNode(d: Diagram, node: string): Diagram {
  const n = d.nodes.find((x) => x.id === node);
  const pt = panelTypeById(n?.eq);
  if (!n?.items || !pt) return d;
  const mainId = n.items.find((i) => pt.main.includes(i.eq))?.id;
  return mapItems(d, node, (items) => balancePhases(items, mainId));
}
import type { DFix } from './validate';

const touch = (d: Diagram, patch: Partial<Diagram>): Diagram => ({ ...d, ...patch, updatedAt: new Date().toISOString() });

export function addNode(d: Diagram, n: DNode): Diagram {
  return touch(d, { nodes: [...d.nodes, n] });
}

export function updateNode(d: Diagram, id: string, patch: Partial<DNode>): Diagram {
  return touch(d, { nodes: d.nodes.map((n) => (n.id === id ? { ...n, ...patch } : n)) });
}

export function moveNode(d: Diagram, id: string, x: number, y: number): Diagram {
  return updateNode(pinBusEnds(d, id), id, { x: Math.max(0, snap(x)), y: Math.max(0, snap(y)) });
}

/** 움직이기 전에, 이 상자에 이어진 모선 쪽 끝 자리를 지금 자리로 고정 (예전 단선도 — 자리가 저장 안 된 선) */
export function pinBusEnds(d: Diagram, id: string): Diagram {
  const byId = new Map(d.nodes.map((n) => [n.id, n]));
  let changed = false;
  const edges = d.edges.map((e) => {
    if (e.from !== id && e.to !== id) return e;
    const a = byId.get(e.from);
    const b = byId.get(e.to);
    if (!a || !b) return e;
    const next = { ...e };
    if (a.kind === 'bus' && next.fx === undefined) next.fx = busOffset(a, b);
    if (b.kind === 'bus' && next.tx === undefined) next.tx = busOffset(b, a);
    if (next.fx !== e.fx || next.tx !== e.tx) changed = true;
    return next;
  });
  return changed ? { ...d, edges } : d;
}

export function removeNode(d: Diagram, id: string): Diagram {
  return touch(d, { nodes: d.nodes.filter((n) => n.id !== id), edges: d.edges.filter((e) => e.from !== id && e.to !== id) });
}

/** 전원(수전)에서 선을 따라 내려가 닿는 상자들 */
export function poweredNodes(d: Diagram): Set<string> {
  const out = new Set(d.nodes.filter((n) => n.kind === 'source' || (n.kind === 'equipment' && !!n.eq && POWER_ORIGIN_EQ.has(n.eq))).map((n) => n.id));
  const queue = [...out];
  while (queue.length) {
    const id = queue.shift()!;
    for (const e of d.edges)
      if (e.from === id && !out.has(e.to)) {
        out.add(e.to);
        queue.push(e.to);
      }
  }
  return out;
}

/**
 * 선 방향 = 전력 흐름 (2026-12-01: 연결점 끌기·연결하기가 시작 상자를 늘 전원 쪽으로 잡아 거꾸로 이어지던 문제)
 * 수전 → 이미 전원을 받는 상자 → (둘 다 같으면) 위에 있는 상자 순으로 전원 쪽(from)을 정한다.
 */
export function orientEdge(d: Diagram, a: string, b: string): [string, string] {
  const na = d.nodes.find((n) => n.id === a);
  const nb = d.nodes.find((n) => n.id === b);
  if (!na || !nb) return [a, b];
  const origin = (n: DNode) => n.kind === 'source' || (n.kind === 'equipment' && !!n.eq && POWER_ORIGIN_EQ.has(n.eq));
  const terminal = (n: DNode) => n.kind === 'equipment' && !!n.eq && TERMINAL_EQ.has(n.eq);
  if (origin(na) && !origin(nb)) return [a, b];
  if (origin(nb) && !origin(na)) return [b, a];
  // 끝단 기기(부하·피뢰기 등)는 늘 아래쪽
  if (terminal(na) && !terminal(nb)) return [b, a];
  if (terminal(nb) && !terminal(na)) return [a, b];
  const p = poweredNodes(d);
  if (p.has(a) && !p.has(b)) return [a, b];
  if (p.has(b) && !p.has(a)) return [b, a];
  return na.y <= nb.y ? [a, b] : [b, a];
}

/** 선 잇기 — 같은 상자·같은 선은 무시. 방향은 전력 흐름(orientEdge) */
export function connect(d: Diagram, a0: string, b0: string): Diagram {
  if (a0 === b0) return d;
  if (d.edges.some((e) => (e.from === a0 && e.to === b0) || (e.from === b0 && e.to === a0))) return d;
  const [a, b] = orientEdge(d, a0, b0);
  const na = d.nodes.find((n) => n.id === a);
  const nb = d.nodes.find((n) => n.id === b);
  if (!na || !nb) return d;
  // 모선에 붙는 자리는 이을 때 정해 둔다 (다른 상자를 움직여도 그대로)
  const e: DEdge = { id: newId('e'), from: a, to: b };
  if (na.kind === 'bus') e.fx = busOffset(na, nb);
  if (nb.kind === 'bus') e.tx = busOffset(nb, na);
  return touch(d, { edges: [...d.edges, e] });
}

export function removeEdge(d: Diagram, id: string): Diagram {
  return touch(d, { edges: d.edges.filter((e) => e.id !== id) });
}

export function updateEdge(d: Diagram, id: string, patch: Partial<DEdge>): Diagram {
  return touch(d, { edges: d.edges.map((e) => (e.id === id ? { ...e, ...patch } : e)) });
}

export function reverseEdge(d: Diagram, id: string): Diagram {
  return touch(d, { edges: d.edges.map((e) => (e.id === id ? { ...e, from: e.to, to: e.from } : e)) });
}

const mapItems = (d: Diagram, node: string, f: (items: PanelItem[]) => PanelItem[]): Diagram =>
  touch(d, { nodes: d.nodes.map((n) => (n.id === node && n.kind === 'panel' ? { ...n, items: f(n.items ?? []) } : n)) });

export const addItem = (d: Diagram, node: string, eq: string) => addItems(d, node, eq, 1);
/** 회로 여러 개 넣기 — 반 종류에 맞는 기본 정격·극수, 회로 이름은 '회로 n' */
export function addItems(d: Diagram, node: string, eq: string, count: number, base?: Partial<PanelItem>): Diagram {
  const n = d.nodes.find((x) => x.id === node);
  const pt = panelTypeById(n?.eq);
  return mapItems(d, node, (items) => {
    const hasMain = !!pt && items.some((i) => pt.main.includes(i.eq));
    const isMain = !!pt && !hasMain && pt.main.includes(eq);
    const def = pt ? defaultRating(pt.id, eq, isMain) : {};
    const start = items.filter((i) => !(pt?.main.includes(i.eq) && items.find((x) => pt.main.includes(x.eq)) === i)).length;
    const add = Array.from({ length: Math.max(1, Math.min(48, count)) }, (_, k) => ({
      id: newId('i'),
      eq,
      ...def,
      ...(isMain ? {} : { name: t('회로 {n}', { n: start + k + 1 }) }),
      ...base,
    }));
    return [...items, ...add];
  });
}
export const removeItem = (d: Diagram, node: string, item: string) => mapItems(d, node, (items) => items.filter((i) => i.id !== item));
export const updateItem = (d: Diagram, node: string, item: string, patch: Partial<PanelItem>) =>
  mapItems(d, node, (items) => items.map((i) => (i.id === item ? { ...i, ...patch } : i)));
export const setItemQty = (d: Diagram, node: string, item: string, qty: number) => {
  const q = clampQty(qty);
  return mapItems(d, node, (items) => items.map((i) => (i.id === item ? { ...i, qty: q > 1 ? q : undefined } : i)));
};
/** 수량 n 인 회로를 n 개의 회로로 나누기 — 회로마다 이름·부하·상을 따로 줄 수 있게 (이름 뒤에 -1, -2 …) */
export function splitItem(d: Diagram, node: string, item: string): Diagram {
  return mapItems(d, node, (items) =>
    items.flatMap((i) => {
      if (i.id !== item || (i.qty ?? 1) <= 1) return [i];
      const n = i.qty!;
      return Array.from({ length: n }, (_, k) => ({ ...i, id: k === 0 ? i.id : newId('i'), qty: undefined, ...(i.name ? { name: `${i.name}-${k + 1}` } : {}) }));
    }),
  );
}

export function moveItem(d: Diagram, node: string, item: string, dir: -1 | 1): Diagram {
  return mapItems(d, node, (items) => {
    const i = items.findIndex((x) => x.id === item);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= items.length) return items;
    const next = [...items];
    [next[i], next[j]] = [next[j], next[i]];
    return next;
  });
}

/** 선 가운데에 기기 넣기 (변압기·ATS) — 위·아래 상자 사이로, 아래쪽 상자들은 자리를 내준다 */
export function insertBetween(d: Diagram, edgeId: string, eq: string, hv?: DNode['hv'], lv?: DNode['lv']): Diagram {
  const e = d.edges.find((x) => x.id === edgeId);
  if (!e) return d;
  const a = d.nodes.find((n) => n.id === e.from)!;
  const b = d.nodes.find((n) => n.id === e.to)!;
  const sa = nodeSize(a);
  const n = makeNode('equipment', 0, 0, eq);
  if (isTransformer(eq)) Object.assign(n, { hv: hv ?? n.hv, lv: lv ?? n.lv });
  else n.v = lv ?? a.v ?? b.v ?? n.v;
  const sn = nodeSize(n);
  const ax = a.kind === 'bus' ? b.x + nodeSize(b).w / 2 : a.x + sa.w / 2;
  n.x = snap(ax - sn.w / 2);
  n.y = snap(a.y + sa.h + 40);
  // 새 상자 자리만큼 아래 상자들을 내린다 (새 상자 아래 끝 + 40 보다 위에 있는 b 와 그 아래)
  const shift = Math.max(0, n.y + sn.h + 40 - b.y);
  const nodes = d.nodes.map((x) => (shift && x.y >= b.y ? { ...x, y: x.y + shift } : x));
  return touch(d, {
    nodes: [...nodes, n],
    edges: [...d.edges.filter((x) => x.id !== edgeId), { id: newId('e'), from: a.id, to: n.id }, { id: newId('e'), from: n.id, to: b.id }],
  });
}

/**
 * 절체기로 두 전원 받기 (2026-12-03 배전 설계 검토: ATS 를 반의 '두 번째 전원'으로 잇던 구성 고치기)
 *  · ats 가 있으면: node 로 들어오는 다른 선(상용 전원)을 그 절체기로 옮긴다 → 상용·비상 → 절체기 → node
 *  · 없으면: node 바로 위에 새 절체기(eq)를 넣고 node 로 들어오던 선을 모두 절체기로, 절체기 → node 한 선
 */
export function insertTransfer(d: Diagram, nodeId: string, eq: string, atsId?: string): Diagram {
  const target = d.nodes.find((n) => n.id === nodeId);
  if (!target) return d;
  if (atsId) {
    if (!d.nodes.some((n) => n.id === atsId)) return d;
    const moved = d.edges.map((e) => (e.to === nodeId && e.from !== atsId ? { ...e, to: atsId, tx: undefined } : e));
    // 절체기 → node 선이 없으면 잇는다
    const edges = moved.some((e) => e.from === atsId && e.to === nodeId) ? moved : [...moved, { id: newId('e'), from: atsId, to: nodeId }];
    return touch(d, { edges });
  }
  const ts = nodeSize(target);
  const n = makeNode('equipment', 0, 0, eq);
  n.v = target.v ?? n.v;
  const sn = nodeSize(n);
  n.x = snap(target.x + ts.w / 2 - sn.w / 2);
  n.y = snap(target.y);
  // 새 절체기 자리만큼 node 와 그 아래 상자들을 내린다
  const shift = sn.h + 40;
  const nodes = d.nodes.map((x) => (x.y >= target.y ? { ...x, y: x.y + shift } : x));
  const edges = d.edges.map((e) => (e.to === nodeId ? { ...e, to: n.id, tx: undefined } : e));
  return touch(d, { nodes: [...nodes, n], edges: [...edges, { id: newId('e'), from: n.id, to: nodeId }] });
}

export function applyDFix(d: Diagram, f: DFix): Diagram {
  switch (f.type) {
    case 'setProduct':
      return f.item ? updateItem(d, f.node, f.item, { product: f.product }) : updateNode(d, f.node, { product: f.product });
    case 'setItemEq':
      return updateItem(d, f.node, f.item, { eq: f.eq, product: undefined, variant: undefined });
    case 'setItem':
      return updateItem(d, f.node, f.item, f.patch);
    case 'balancePhases':
      return balanceNode(d, f.node);
    case 'setEdge':
      return updateEdge(d, f.edge, f.patch);
    case 'setNode':
      return updateNode(d, f.node, f.patch);
    case 'addItem':
      return addItem(d, f.node, f.eq);
    case 'removeItem':
      return removeItem(d, f.node, f.item);
    case 'insertBetween':
      return insertBetween(d, f.edge, f.eq, f.hv, f.lv);
    case 'insertTransfer':
      return insertTransfer(d, f.node, f.eq, f.ats);
    case 'multi':
      return f.fixes.reduce((acc, x) => applyDFix(acc, x), d);
    case 'addFeeder': {
      // 보내는 반에 피더 회로를 넣고 그 선의 보내는 회로로 고정
      const id = newId('i');
      const next = mapItems(d, f.node, (items) => [
        ...items,
        { id, eq: f.eq, amps: f.amps, poles: f.poles ?? 3, name: f.name, ...(f.product ? { product: f.product } : {}), ...(f.variant ? { variant: f.variant } : {}) },
      ]);
      return updateEdge(next, f.edge, { feeder: id, ...(f.cable ? { cable: f.cable } : {}) });
    }
  }
}

/* ── 제품 목록 ─────────────────────────────────────────── */

export interface DBomRow {
  key: string;
  where: string;
  /** 발주용 형식: 제품 · 프레임 · 정격 · 극수 · 차단용량 */
  format: string;
  equipment: string;
  coverage: string;
  product: string;
  rating: string;
  qty: number;
}

const RATING_KEYS = ['ratedVoltage', 'ratedCurrent', 'capacity', 'breakingCapacity'];
function ratingText(productId: string | undefined, specs?: SpecsMap): string {
  const s = productId ? specs?.get(productId) : undefined;
  if (!s) return '';
  const seen = new Set<string>();
  return [...s.items, ...(s.variants?.[0]?.items ?? [])]
    .filter((i) => RATING_KEYS.includes(i.key))
    .filter((i) => (seen.has(i.key) ? false : (seen.add(i.key), true)))
    .slice(0, 2)
    .map((i) => `${i.label} ${i.value.replace(/\s*\([^)]*\)/g, '')}${i.unit ? ` ${i.unit}` : ''}`)
    .join(' · ');
}

export function diagramBom(d: Diagram, specs?: SpecsMap): DBomRow[] {
  const data = getData();
  const rows: DBomRow[] = [];
  const add = (key: string, where: string, eq: string, product: string | undefined, qty: number, extra = '') => {
    const e = data.equipmentTypeById.get(eq);
    if (!e) return;
    const p = product ? data.productById.get(product) : undefined;
    rows.push({
      key,
      where,
      format: p?.name ?? '',
      equipment: eqName(eq) + extra,
      coverage: COVERAGE_LABELS[e.coverage],
      product: p?.name ?? (e.coverage === 'owned' || e.coverage === 'partial' ? t('(제품 미선택)') : e.coverage === 'affiliate' ? COVERAGE_LABELS.affiliate : t(e.coverage === 'sourced' ? '자사 제품 없음@@sourced' : '자사 제품 없음')),
      rating: ratingText(product, specs),
      qty,
    });
  };
  const sorted = [...d.nodes].sort((a, b) => a.y - b.y || a.x - b.x);
  for (const n of sorted) {
    if (!n.eq) continue;
    const where = nodeTitle(n);
    const extra = n.kind === 'equipment' && isTransformer(n.eq) ? ` ${voltageLabel(n.hv)}/${voltageLabel(n.lv)} ${n.kVA ?? ''}kVA` : n.kind === 'panel' ? ` (${t('함체')})` : '';
    add(n.id, where, n.eq, n.product, n.qty ?? 1, extra);
    for (const it of n.items ?? []) {
      const before = rows.length;
      add(`${n.id}:${it.id}`, it.name ? `${where} › ${it.name}` : where, it.eq, it.product, it.qty ?? 1);
      if (rows.length === before) continue;
      const row = rows[rows.length - 1];
      const spec = itemSpecText(it, specs);
      if (spec) row.rating = spec;
      row.format = [row.format, variantLabel(it, specs), it.amps ? `${it.amps}A` : '', it.poles ? `${it.poles}P` : '', kaText(it, specs)].filter(Boolean).join(' · ');
    }
  }
  return rows;
}

/** 형식별 합계 — 같은 기기·형식은 한 줄로, 수량을 더한다 (발주·견적용) */
export interface DFormatRow {
  key: string;
  equipment: string;
  coverage: string;
  format: string;
  qty: number;
  where: string[];
}
export function bomByFormat(rows: DBomRow[]): DFormatRow[] {
  const map = new Map<string, DFormatRow>();
  for (const r of rows) {
    const key = `${r.equipment}|${r.format || r.product}`;
    const m = map.get(key);
    const at = r.where.split(' › ')[0];
    if (m) {
      m.qty += r.qty;
      if (!m.where.includes(at)) m.where.push(at);
    } else map.set(key, { key, equipment: r.equipment, coverage: r.coverage, format: r.format || r.product, qty: r.qty, where: [at] });
  }
  return [...map.values()];
}

export function diagramBomCsv(d: Diagram, rows: DBomRow[], today: string): string {
  const head = [
    [t('단선도 — {name}', { name: d.name })],
    [t('기준일 {date} · 상자 {n} · 선 {m}', { date: today, n: d.nodes.length, m: d.edges.length })],
    [t(DISCLAIMER)],
    [],
  ];
  // 고객 보기: 보유 상태(라인업 공백) 열을 뺀다 (2026-12-03 전문가 검토 — 고객 앞에 내부 정보가 나가지 않게)
  const cv = isCustomerView();
  const drop = <T,>(cols: T[], at: number) => (cv ? cols.filter((_, k) => k !== at) : cols);
  head.push(drop(['위치', '기기', '보유 상태', '선택 제품', '형식(발주용)', '대표 정격', '수량'], 2).map((h) => t(h)));
  const body = rows.map((r) => drop([r.where, r.equipment, r.coverage, r.product, r.format, r.rating, String(r.qty)], 2));
  const sum = bomByFormat(rows);
  body.push([], [t('형식별 합계')], drop(['기기', '보유 상태', '형식', '수량', '위치'], 1).map((h) => t(h)));
  for (const s of sum) body.push(drop([s.equipment, s.coverage, s.format, String(s.qty), s.where.join(', ')], 1));
  return '﻿' + [...head, ...body].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/**
 * 비어 있는 제품을 정격이 맞는 자사 제품으로 채우기 — 상자 전압(변압기는 1차) 이상, 정격 정보가 있는 제품 먼저.
 * 변압기 아래 저압반 주차단기(ACB)는 변압기 2차 정격전류까지 맞는 제품·옵션.
 * 반 안 차단기(RATED_EQ)는 모두 그 반의 예상 단락전류(sc.ts) 이상 차단용량인 제품·프레임 (2026-12-03: 예전엔 저압반 주차단기만 봤다)
 */
export function fillProducts(d: Diagram, specs?: SpecsMap): Diagram {
  if (!specs) return d;
  // 제품 이름 비교는 한국어 원문으로 (영어 화면에서도 같은 제품을 고르게)
  const src = getSourceData();
  const koName = (x: { id: string; name: string }) => src.productById.get(x.id)?.name ?? x.name;
  const pick = (eq: string, v: DNode['v'], needA?: number, needKA?: number, prefer?: string): string | undefined => {
    const vo = voltageOf(v);
    // 분전반 안 품목은 '분전반용' 제품을 먼저
    const list = [...candidateProducts(eq)].sort((a, b) => (prefer ? Number(koName(b).includes(prefer)) - Number(koName(a).includes(prefer)) : 0));
    const ok = list.filter((p) => {
      const s = specs.get(p.id);
      if (!s) return false;
      if (isInstrumentProduct(p.id)) return true;
      const r = productRatings(s);
      const kv = maxOf(r.kV);
      if (vo && !vo.dc && kv !== undefined && kv < vo.kV * 0.95) return false;
      if (needA !== undefined && (maxOf(r.A) ?? Infinity) < needA) return false;
      if (needKA !== undefined && (maxOf(r.kA) ?? Infinity) < needKA) return false;
      return true;
    });
    return ok[0]?.id ?? list.find((p) => !specs.has(p.id))?.id;
  };
  let changed = false;
  const nodes = d.nodes.map((n) => {
    if (!n.eq || (n.kind !== 'equipment' && n.kind !== 'panel')) return n;
    let next = n;
    if (!n.product) {
      const pid = pick(n.eq, isTransformer(n.eq) ? n.hv : n.v);
      if (pid) next = { ...next, product: pid };
    }
    if (n.kind === 'panel' && n.items?.some((i) => !i.product)) {
      const pt = panelTypeById(n.eq);
      const tr = upstreamTransformer(d, n.id);
      const lv = tr?.lv ? voltageOf(tr.lv) : undefined;
      const need = tr?.kVA && lv && !lv.dc ? { a: trSecondaryA(tr.kVA, lv.kV), ka: trTerminalKA(tr.kVA, lv.kV, tr.pctZ ?? 6) } : undefined;
      const mainId = n.items.find((i) => pt?.main.includes(i.eq))?.id;
      const prefer = pt?.id === 'panelboard' ? '분전반' : undefined;
      const scKA = panelNeedKA(d, n.id, mainId && pt?.id === 'lv-swgr' ? need?.ka : undefined);
      const isMainLv = (i: PanelItem) => i.id === mainId && pt?.id === 'lv-swgr';
      next = { ...next, items: n.items.map((i) => (i.product ? i : { ...i, product: pick(i.eq, n.v, isMainLv(i) ? need?.a : undefined, breaksFault(i.eq) ? scKA : undefined, prefer) })) };
    }
    // 정격전류·극수·프레임이 비어 있으면 기본값 (저압반 주차단기는 변압기 2차 정격전류 이상)
    if (n.kind === 'panel' && next.items?.length) {
      const pt = panelTypeById(n.eq);
      const tr = upstreamTransformer(d, n.id);
      const lv = tr?.lv ? voltageOf(tr.lv) : undefined;
      const needA = tr?.kVA && lv && !lv.dc ? trSecondaryA(tr.kVA, lv.kV) : undefined;
      const mainId = next.items.find((i) => pt?.main.includes(i.eq))?.id;
      const scKA = panelNeedKA(d, n.id);
      const items = next.items.map((i) => {
        if (!pt) return i;
        const isMain = i.id === mainId;
        const def = defaultRating(pt.id, i.eq, isMain);
        let amps = i.amps ?? (isMain && pt.id === 'lv-swgr' && needA ? stdAtLeast(needA) : def.amps);
        const opts = amps ? ampsOptions(i.product, undefined, specs) : [];
        if (amps && opts.length && !opts.includes(amps)) amps = opts.find((a) => a >= amps!) ?? opts[opts.length - 1];
        // 차단기는 예상 단락전류 이상 차단용량 프레임을 먼저 (정격전류 범위에 맞을 때), 아니면 정격전류만 맞는 가장 작은 프레임
        const byKA = !i.variant && i.product && scKA && breaksFault(i.eq) ? variantForKA(i.product, scKA, amps, specs)?.id : undefined;
        const kaOk = byKA && ampsInRange({ ...i, amps, variant: byKA }, specs) ? byKA : undefined;
        const variant = i.variant ?? kaOk ?? (i.product ? variantFor(i.product, amps, specs)?.id : undefined);
        const patch = { amps, poles: i.poles ?? def.poles, variant };
        return patch.amps === i.amps && patch.poles === i.poles && patch.variant === i.variant ? i : { ...i, ...patch };
      });
      if (items.some((x, k) => x !== next.items![k])) next = { ...next, items };
    }
    if (next !== n) changed = true;
    return next;
  });
  return changed ? touch(d, { nodes }) : d;
}

export { TRANSFORMERS };

/** 단락전류를 끊어야 하는 반 안 차단기 (정격전류 고르는 기기 중 버스웨이·개폐기·접촉기 제외) */
function breaksFault(eq: string): boolean {
  return RATED_EQ.has(eq) && !['busway', 'lbs', 'alts', 'lv-ats', 'ms', 'vc-vi'].includes(eq);
}
/** 반의 예상 단락전류 (kA) — 피더 전선까지 반영한 값(sc.ts), 계산이 안 되면 fallback */
function panelNeedKA(d: Diagram, nodeId: string, fallback?: number): number | undefined {
  return shortCircuitKA(d, nodeId) ?? fallback;
}

/**
 * 아래 상자를 위 상자 바로 밑 빈 자리로 (연결 안내 '잇기' — 옆·위에 있던 새 상자를 이으면 선이 상자 위로 돌아가던 문제, 2026-12-01)
 * 이미 위 상자보다 충분히 아래(40px 이상)면 그대로.
 */
export function placeBelow(d: Diagram, nodeId: string, upstreamId: string): Diagram {
  const n = d.nodes.find((x) => x.id === nodeId);
  const u = d.nodes.find((x) => x.id === upstreamId);
  if (!n || !u) return d;
  const su = nodeSize(u);
  const sn = nodeSize(n);
  if (n.y >= u.y + su.h + 40) return d;
  const M = 30;
  const free = (x: number, y: number) =>
    d.nodes.every((m) => {
      if (m.id === nodeId) return true;
      const s0 = nodeSize(m);
      return x + sn.w + M <= m.x || m.x + s0.w + M <= x || y + sn.h + M <= m.y || m.y + s0.h + M <= y;
    });
  const cx = u.kind === 'bus' ? n.x : u.x + su.w / 2 - sn.w / 2;
  for (let dy = 60; dy < 2000; dy += 40)
    for (const dx of [0, sn.w + 40, -(sn.w + 40), 2 * (sn.w + 40), -2 * (sn.w + 40)]) {
      const x = Math.max(0, cx + dx);
      const y = u.y + su.h + dy;
      if (free(x, y)) return moveNode(d, nodeId, x, y);
    }
  return d;
}

