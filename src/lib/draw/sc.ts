/**
 * 단선도 — 예상 단락전류 (3상, 참고 계산). 2026-12-03 배전 설계 검토로 IEC 60909 간이식으로 바꿈 (예전 값은 약 20% 작게 나옴).
 *  · Ik = c · Un / (√3 · |Z|), 전압계수 c = 1.05 (저압, 최대 단락전류)
 *  · 변압기: Zt = Un² / S × %Z, 저항분 Rt = Un² / S × 1% (자료가 없을 때 대표값), Xt = √(Zt² − Rt²),
 *    변압기 보정계수 KT = 0.95 · c / (1 + 0.6 · xT) 를 Rt·Xt 에 곱함 (IEC 60909-0 §6.3.3). 상위 계통은 무한 모선
 *  · 피더 전선(선에 굵기·길이를 넣은 경우): R = 0.0178 × L / A [Ω] (구리 20℃ — 단락전류는 최대값이라 상온 저항), X = 0.08 Ω/km
 *    (전압강하 계산은 운전 온도 저항을 따로 씀 — cable.ts)
 *  · 빠진 것: 전동기 기여 전류, 상위 계통(한전) 임피던스, 아크 저항 → 실제와 다를 수 있음 (SC_OMISSIONS)
 * 반에서 위로 올라가며 변압기를 찾는다. 다른 반에서 나온 선(피더)은 굵기·길이가 있어야 계산 — 없으면 '피더 정보 없음'.
 */
import { t } from '../i18n';
import { isTransformer, voltageOf, type DEdge, type DNode, type Diagram } from './model';

/** 구리 저항률 (Ω·mm²/m) — 운전 온도(약 70℃) 대표값. 예전 단락·전압강하 공용 값, 지금은 참고용으로만 남김 */
export const CU_RHO = 0.0225;
/** 구리 저항률 (Ω·mm²/m) — 20℃, 단락전류(최대) 계산용 (IEC 60909: 최대 단락전류는 20℃ 도체 저항) */
export const CU_RHO_SC = 0.0178;
export const CABLE_X_PER_M = 0.00008;
/** IEC 60909 전압계수 (저압, 최대 단락전류) */
export const SC_C_MAX = 1.05;
/** 변압기 저항분 %R 대표값 (자료가 없을 때) */
export const TR_PCT_R = 1;

/** 화면·검토서에 붙일 계산 근거와 빠진 것 */
export const scBasisText = () => t('IEC 60909 간이식(c = 1.05, 변압기 %R 1% 가정, 20℃ 전선 저항) · 전동기 기여 전류·상위 계통 임피던스는 빼고 계산');

/** 단락전류용 전선 임피던스 (20℃) */
export function cableZ(mm2: number, lengthM: number): { r: number; x: number } {
  return { r: (CU_RHO_SC * lengthM) / mm2, x: CABLE_X_PER_M * lengthM };
}

/** 변압기 임피던스 (Ω, 2차 기준, KT 보정 포함) */
export function transformerZ(kVA: number, lvKV: number, pctZ = 6, pctR = TR_PCT_R): { r: number; x: number } {
  const v = lvKV * 1000;
  const zb = (v * v) / (kVA * 1000);
  const zt = zb * (pctZ / 100);
  const rt = Math.min(zt, zb * (pctR / 100));
  const xt = Math.sqrt(Math.max(0, zt * zt - rt * rt));
  const kt = (0.95 * SC_C_MAX) / (1 + 0.6 * (xt / zb));
  return { r: rt * kt, x: xt * kt };
}

/** 3상 단락전류 (kA) — Ik = c·Un/(√3·|Z|) */
export function ikKA(lvKV: number, z: { r: number; x: number }): number {
  return (SC_C_MAX * lvKV * 1000) / (Math.sqrt(3) * Math.hypot(z.r, z.x)) / 1000;
}

/** 변압기 2차 단자 단락전류 (kA) — 무한 모선, 전선 없음 */
export function trTerminalKA(kVA: number, lvKV: number, pctZ = 6): number {
  return ikKA(lvKV, transformerZ(kVA, lvKV, pctZ));
}

export type ScInfo =
  | { kind: 'ok'; ka: number; tr: DNode; feeders: number }
  | { kind: 'missing'; edge: DEdge; from: DNode }
  | { kind: 'none' };

/** 상자 nodeId 의 예상 단락전류 */
export function shortCircuitAt(d: Diagram, nodeId: string): ScInfo {
  const byId = new Map(d.nodes.map((n) => [n.id, n]));
  /** seg: 지난번 반(또는 시작)부터 전선 정보가 있는 선을 지났는지 */
  type Step = { id: string; r: number; x: number; feeders: number; seg: boolean; via?: DEdge };
  let frontier: Step[] = [{ id: nodeId, r: 0, x: 0, feeders: 0, seg: false }];
  const seen = new Set([nodeId]);
  let missing: ScInfo | undefined;
  for (let depth = 0; depth < 8 && frontier.length; depth++) {
    const next: Step[] = [];
    for (const st of frontier)
      for (const e of d.edges.filter((x) => x.to === st.id)) {
        const up = byId.get(e.from);
        if (!up || seen.has(up.id)) continue;
        seen.add(up.id);
        let { r, x, feeders, seg } = st;
        const via = st.via ?? e;
        if (e.cable && e.lengthM) {
          const z = cableZ(e.cable, e.lengthM);
          r += z.r;
          x += z.x;
          feeders++;
          seg = true;
        }
        if (up.kind === 'panel') {
          // 다른 반에서 오는 길에 피더 전선 정보가 하나도 없으면 단락전류가 크게 달라 계산하지 않는다
          if (!seg) {
            missing ??= { kind: 'missing', edge: via, from: up };
            continue;
          }
          seg = false;
        }
        if (up.kind === 'equipment' && isTransformer(up.eq)) {
          const lv = voltageOf(up.lv);
          if (!up.kVA || !lv || lv.dc) return { kind: 'none' };
          const zt = transformerZ(up.kVA, lv.kV, up.pctZ ?? 6);
          return { kind: 'ok', ka: ikKA(lv.kV, { r: r + zt.r, x: x + zt.x }), tr: up, feeders };
        }
        if (up.kind === 'bus' || up.kind === 'equipment' || up.kind === 'panel') next.push({ id: up.id, r, x, feeders, seg, via: up.kind === 'panel' ? undefined : via });
      }
    frontier = next;
  }
  return missing ?? { kind: 'none' };
}

export const shortCircuitKA = (d: Diagram, nodeId: string): number | undefined => {
  const s = shortCircuitAt(d, nodeId);
  return s.kind === 'ok' ? s.ka : undefined;
};
