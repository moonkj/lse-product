/**
 * 반 안 구성 — 전선 굵기·전압강하·예상 단락전류 (참고 계산, 설계 검토 아님).
 *  · 전선 허용전류: IEC 60364-5-52 공사방법 B(전선관), 구리 XLPE, 주위 30℃, 집합(복수 회로) 보정 없음 — CABLE_TABLE_BASIS
 *    (grouping 인자로 집합 보정계수를 곱할 수 있음, 기본 1.0)
 *  · 권장 굵기: 차단기 정격전류 이하로 허용전류가 충분한 가장 가는 전선 (차단기가 전선을 보호하도록)
 *  · 전압강하 (2026-12-03 배전 설계 검토: 예전 간이식(내선규정 30.8·35.6)은 리액턴스·운전 온도를 빼 약 40% 작게 나옴)
 *    ΔU = k · I · L · (R·cosφ + X·sinφ), 삼상 k = √3 (380V 기준), 단상 k = 2 (220V 기준)
 *    R = 20℃ 도체저항(IEC 60228) × 90℃ 보정(1.275), X ≈ 0.08 Ω/km, cosφ = 0.9
 *    → 400A·100m·240mm² ≈ 2.2%, 100A·50m·35mm² ≈ 1.4% (삼상)
 *  · 단락 열적 강도(단열 가정): S ≥ √(I²t) / k, k = 143 (XLPE 구리), t = 0.1초 기본 — shortCircuitMinMM2
 */
import type { PanelItem } from './model';
import { circuitAmps, isThreePhase, PF } from './load';
import { t } from '../i18n';

export const CABLE_SIZES: { mm2: number; amps: number }[] = [
  { mm2: 1.5, amps: 18 },
  { mm2: 2.5, amps: 24 },
  { mm2: 4, amps: 32 },
  { mm2: 6, amps: 41 },
  { mm2: 10, amps: 57 },
  { mm2: 16, amps: 76 },
  { mm2: 25, amps: 101 },
  { mm2: 35, amps: 125 },
  { mm2: 50, amps: 151 },
  { mm2: 70, amps: 192 },
  { mm2: 95, amps: 232 },
  { mm2: 120, amps: 269 },
  { mm2: 150, amps: 300 },
  { mm2: 185, amps: 341 },
  { mm2: 240, amps: 400 },
  { mm2: 300, amps: 458 },
];
/** 허용전류 표 근거 (표를 보여 주는 곳에 붙이는 글) */
export const cableTableBasis = () => t('허용전류: IEC 60364-5-52 공사방법 B, 주위 30℃, 집합 보정 없음 (구리 XLPE)');

/** 구리 도체 20℃ 저항 (Ω/km, IEC 60228 class 2) */
export const CU_R20_PER_KM: Record<number, number> = {
  1.5: 12.1,
  2.5: 7.41,
  4: 4.61,
  6: 3.08,
  10: 1.83,
  16: 1.15,
  25: 0.727,
  35: 0.524,
  50: 0.387,
  70: 0.268,
  95: 0.193,
  120: 0.153,
  150: 0.124,
  185: 0.0991,
  240: 0.0754,
  300: 0.0601,
};
/** 운전 온도 90℃ (XLPE) 저항 보정: 1 + 0.00393 × 70 */
export const R_TEMP_90 = 1.275;
/** 전선 리액턴스 (Ω/km) */
export const CABLE_X_PER_KM = 0.08;

/** 운전 온도 저항 (Ω/km) — 표에 없는 굵기는 ρ20 = 0.0178 로 근사 */
export function cableRPerKm(mm2: number): number {
  return (CU_R20_PER_KM[mm2] ?? 17.8 / mm2) * R_TEMP_90;
}

/**
 * 전압강하 (%) — ΔU = k·I·L·(R·cosφ + X·sinφ) / Un
 * @param three 삼상(√3, 380V) / 단상(2, 220V)
 */
export function dropPct(amps: number, lengthM: number, mm2: number, three: boolean, cosPhi = PF): number {
  const sin = Math.sqrt(1 - cosPhi * cosPhi);
  const zPerKm = cableRPerKm(mm2) * cosPhi + CABLE_X_PER_KM * sin;
  const du = (three ? Math.sqrt(3) : 2) * amps * (lengthM / 1000) * zPerKm;
  return (du / (three ? 380 : 220)) * 100;
}

/** 단락 열적 강도: 전선이 견디는 최소 굵기 (mm²) — S = √(I²t)/k (단열, k = 143 XLPE 구리) */
export const ADIABATIC_K_XLPE_CU = 143;
export function shortCircuitMinMM2(iscKA: number, tSec = 0.1, k = ADIABATIC_K_XLPE_CU): number {
  return (iscKA * 1000 * Math.sqrt(tSec)) / k;
}
export const VDROP_INFO = 3;
export const VDROP_WARN = 5;

/** 허용전류 (A) — grouping = 집합 보정계수 (기본 1.0, IEC 60364-5-52 표 B.52.17) */
export const cableAmps = (mm2: number, grouping = 1) => {
  const a = CABLE_SIZES.find((c) => c.mm2 === mm2)?.amps;
  return a === undefined ? undefined : Math.floor(a * grouping);
};

/** 차단기 정격전류를 감당하는 가장 가는 전선 (300mm² 넘으면 병렬 필요 → undefined) */
export function recommendCable(breakerA: number | undefined, grouping = 1): number | undefined {
  if (!breakerA) return undefined;
  return CABLE_SIZES.find((c) => c.amps * grouping >= breakerA)?.mm2;
}

/** 회로 전류: 부하를 적었으면 부하 전류, 아니면 차단기 정격 */
export function designAmps(it: PanelItem): number {
  return circuitAmps(it) || it.amps || 0;
}

/** 전압강하 (%) — 길이·전선이 없으면 undefined */
export function voltageDrop(it: PanelItem, mm2?: number): number | undefined {
  const a = mm2 ?? it.cable ?? recommendCable(it.amps);
  if (!it.lengthM || !a) return undefined;
  const i = designAmps(it);
  if (!i) return undefined;
  return dropPct(i, it.lengthM, a, isThreePhase(it));
}

/** 전압강하가 limit % 이하가 되는 가장 가는 전선 */
export function cableForDrop(it: PanelItem, limit = VDROP_WARN, extra = 0): number | undefined {
  const min = recommendCable(it.amps);
  // 차단기가 300SQ 허용전류보다 크면 병렬 전선이 필요 — 한 가닥 굵기로 권하지 않는다
  if (it.amps && min === undefined) return undefined;
  return CABLE_SIZES.find((c) => c.mm2 >= (min ?? 0) && (voltageDrop(it, c.mm2) ?? 0) + extra <= limit)?.mm2;
}
