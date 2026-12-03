/**
 * 단선도 그리기 — 확인 규칙 (DRW-01~23). 결과는 안내이며 설계 검토가 아니다 (DISCLAIMER 공용).
 *  01 연결 안 된 상자          02 선 양 끝 전압이 다름 → 사이에 변압기 넣기
 *  03 제품 정격전압 < 상자 전압 → 맞는 제품·옵션       04 자사 보유가 아닌 기기 (안내)
 *  05 발전기가 ATS 없이 연결 → ATS 넣기                06 반 안에 넣을 수 없는 기기 → 바꾸기·빼기
 *  07 반에 주차단기 없음 → 넣기                        08 특고압반 VCB 에 보호계전기 없음 → 넣기
 *  09 변압기 아래 저압 주차단기 정격전류·차단용량 (변압기 용량 기준)
 *  10 반 안 분기 회로 정격전류 > 주차단기 정격전류   11 고른 정격전류가 제품·옵션 범위 밖 → 맞는 옵션
 *  12 변압기 아래 저압반 주차단기에 고른 정격전류 < 변압기 2차 정격전류
 *  13 회로 부하 전류 > 그 회로 차단기 정격     14 설비불평형률 30% 초과 → 상 자동 배분
 *  15 상 최대 부하 전류 > 주차단기 정격
 *  16 반 안 차단기 차단용량 < 예상 단락전류 (위 변압기 %Z 기준)  17 고른 전선이 차단기 정격보다 가늚
 *  18 전압강하 5% 초과 → 굵은 전선
 *  19 반 → 반 피더: 하위 주차단기가 상위 보내는 차단기보다 큼 → 보내는 차단기를 하위 주차단기 이상(1.0배)으로 (보호협조)
 *     정격 비 1.6배 미만은 참고 (1.6배는 퓨즈 선택차단 기준 — 차단기는 단한시 지연·선택차단표로 확인, 위쪽 ACB 면 ST ≥ 0.1초)
 *  20 피더 전선이 보내는 차단기 정격보다 가늚
 *  21 변압기 아래 합산 부하(÷역률 0.9) > 변압기 용량 → 용량 올리기 (80% 넘으면 참고)
 *  22 반 아래쪽까지 합산한 부하 전류 > 그 반 주차단기
 *  23 아래 반·부하로 가는 선에 보내는 회로를 정할 수 없음 (부하 중복 합산 가능) — 참고
 *  24 이중 연결 — 전원 쪽 선이 둘 이상인 상자는 절체기(ATS·ALTS) 자신이어야 함 (2026-12-03: 절체기를 '두 번째 전원'으로 반에 잇던 구성도 지적)
 *  25 끝단 기기 아래 연결   26 전원 기기 위 연결
 *  27 절체기(ATS·ALTS)에 들어오는 선은 2개 (상용 + 예비/비상) — 아니면 경고
 *  28 피더 전선 단락 열적 강도: S < √(I²t)/k (k = 143 XLPE 구리, t = 0.1초) → 굵은 전선
 */
import { getData, type SpecsMap } from '../../data/load';
import { t } from '../i18n';
import type { Coverage } from '../schema';
import { maxOf, productRatings, trSecondaryA } from '../builder/specParse';
import { candidateProducts, isInstrumentProduct, smallestVariant } from '../builder/validate';
import { ampsInRange, ampsOptions, stdAtLeast, variantFor, RATED_EQ } from './ratings';
import { PF, STD_KVA, UNBALANCE_LIMIT, circuitAmps, downstreamKW, ownKW, phaseSummary, transformerLoadPct } from './load';
import { cableAmps, cableForDrop, recommendCable, shortCircuitMinMM2, voltageDrop, CABLE_SIZES } from './cable';
import { itemKA, variantForKA } from './ratings';
import { shortCircuitKA, trTerminalKA } from './sc';
import { ACB_ST_DELAY, FEEDER_RATIO, FEEDER_RATIO_INFO, cumulativeFeederDrop, feederCableFor, feederMap, pinFeederFixes, vdLimitFor, worstIncomingFeeder } from './feeder';

/** 저압 반 전류: 380V 삼상, 220V 반은 단상 */
const panelAmps = (kw: number, v?: string) => (v === '0.22' ? (kw * 1000) / (220 * PF) : (kw * 1000) / (Math.sqrt(3) * 380 * PF));

/** 보호협조 참고 배수 (퓨즈 선택차단 1.6배 규칙) — 차단기 제안은 1.0배(FEEDER_RATIO), 이 값은 참고 안내에만 */
export const SELECTIVITY_RATIO = FEEDER_RATIO_INFO;
import {
  feederSource as feederSourceOf,
  eqName,
  POWER_ORIGIN_EQ,
  TERMINAL_EQ,
  isOffLine,
  isTransformer,
  nodeTitle,
  panelTypeById,
  sameSystem,
  sideVoltage,
  voltageLabel,
  voltageOf,
  type DEdge,
  type DNode,
  type Diagram,
  type PanelItem,
  type VoltageId,
} from './model';

export type DFix =
  | { type: 'setProduct'; node: string; item?: string; product: string }
  | { type: 'setItemEq'; node: string; item: string; eq: string }
  | { type: 'setItem'; node: string; item: string; patch: Partial<PanelItem> }
  | { type: 'balancePhases'; node: string }
  | { type: 'setEdge'; edge: string; patch: Partial<DEdge> }
  | { type: 'setNode'; node: string; patch: Partial<DNode> }
  | { type: 'multi'; fixes: DFix[] }
  | { type: 'addFeeder'; node: string; edge: string; eq: string; amps: number; poles?: 1 | 2 | 3 | 4; cable?: number; name?: string; product?: string; variant?: string }
  | { type: 'addItem'; node: string; eq: string }
  | { type: 'removeItem'; node: string; item: string }
  | { type: 'insertBetween'; edge: string; eq: string; hv?: VoltageId; lv?: VoltageId }
  /** 절체기로 받게 고치기 — ats 가 있으면 node 로 들어오는 다른 선을 그 절체기로 옮기고, 없으면 node 바로 위에 새 절체기(eq)를 넣어 들어오는 선을 모두 그쪽으로 */
  | { type: 'insertTransfer'; node: string; eq: string; ats?: string };

export interface DIssue {
  key: string;
  rule: string;
  severity: 'error' | 'warn' | 'info';
  message: string;
  node?: string;
  item?: string;
  edge?: string;
  fix?: { label: string; fix: DFix };
}

const COVERAGE_NOTE: Partial<Record<Coverage, string>> = {
  missing: '자사 제품이 없습니다(미보유).',
  developing: '자사에서 개발 중이라 아직 고를 제품이 없습니다.',
  affiliate: '계열사 제품으로 공급합니다.',
  sourced: '수배전반 구성품으로 타사 제품을 넣어 공급합니다.',
  na: '자사 사업 범위 밖 기기입니다(다른 회사 제품).',
};

const fmt = (n: number, d = 0) => n.toLocaleString('ko-KR', { maximumFractionDigits: d });

/** 두 전압 사이에 넣을 변압기 (위 → 아래) */
export function pickTransformer(upper: VoltageId, lower: VoltageId): string {
  if (lower === 'dc0.8') return 'sst';
  const a = voltageOf(upper)!.kV;
  const b = voltageOf(lower)!.kV;
  if (b > a) return 'step-up-tr';
  if (a >= 154) return 'main-tr';
  return 'cast-tr';
}

/** 반 안 품목을 다른 전압 반에 맞게 바꿀 기기 */
const SWAP: Record<string, string> = { vcb: 'acb', acb: 'vcb', lbs: 'mccb', mccb: 'branch-mccb', 'branch-mccb': 'mccb', 'protection-relay': 'power-meter', 'power-meter': 'protection-relay', la: 'spd', spd: 'la', alts: 'lv-ats', 'lv-ats': 'alts' };

const ATS = new Set(['lv-ats', 'alts']);
/** 두 전원을 받는 절체기 */
const DUAL_OK = new Set(['ats', 'lv-ats', 'alts', 'mv-ats']);
const GENERATORS = new Set(['generator', 'emergency-gen']);

function ratingIssues(out: DIssue[], key: string, label: string, eq: string, productId: string | undefined, v: VoltageId | undefined, specs: SpecsMap | undefined, node: string, item?: string) {
  if (!productId || !v || !specs) return;
  const vo = voltageOf(v)!;
  if (vo.dc || isInstrumentProduct(productId)) return;
  const spec = specs.get(productId);
  if (!spec) return;
  const r = productRatings(spec);
  const kV = maxOf(r.kV);
  const need = vo.kV * 0.95;
  const p = getData().productById.get(productId);
  if (kV === undefined || !p) return;
  if (kV < need) {
    const alts = candidateProducts(eq)
      .filter((x) => x.id !== productId && specs.has(x.id) && (maxOf(productRatings(specs.get(x.id)).kV) ?? 0) >= need)
      .map((x) => {
        const xr = productRatings(specs.get(x.id));
        const vv = smallestVariant(xr.variants, 'kV', need);
        return { x, vv, score: Math.min(...(vv ? vv.kV : xr.kV).filter((n) => n >= need)) };
      })
      .sort((m, n) => m.score - n.score);
    const best = alts[0];
    out.push({
      key: `${key}:03`,
      rule: 'DRW-03',
      severity: 'error',
      message: t('{label}: {p} 정격전압은 최대 {kv}kV라 {v}에 맞지 않습니다.', { label, p: p.name, kv: fmt(kV, 1), v: vo.label }),
      node,
      item,
      fix: best ? { label: t('{name}(으)로 바꾸기', { name: `${best.x.name}${best.vv ? ` ${best.vv.label}` : ''}` }), fix: { type: 'setProduct', node, item, product: best.x.id } } : undefined,
    });
  }
}

function coverageIssue(out: DIssue[], key: string, label: string, eq: string, node: string, item?: string) {
  const e = getData().equipmentTypeById.get(eq);
  const note = e ? COVERAGE_NOTE[e.coverage] : undefined;
  if (note) out.push({ key: `${key}:04`, rule: 'DRW-04', severity: 'info', message: `${label}: ${t(note)}`, node, item });
}

/** 변압기 아래쪽으로 이어진 상자 찾기 — node 에서 위(전원 쪽)로 올라가며 처음 만나는 변압기 */
/** 반의 예상 단락전류 (kA) — 변압기 바로 아래 반(사이에 다른 반 없음)만: 변압기 2차 단락전류 (무한 모선·전선 임피던스 무시, 보수적). 다른 반을 거친 반은 전선 임피던스를 몰라 계산하지 않음 */
export function panelShortCircuitKA(d: Diagram, nodeId: string): number | undefined {
  return shortCircuitKA(d, nodeId);
}

export function upstreamTransformer(d: Diagram, nodeId: string): DNode | undefined {
  const byId = new Map(d.nodes.map((n) => [n.id, n]));
  const seen = new Set<string>([nodeId]);
  let frontier = [nodeId];
  for (let depth = 0; depth < 5 && frontier.length; depth++) {
    const next: string[] = [];
    for (const id of frontier)
      for (const e of d.edges.filter((x) => x.to === id)) {
        const up = byId.get(e.from);
        if (!up || seen.has(up.id)) continue;
        seen.add(up.id);
        if (up.kind === 'equipment' && isTransformer(up.eq)) return up;
        if (up.kind === 'bus' || up.kind === 'equipment') next.push(up.id);
      }
    frontier = next;
  }
  return undefined;
}

function mainBreakerCheck(out: DIssue[], d: Diagram, n: DNode, label: string, eq: string, productId: string | undefined, specs: SpecsMap | undefined, item?: string) {
  if (!productId || !specs) return;
  const tr = upstreamTransformer(d, n.id);
  if (!tr || !tr.kVA || !tr.lv) return;
  const lv = voltageOf(tr.lv)!;
  if (lv.dc) return;
  const spec = specs.get(productId);
  const p = getData().productById.get(productId);
  if (!spec || !p) return;
  const r = productRatings(spec);
  const need = trSecondaryA(tr.kVA, lv.kV);
  const isc = trTerminalKA(tr.kVA, lv.kV, tr.pctZ ?? 6);
  const a = maxOf(r.A);
  const ka = maxOf(r.kA);
  const key = `${n.id}${item ? `:${item}` : ''}`;
  const better = () => {
    const alt = candidateProducts(eq)
      .filter((x) => x.id !== productId && specs.has(x.id))
      .map((x) => ({ x, r: productRatings(specs.get(x.id)) }))
      .filter(({ r: xr }) => (maxOf(xr.A) ?? 0) >= need && (maxOf(xr.kA) ?? Infinity) >= isc)
      .map(({ x, r: xr }) => ({ x, v: smallestVariant(xr.variants, 'A', need), m: Math.min(...xr.A.filter((n2) => n2 >= need)) }))
      .sort((m, n2) => m.m - n2.m)[0];
    return alt ? { label: t('{name}(으)로 바꾸기', { name: `${alt.x.name}${alt.v ? ` ${alt.v.label}` : ''}` }), fix: { type: 'setProduct' as const, node: n.id, item, product: alt.x.id } } : undefined;
  };
  const trName = nodeTitle(tr);
  if (a !== undefined && a < need)
    out.push({ key: `${key}:09a`, rule: 'DRW-09', severity: 'warn', message: t('{tr} {kva}kVA의 2차 정격전류는 약 {need}A입니다. {label} {p}은(는) 최대 {a}A라 부족합니다.', { tr: trName, kva: fmt(tr.kVA), need: fmt(need), label, p: p.name, a: fmt(a) }), node: n.id, item, fix: better() });
  else if (a !== undefined) {
    const v = smallestVariant(r.variants, 'A', need);
    out.push({ key: `${key}:09i`, rule: 'DRW-09', severity: 'info', message: t('참고: {tr} {kva}kVA 2차 정격전류 약 {need}A.{more}', { tr: trName, kva: fmt(tr.kVA), need: fmt(need), more: v ? t(' {p}에서는 {v} 이상을 고르세요.', { p: p.name, v: v.label }) : '' }), node: n.id, item });
  }
  if (ka !== undefined && ka < isc)
    out.push({ key: `${key}:09k`, rule: 'DRW-09', severity: 'warn', message: t('예상 단락전류 약 {isc}kA(%Z {z}% 가정)보다 {p} 차단용량(최대 {ka}kA)이 작습니다.', { isc: fmt(isc, 1), z: tr.pctZ ?? 6, p: p.name, ka: fmt(ka) }), node: n.id, item, fix: better() });
}

export function validateDiagram(d: Diagram, specs?: SpecsMap): DIssue[] {
  const out: DIssue[] = [];
  const byId = new Map(d.nodes.map((n) => [n.id, n]));
  const degree = new Map<string, number>();
  for (const e of d.edges) {
    degree.set(e.from, (degree.get(e.from) ?? 0) + 1);
    degree.set(e.to, (degree.get(e.to) ?? 0) + 1);
  }

  for (const n of d.nodes) {
    const title = nodeTitle(n);
    // 01 연결
    if (d.nodes.length > 1 && !degree.get(n.id) && !(n.kind === 'equipment' && isOffLine(n.eq)))
      out.push({ key: `${n.id}:01`, rule: 'DRW-01', severity: 'warn', message: t("'{title}'이(가) 어느 선에도 연결되지 않았습니다. 아래 연결점을 끌어 다른 상자에 놓거나 '연결하기'를 누르세요.", { title }), node: n.id });

    if (n.kind === 'equipment' && n.eq) {
      coverageIssue(out, n.id, title, n.eq, n.id);
      ratingIssues(out, n.id, title, n.eq, n.product, isTransformer(n.eq) ? n.hv : n.v, specs, n.id);
      if (n.eq === 'acb') mainBreakerCheck(out, d, n, title, n.eq, n.product, specs);
      // 21 변압기 용량 vs 아래 합산 부하
      if (isTransformer(n.eq) && n.kVA) {
        const pct = transformerLoadPct(d, n);
        if (pct !== undefined && pct > 100) {
          const need = (downstreamKW(d, n.id) / PF) * 1.0;
          // 고친 뒤 바로 80% 참고가 다시 뜨지 않게 80% 여유로 제안
          const up = STD_KVA.find((k) => k >= need / 0.8) ?? Math.ceil(need / 0.8);
          out.push({
            key: `${n.id}:21`,
            rule: 'DRW-21',
            severity: 'warn',
            message: t("'{title}' 아래 합산 부하 약 {need}kVA(역률 0.9 가정)가 용량 {kva}kVA의 {pct}%입니다.", { title, need: fmt(need), kva: fmt(n.kVA), pct: fmt(pct) }),
            node: n.id,
            fix: { label: t('{kva}kVA로 올리기', { kva: fmt(up) }), fix: { type: 'setNode', node: n.id, patch: { kVA: up } } },
          });
        } else if (pct !== undefined && pct > 80)
          out.push({ key: `${n.id}:21i`, rule: 'DRW-21', severity: 'info', message: t("참고: '{title}' 부하율 약 {pct}%입니다. 증설 여유를 생각하면 80% 안쪽이 좋습니다.", { title, pct: fmt(pct) }), node: n.id });
      }
      if (n.eq === 'vcb')
        out.push({ key: `${n.id}:08s`, rule: 'DRW-08', severity: 'info', message: t("'{title}': VCB는 보통 보호계전기와 함께 특고압 수배전반 안에 넣습니다. 반 상자로 그리면 안의 구성까지 확인할 수 있습니다.", { title }), node: n.id });
      // 05 발전기 → ATS
      if (GENERATORS.has(n.eq))
        for (const e of d.edges.filter((x) => x.from === n.id || x.to === n.id)) {
          const other = byId.get(e.from === n.id ? e.to : e.from);
          if (!other) continue;
          const hasAts = (other.kind === 'equipment' && ATS.has(other.eq ?? '')) || (other.kind === 'panel' && other.items?.some((i) => ATS.has(i.eq)));
          if (!hasAts && other.kind !== 'equipment')
            out.push({
              key: `${e.id}:05`,
              rule: 'DRW-05',
              severity: 'warn',
              message: t("'{title}'이(가) 자동절환개폐기(ATS) 없이 '{other}'에 바로 연결됐습니다. 상용 전원과 겹쳐 들어갈 수 있습니다.", { title, other: nodeTitle(other) }),
              node: n.id,
              edge: e.id,
              // 상대 상자에 다른 전원(상용) 선도 들어오면 그 선까지 절체기로 받게 (절체기를 '두 번째 전원'으로 잇지 않게 — 2026-12-03)
              fix: {
                label: t('사이에 {eq} 넣기', { eq: n.v === '0.38' || n.v === '0.22' ? t('저압 ATS') : 'ALTS' }),
                fix:
                  e.to === other.id && d.edges.some((x) => x.to === other.id && x.id !== e.id)
                    ? { type: 'insertTransfer', node: other.id, eq: n.v === '0.38' || n.v === '0.22' ? 'lv-ats' : 'alts' }
                    : { type: 'insertBetween', edge: e.id, eq: n.v === '0.38' || n.v === '0.22' ? 'lv-ats' : 'alts' },
              },
            });
        }
    }

    if (n.kind === 'panel') {
      const pt = panelTypeById(n.eq);
      if (!pt) continue;
      if (n.eq) {
        coverageIssue(out, n.id, title, n.eq, n.id);
        ratingIssues(out, n.id, title, n.eq, n.product, n.v, specs, n.id);
      }
      const items = n.items ?? [];
      const mainItem = items.find((i) => pt.main.includes(i.eq));
      if (!mainItem)
        out.push({ key: `${n.id}:07`, rule: 'DRW-07', severity: 'warn', message: t("'{title}'에 주차단기가 없습니다. {list}를 넣으세요.", { title, list: pt.main.map(eqName).join(t(' 또는 ')) }), node: n.id, fix: { label: t('{eq} 넣기', { eq: eqName(pt.main[0]) }), fix: { type: 'addItem', node: n.id, eq: pt.main[0] } } });
      if (pt.id === 'mv-swgr' && items.some((i) => i.eq === 'vcb') && !items.some((i) => i.eq === 'protection-relay'))
        out.push({ key: `${n.id}:08`, rule: 'DRW-08', severity: 'warn', message: t("'{title}'의 VCB에 보호계전기가 없습니다. 고장이 나도 차단 신호를 받을 수 없습니다.", { title }), node: n.id, fix: { label: t('보호계전기 넣기'), fix: { type: 'addItem', node: n.id, eq: 'protection-relay' } } });
      for (const it of items) {
        const label = `${title} › ${eqName(it.eq)}`;
        if (!pt.accepts.includes(it.eq)) {
          const swap = SWAP[it.eq];
          const ok = swap && pt.accepts.includes(swap);
          out.push({
            key: `${n.id}:${it.id}:06`,
            rule: 'DRW-06',
            severity: 'error',
            message: t('{eq}은(는) {pt}({v})에 넣는 기기가 아닙니다. 이 반에는 {list} 등을 넣습니다.', { eq: eqName(it.eq), pt: pt.label, v: voltageLabel(n.v), list: pt.accepts.slice(0, 6).map(eqName).join(', ') }),
            node: n.id,
            item: it.id,
            fix: ok ? { label: t('{name}(으)로 바꾸기', { name: eqName(swap) }), fix: { type: 'setItemEq', node: n.id, item: it.id, eq: swap } } : { label: t('빼기'), fix: { type: 'removeItem', node: n.id, item: it.id } },
          });
          continue;
        }
        coverageIssue(out, `${n.id}:${it.id}`, label, it.eq, n.id, it.id);
        ratingIssues(out, `${n.id}:${it.id}`, label, it.eq, it.product, n.v, specs, n.id, it.id);
        if (it === mainItem && pt.id === 'lv-swgr') mainBreakerCheck(out, d, n, label, it.eq, it.product, specs, it.id);
        // 11 정격전류가 제품·옵션 범위 밖
        if (it.amps && it.product && !ampsInRange(it, specs)) {
          const v = variantFor(it.product, it.amps, specs);
          const opts = ampsOptions(it.product, it.variant, specs);
          out.push({
            key: `${n.id}:${it.id}:11`,
            rule: 'DRW-11',
            severity: 'warn',
            message: t('{label}: {a}A는 고른 제품·프레임 범위({min}~{max}A) 밖입니다.', { label, a: String(it.amps), min: Math.min(...opts), max: Math.max(...opts) }),
            node: n.id,
            item: it.id,
            fix: v ? { label: t('{name}(으)로 바꾸기', { name: v.label }), fix: { type: 'setItem', node: n.id, item: it.id, patch: { variant: v.id } } } : undefined,
          });
        }
      }
      // 10 분기 > 주차단기
      if (mainItem?.amps)
        for (const it of items) {
          if (it === mainItem || !it.amps || !RATED_EQ.has(it.eq) || it.amps <= mainItem.amps) continue;
          const up = stdAtLeast(it.amps);
          out.push({
            key: `${n.id}:${it.id}:10`,
            rule: 'DRW-10',
            severity: 'warn',
            message: t('{title} › {name} {a}A가 주차단기 {m}A보다 큽니다. 분기 회로는 주차단기보다 작아야 보호협조가 됩니다.', { title, name: it.name || eqName(it.eq), a: String(it.amps), m: String(mainItem.amps) }),
            node: n.id,
            item: it.id,
            fix: { label: t('주차단기를 {a}A로', { a: up }), fix: { type: 'setItem', node: n.id, item: mainItem.id, patch: { amps: up, variant: variantFor(mainItem.product, up, specs)?.id ?? mainItem.variant } } },
          });
        }
      // 22 아래쪽 반·부하까지 합산한 전류 vs 주차단기 (아래로 이어진 부하가 있을 때만)
      if ((n.v === '0.38' || n.v === '0.22') && mainItem?.amps) {
        const total = downstreamKW(d, n.id);
        if (total > ownKW(n, d) + 1e-9) {
          const ia = panelAmps(total, n.v);
          if (ia > mainItem.amps) {
            const up = stdAtLeast(ia);
            out.push({
              key: `${n.id}:22`,
              rule: 'DRW-22',
              severity: 'warn',
              message: t('{title} 아래쪽까지 합산한 부하 {kw}kW의 전류 약 {a}A가 주차단기 {m}A보다 큽니다.', { title, kw: fmt(total, 1), a: fmt(ia), m: String(mainItem.amps) }),
              node: n.id,
              item: mainItem.id,
              fix: { label: t('주차단기를 {a}A로', { a: up }), fix: { type: 'setItem', node: n.id, item: mainItem.id, patch: { amps: up, variant: variantFor(mainItem.product, up, specs)?.id ?? mainItem.variant } } },
            });
          }
        }
      }
      // 13~15 부하·상 (저압반)
      if (n.v === '0.38' || n.v === '0.22') {
        for (const it of items) {
          if (it === mainItem || !it.loadKW || !it.amps || !RATED_EQ.has(it.eq)) continue;
          const ia = circuitAmps(it);
          if (ia > it.amps) {
            const up = stdAtLeast(ia);
            out.push({
              key: `${n.id}:${it.id}:13`,
              rule: 'DRW-13',
              severity: 'warn',
              message: t('{title} › {name}: 부하 {kw}kW의 전류 약 {a}A가 차단기 {b}A보다 큽니다 (역률 0.9 가정).', { title, name: it.name || eqName(it.eq), kw: String(it.loadKW), a: fmt(ia, 1), b: String(it.amps) }),
              node: n.id,
              item: it.id,
              fix: { label: t('차단기를 {a}A로', { a: up }), fix: { type: 'setItem', node: n.id, item: it.id, patch: { amps: up, variant: variantFor(it.product, up, specs)?.id ?? it.variant } } },
            });
          }
        }
        const ps = phaseSummary(items, mainItem?.id);
        const demand = n.demand ?? 1;
        if (n.v !== '0.22' && ps.unbalance > UNBALANCE_LIMIT)
          out.push({
            key: `${n.id}:14`,
            rule: 'DRW-14',
            severity: 'warn',
            message: t('{title} 설비불평형률이 {u}%입니다 (R {r} · S {s} · T {t}kW). 30%를 넘지 않게 단상 회로를 상에 고르게 나누세요.', { title, u: fmt(ps.unbalance, 0), r: fmt(ps.single.R, 1), s: fmt(ps.single.S, 1), t: fmt(ps.single.T, 1) }),
            node: n.id,
            fix: { label: t('상 자동 배분'), fix: { type: 'balancePhases', node: n.id } },
          });
        if (mainItem?.amps && ps.maxPhaseA * demand > mainItem.amps) {
          const up = stdAtLeast(ps.maxPhaseA * demand);
          out.push({
            key: `${n.id}:15`,
            rule: 'DRW-15',
            severity: 'warn',
            message: t('{title} 부하가 가장 큰 상 전류 약 {a}A{demand}가 주차단기 {m}A보다 큽니다.', { title, a: fmt(ps.maxPhaseA * demand, 0), demand: demand < 1 ? t('(수용률 {d} 적용)', { d: demand }) : '', m: String(mainItem.amps) }),
            node: n.id,
            item: mainItem.id,
            fix: { label: t('주차단기를 {a}A로', { a: up }), fix: { type: 'setItem', node: n.id, item: mainItem.id, patch: { amps: up, variant: variantFor(mainItem.product, up, specs)?.id ?? mainItem.variant } } },
          });
        }
      }
      // 16 차단용량 / 17 전선 / 18 전압강하 (저압반)
      if (n.v === '0.38' || n.v === '0.22') {
        const isc = panelShortCircuitKA(d, n.id);
        const limit18 = vdLimitFor(d);
        const feederVd18 = cumulativeFeederDrop(d, n.id);
        const feederOver = feederVd18 > limit18;
        const worst = feederOver ? worstIncomingFeeder(d, n.id) : undefined;
        const upstreamOver = worst ? cumulativeFeederDrop(d, worst.from) > limit18 : false;
        if (feederOver && !upstreamOver) {
          const others = worst ? cumulativeFeederDrop(d, worst.from) : 0;
          const thick = worst ? feederCableFor(d, worst, Math.max(0.5, limit18 / 2 - others)) : undefined;
          out.push({
            key: `${n.id}:18f`,
            rule: 'DRW-18',
            severity: 'warn',
            message: t('{title}까지 간선 전압강하만 약 {vd}%로 기준 {limit}%를 넘습니다. 이 반으로 오는 피더 전선을 굵게 하세요.', { title, vd: fmt(feederVd18, 1), limit: limit18 }),
            node: n.id,
            edge: worst?.id,
            fix: worst && thick ? { label: t('피더 전선 {c}SQ로', { c: thick }), fix: { type: 'setEdge', edge: worst.id, patch: { cable: thick } } } : undefined,
          });
        }
        for (const it of items) {
          const lbl = `${title} › ${it === mainItem ? t('주차단기') : it.name || eqName(it.eq)}`;
          if (isc && RATED_EQ.has(it.eq) && it.product && it.eq !== 'busway') {
            const ka = itemKA(it, specs);
            if (ka !== undefined && ka < isc) {
              const v = variantForKA(it.product, isc, it.amps, specs);
              out.push({
                key: `${n.id}:${it.id}:16`,
                rule: 'DRW-16',
                severity: 'warn',
                message: t('{label}: 차단용량 {ka}kA가 이 반의 예상 단락전류 약 {isc}kA보다 작습니다 (변압기 %Z와 입력한 피더 전선 기준).', { label: lbl, ka: fmt(ka, 1), isc: fmt(isc, 1) }),
                node: n.id,
                item: it.id,
                fix: v ? { label: t('{name}(으)로 바꾸기', { name: v.label }), fix: { type: 'setItem', node: n.id, item: it.id, patch: { variant: v.id } } } : undefined,
              });
            }
          }
          if (it === mainItem || !it.amps) continue;
          const rec = recommendCable(it.amps);
          if (it.cable && rec && it.cable < rec)
            out.push({
              key: `${n.id}:${it.id}:17`,
              rule: 'DRW-17',
              severity: 'warn',
              message: t('{label}: 전선 {c}SQ(허용 약 {ca}A)가 차단기 {a}A보다 가늘어 과전류 때 전선을 보호하지 못합니다.', { label: lbl, c: String(it.cable), ca: String(cableAmps(it.cable)), a: String(it.amps) }),
              node: n.id,
              item: it.id,
              fix: { label: t('{c}SQ로', { c: rec }), fix: { type: 'setItem', node: n.id, item: it.id, patch: { cable: rec } } },
            });
          const vd = voltageDrop(it);
          // KEC 232.3.9 기본값: 조명 회로(이름에 조명·전등)는 조명 기준, 100m 넘는 배선은 길이 가산
          const limit = vdLimitFor(d, { lighting: /조명|전등|light/i.test(it.name ?? ''), lengthM: it.lengthM });
          const feederVd = cumulativeFeederDrop(d, n.id);
          if (!feederOver && vd !== undefined && vd + feederVd > limit) {
            const thick = cableForDrop(it, limit, feederVd);
            const byRating = !it.loadKW;
            out.push({
              key: `${n.id}:${it.id}:18`,
              rule: 'DRW-18',
              // 부하를 안 적었으면 차단기 정격으로 계산한 값이라 참고로만
              severity: byRating ? 'info' : 'warn',
              message: t('{label}: 전압강하 약 {vd}%{detail}로 기준 {limit}%를 넘습니다.{note}', {
                label: lbl,
                vd: fmt(vd + feederVd, 1),
                detail: feederVd ? t(' (간선 {f}% + 분기 {b}%)', { f: fmt(feederVd, 1), b: fmt(vd, 1) }) : '',
                limit,
                note: byRating ? t(' 부하를 안 적어 차단기 정격 전류로 계산했습니다.') : '',
              }),
              node: n.id,
              item: it.id,
              fix: thick ? { label: t('{c}SQ로', { c: thick }), fix: { type: 'setItem', node: n.id, item: it.id, patch: { cable: thick } } } : undefined,
            });
          }
        }
      }
      // 12 변압기 2차 전류보다 작은 주차단기 정격
      if (pt.id === 'lv-swgr' && mainItem?.amps) {
        const tr = upstreamTransformer(d, n.id);
        const lv = tr?.lv ? voltageOf(tr.lv) : undefined;
        if (tr?.kVA && lv && !lv.dc) {
          const need = trSecondaryA(tr.kVA, lv.kV);
          if (mainItem.amps < need) {
            const up = stdAtLeast(need);
            out.push({
              key: `${n.id}:${mainItem.id}:12`,
              rule: 'DRW-12',
              severity: 'warn',
              message: t('{title} 주차단기 {m}A가 {tr} {kva}kVA 2차 정격전류 약 {need}A보다 작습니다.', { title, m: String(mainItem.amps), tr: nodeTitle(tr), kva: fmt(tr.kVA), need: fmt(need) }),
              node: n.id,
              item: mainItem.id,
              fix: { label: t('{a}A로 올리기', { a: up }), fix: { type: 'setItem', node: n.id, item: mainItem.id, patch: { amps: up, variant: variantFor(mainItem.product, up, specs)?.id ?? mainItem.variant } } },
            });
          }
        }
      }
    }
  }

  // 19·20 반 → 반 피더 (보호협조·피더 전선)
  for (const e of d.edges) {
    const a = byId.get(e.from);
    if (a?.kind !== 'panel') continue;
    // 아래로 모선을 지나 이어진 반들
    const downs: { b: DNode; via: DEdge }[] = [];
    const b0 = byId.get(e.to);
    if (b0?.kind === 'panel') downs.push({ b: b0, via: e });
    else if (b0?.kind === 'bus') for (const e2 of d.edges.filter((x) => x.from === b0.id)) {
      const b = byId.get(e2.to);
      if (b?.kind === 'panel') downs.push({ b, via: e2 });
    }
    const pa = panelTypeById(a.eq);
    if (!pa) continue;
    for (const { b, via } of downs) {
      const pb = panelTypeById(b.eq);
      if (!pb) continue;
      const fm = feederMap(d).get(via.id);
      const upFeeder = fm?.item;
      const up = upFeeder ?? a.items?.find((i) => pa.main.includes(i.eq));
      const down = b.items?.find((i) => pb.main.includes(i.eq));
      if (!up?.amps || !down?.amps) continue;
      const upName = `${nodeTitle(a)} ${up === a.items?.find((i) => pa.main.includes(i.eq)) ? t('주차단기') : up.name || eqName(up.eq)}`;
      if (down.amps > up.amps) {
        out.push({
          key: `${via.id}:19a`,
          rule: 'DRW-19',
          severity: 'warn',
          message: t("보호협조: '{b}' 주차단기 {d}A가 위쪽 {up} {u}A보다 큽니다. 고장 때 위쪽이 먼저 떨어질 수 있습니다.", { b: nodeTitle(b), d: String(down.amps), up: upName, u: String(up.amps) }),
          node: b.id,
          edge: via.id,
          // 하위를 낮추면 하위 과부하 경고와 부딪치므로, 위쪽 보내는 회로를 하위 주차단기 이상(1.0배)으로 올리는 쪽을 제안
          // (2026-12-03: 예전 1.6배는 퓨즈 규칙이라 피더·전선을 과하게 키움)
          fix: {
            label: upFeeder
              ? t('위쪽 {name}를 {a}A로 (이 선에 고정)', { name: upFeeder.name || eqName(upFeeder.eq), a: stdAtLeast(down.amps * FEEDER_RATIO) })
              : t("'{a}'에 {n}A 피더 회로 넣기", { a: nodeTitle(a), n: stdAtLeast(down.amps * FEEDER_RATIO) }),
            fix: {
              type: 'multi',
              fixes: pinFeederFixes(d, via, a, upFeeder, stdAtLeast(down.amps * FEEDER_RATIO), {
                name: t('{b} 피더', { b: nodeTitle(b) }),
                variantOf: (p, amps) => variantFor(p, amps, specs)?.id,
              }),
            },
          },
        });
      } else if (up.amps < down.amps * SELECTIVITY_RATIO)
        out.push({
          key: `${via.id}:19b`,
          rule: 'DRW-19',
          severity: 'info',
          message:
            t("보호협조 참고: 위쪽 {up} {u}A와 '{b}' 주차단기 {d}A의 정격 비가 {r}배입니다. 차단기끼리는 정격 비만으로 선택 차단이 정해지지 않습니다 — 제조사 선택차단표로 확인하세요 (1.6배는 퓨즈 기준).", { up: upName, u: String(up.amps), b: nodeTitle(b), d: String(down.amps), r: (up.amps / down.amps).toFixed(2) }) +
            (up.eq === 'acb' ? t(' 위쪽이 ACB 면 단한시(ST) 지연을 {s}초 이상으로 두면 선택 차단이 됩니다.', { s: ACB_ST_DELAY }) : ''),
          node: b.id,
          edge: via.id,
        });
      const feederCable = via.cable ?? e.cable;
      // 보내는 회로를 알 때만 그 정격으로, 모르면 아래 반 주차단기 정격으로 판단
      const guard = upFeeder?.amps ?? down.amps;
      const rec = recommendCable(guard);
      if (feederCable && rec && feederCable < rec)
        out.push({
          key: `${via.id}:20`,
          rule: 'DRW-20',
          severity: 'warn',
          message: t("'{a}' → '{b}' 피더 전선 {c}SQ가 {who} {g}A보다 가늡니다.", { a: nodeTitle(a), b: nodeTitle(b), c: String(feederCable), who: upFeeder ? t('보내는 차단기') : t('아래 반 주차단기'), g: String(guard) }),
          node: b.id,
          edge: via.id,
          fix: { label: t('피더 전선 {c}SQ로', { c: rec }), fix: { type: 'setEdge', edge: via.id, patch: { cable: rec } } },
        });
    }
  }

  // 28 피더 전선 단락 열적 강도 (단열): 보내는 반의 예상 단락전류로 t = 0.1초 동안 견디는지 — S ≥ √(I²t)/k, k = 143 (XLPE 구리)
  //    분기 회로는 MCCB 순시(한류)로 훨씬 짧게 끊겨 여기서 보지 않음 (피더는 위쪽 ACB 단한시 지연 등으로 길어질 수 있음)
  for (const e of d.edges) {
    if (!e.cable) continue;
    const a0 = byId.get(e.from);
    // 모선에서 나가는 선은 그 모선에 물린 보내는 반 기준
    const a = a0?.kind === 'bus' ? feederSourceOf(d, e) : a0;
    if (!a || a.kind !== 'panel' || !(a.v === '0.38' || a.v === '0.22')) continue;
    const isc = shortCircuitKA(d, a.id);
    if (!isc) continue;
    const need = shortCircuitMinMM2(isc);
    if (e.cable >= need) continue;
    const thick = CABLE_SIZES.find((c) => c.mm2 >= need)?.mm2;
    const b = byId.get(e.to);
    out.push({
      key: `${e.id}:28`,
      rule: 'DRW-28',
      severity: 'warn',
      message: t("'{a}' → '{b}' 피더 전선 {c}SQ는 단락전류 약 {isc}kA를 0.1초 견디려면 {need}SQ 이상이어야 합니다 (단열 계산, k = 143 XLPE 구리).", { a: nodeTitle(a), b: b ? nodeTitle(b) : e.to, c: String(e.cable), isc: fmt(isc, 1), need: fmt(need, 1) }),
      node: e.to,
      edge: e.id,
      fix: thick ? { label: t('피더 전선 {c}SQ로', { c: thick }), fix: { type: 'setEdge', edge: e.id, patch: { cable: thick } } } : undefined,
    });
  }

  // 23 보내는 회로를 정할 수 없는 피더 — 위쪽 회로에 부하를 적었으면 아래 부하와 중복될 수 있다
  {
    const fm = feederMap(d);
    for (const e of d.edges) {
      const to = byId.get(e.to);
      const src = to && to.kind !== 'bus' ? feederSourceOf(d, e) : undefined;
      if (!src || fm.has(e.id) || !(src.items ?? []).some((i) => i.loadKW) || !downstreamKW(d, e.to)) continue;
      out.push({
        key: `${e.id}:23`,
        rule: 'DRW-23',
        severity: 'info',
        message: t("'{a}' → '{b}' 선에 보내는 회로를 정할 수 없습니다. 선을 눌러 '보내는 회로'를 고르면 부하가 두 번 더해지지 않습니다.", { a: nodeTitle(src), b: nodeTitle(to!) }),
        node: to!.id,
        edge: e.id,
      });
    }
  }

  // 24 이중 연결 — 한 상자에 전원 쪽 선이 둘 이상 (2026-12-01: '잇기'로 전원이 두 군데서 들어오던 문제)
  //    두 전원을 받아도 되는 것은 절체기(ATS·ALTS, 또는 ATS 를 넣은 반) 자신뿐 (2026-12-03 배전 설계 검토:
  //    예전엔 '절체기·발전기에서 오는 선이 하나라도 있으면' 정상으로 봐서, ATS 를 저압반의 두 번째 전원으로 잇는 잘못된 구성이 통과했다)
  // 27 절체기에 들어오는 선은 2개 (상용 + 예비/비상)
  {
    const isTransfer = (n: DNode) => (n.kind === 'equipment' && !!n.eq && DUAL_OK.has(n.eq)) || (n.kind === 'panel' && !!n.items?.some((i) => DUAL_OK.has(i.eq)));
    const incoming = new Map<string, string[]>();
    for (const e of d.edges) incoming.set(e.to, [...(incoming.get(e.to) ?? []), e.from]);
    for (const [id, froms] of incoming) {
      const n = byId.get(id);
      if (!n || froms.length < 2 || n.kind === 'bus' || n.kind === 'source') continue;
      if (isTransfer(n)) {
        out.push({ key: `${id}:24`, rule: 'DRW-24', severity: 'info', message: t("'{n}'에 전원 쪽 선이 {k}개입니다 (상용·비상 두 전원을 절체기로 받는 구성).", { n: nodeTitle(n), k: froms.length }), node: id });
        continue;
      }
      // 들어오는 선 하나가 절체기·발전기에서 오면: 절체기를 '두 번째 전원'으로 이은 구성 → 다른 선도 절체기로 받게
      const viaAts = froms.map((f) => byId.get(f)).find((fn) => !!fn && isTransfer(fn));
      const viaGen = froms.map((f) => byId.get(f)).find((fn) => !!fn?.eq && fn.kind === 'equipment' && GENERATORS.has(fn.eq));
      const list = froms.map((f) => `'${byId.get(f) ? nodeTitle(byId.get(f)!) : f}'`).join('·');
      if (viaAts || viaGen) {
        const lv = n.v === '0.38' || n.v === '0.22';
        out.push({
          key: `${id}:24`,
          rule: 'DRW-24',
          severity: 'warn',
          message: viaAts
            ? t("'{n}'에 전원 쪽 선이 {k}개({list})이고 그중 하나가 절체기 '{ats}'입니다. 절체기는 상용·비상 두 전원을 받아 한 선으로 내보내야 합니다 — 상용 전원 선도 절체기로 옮기세요.", { n: nodeTitle(n), k: froms.length, list, ats: nodeTitle(viaAts) })
            : t("'{n}'에 전원 쪽 선이 {k}개({list})입니다. 발전기와 상용 전원은 절체기(ATS)로 받아 한 선으로 이어야 합니다.", { n: nodeTitle(n), k: froms.length, list }),
          node: id,
          fix: viaAts
            ? { label: t("상용 전원 선을 '{ats}'로 옮기기", { ats: nodeTitle(viaAts) }), fix: { type: 'insertTransfer', node: id, eq: viaAts.eq ?? 'lv-ats', ats: viaAts.id } }
            : { label: t('위에 {eq} 넣어 두 전원 받기', { eq: lv ? t('저압 ATS') : 'ALTS' }), fix: { type: 'insertTransfer', node: id, eq: lv ? 'lv-ats' : 'alts' } },
        });
        continue;
      }
      out.push({
        key: `${id}:24`,
        rule: 'DRW-24',
        severity: 'error',
        message: t("'{n}'에 전원 쪽 선이 {k}개 들어옵니다({list}). 이중 연결 — 한 군데만 남기고 나머지 선을 지우세요.", { n: nodeTitle(n), k: froms.length, list }),
        node: id,
      });
    }
    // 27 절체기(ATS·ALTS 기기 상자)는 상용 + 예비/비상 두 선을 받아야 함
    for (const n of d.nodes) {
      if (n.kind !== 'equipment' || !n.eq || !DUAL_OK.has(n.eq)) continue;
      const k = incoming.get(n.id)?.length ?? 0;
      if (k === 2) continue;
      out.push({
        key: `${n.id}:27`,
        rule: 'DRW-27',
        severity: 'warn',
        message:
          k < 2
            ? t("'{n}'에 들어오는 선이 {k}개입니다. 절체기는 상용 + 예비(비상) 두 전원을 받아야 절체할 수 있습니다.", { n: nodeTitle(n), k })
            : t("'{n}'에 들어오는 선이 {k}개입니다. 절체기는 두 전원(상용 + 예비/비상)을 받습니다 — 3개 이상은 절체기를 나누거나 선을 정리하세요.", { n: nodeTitle(n), k }),
        node: n.id,
      });
    }
  }

  // 25 끝단 기기 아래 연결 · 26 전원 기기 위 연결 (2026-12-01 연결 전수 검토)
  for (const e of d.edges) {
    const a = byId.get(e.from);
    const b = byId.get(e.to);
    if (!a || !b) continue;
    if (a.kind === 'equipment' && a.eq && TERMINAL_EQ.has(a.eq))
      out.push({
        key: `${e.id}:25`,
        rule: 'DRW-25',
        severity: 'error',
        message: t("'{a}'은(는) 끝단 기기(부하이거나 모선에 곁가지로 붙는 보호·보상 기기)라 아래에 '{b}'을(를) 이을 수 없습니다. 위쪽 모선·반에서 따로 이으세요.", { a: nodeTitle(a), b: nodeTitle(b) }),
        edge: e.id,
        node: b.id,
      });
    if (b.kind === 'equipment' && b.eq && POWER_ORIGIN_EQ.has(b.eq) && a.kind !== 'source')
      out.push({
        key: `${e.id}:26`,
        rule: 'DRW-26',
        severity: 'error',
        message: t("'{b}'은(는) 전원이라 위에서 선을 받지 않습니다. '{b}'에서 '{a}' 쪽으로 이으세요.", { a: nodeTitle(a), b: nodeTitle(b) }),
        edge: e.id,
        node: b.id,
      });
  }

  // 02 선 양 끝 전압
  for (const e of d.edges) {
    const a = byId.get(e.from);
    const b = byId.get(e.to);
    if (!a || !b) continue;
    const va = sideVoltage(a, 'out');
    const vb = sideVoltage(b, 'in');
    if (!va || !vb || sameSystem(va, vb)) continue;
    const tr = pickTransformer(va, vb);
    out.push({
      key: `${e.id}:02`,
      rule: 'DRW-02',
      severity: 'error',
      message: t("'{a}'({va})와 '{b}'({vb})가 변압기 없이 연결됐습니다. 전압이 다른 구간 사이에는 변압기가 필요합니다.", { a: nodeTitle(a), va: voltageLabel(va), b: nodeTitle(b), vb: voltageLabel(vb) }),
      edge: e.id,
      node: b.id,
      fix: { label: t('사이에 {eq} 넣기', { eq: eqName(tr) }), fix: { type: 'insertBetween', edge: e.id, eq: tr, hv: va, lv: vb } },
    });
  }
  return out;
}

export interface DSummary {
  nodes: number;
  edges: number;
  attention: number;
  errors: number;
  notOwned: number;
}

export function summarizeDiagram(d: Diagram, issues: DIssue[]): DSummary {
  const eqs = d.nodes.flatMap((n) => [n.eq, ...(n.items ?? []).map((i) => i.eq)]).filter((x): x is string => !!x);
  const notOwned = eqs.filter((id) => {
    const c = getData().equipmentTypeById.get(id)?.coverage;
    return c && c !== 'owned' && c !== 'partial';
  }).length;
  return {
    nodes: d.nodes.length,
    edges: d.edges.length,
    attention: issues.filter((i) => i.severity !== 'info').length,
    errors: issues.filter((i) => i.severity === 'error').length,
    notOwned,
  };
}

export type { DEdge, PanelItem };
