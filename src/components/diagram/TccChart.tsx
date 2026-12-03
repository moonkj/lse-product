import { currentLang, t, tTable } from '../../lib/i18n';
/**
 * 보호협조 곡선(TCC) — 트립된(또는 차단 실패한) 기기와 후비 기기의 대표 시간-전류 곡선을 한 그림에 (2026-11-27)
 * 가로 = 전류(A, 로그), 세로 = 동작 시간(0.005~1000초, 로그). 기기 종류별 대표 곡선이며 실제 설정·제품 곡선이 아님.
 *
 * 2026-12-03 배전 설계 검토: 예전엔 곡선마다 '자기 정격의 배수'로 그려 서로 다른 기기 곡선을 한 축에 겹쳐 비교할 수 없었다.
 *  → 기기마다 대표 정격 In(기기 종류별 기본값, 가정)을 두고, 같은 전류 축(A)에 그린다.
 *    전압이 다른 기기(예: 22.9kV VCB 와 380V ACB)는 사고 지점 전압 기준으로 환산 (I × kV / 기준 kV) — 실제 TCC 작성 방식.
 *  · 사고 전류 = 1차(또는 차단 실패) 기기 정격의 배수 (단락 20 · 지락 8 · 과부하 3배, 대표값)
 *  · 후비 보호 모드: 사고 전류가 후비 기기의 동작 시작 전류(픽업)에 못 미치면 '후비 보호가 닿지 않음 — 사고 지속'
 */
export type TccKind = 'mcb' | 'mccb' | 'acb' | 'ocr' | 'fuse' | 'thermal' | 'drive';

/** 기기 id → 곡선 종류 */
export function tccKindOf(eqId: string): TccKind | null {
  if (['mcb-rcbo', 'elcb'].includes(eqId)) return 'mcb';
  if (['mccb', 'branch-mccb', 'mms', 'dc-devices'].includes(eqId)) return 'mccb';
  if (eqId === 'acb') return 'acb';
  if (['vcb', 'ehv-gis', 'gis-154', 'recloser', 'vc-vi', 'auto-switch'].includes(eqId)) return 'ocr';
  if (eqId === 'pf') return 'fuse';
  if (eqId === 'ms') return 'thermal';
  if (['lv-drive', 'mv-drive', 'soft-starter'].includes(eqId)) return 'drive';
  return null;
}

/** 대표 정격 (가정) — In(A) 과 그 기기의 전압(kV) */
export interface TccRating {
  a: number;
  kV: number;
}
const RATING_BY_EQ: Record<string, TccRating> = {
  'mcb-rcbo': { a: 20, kV: 0.38 },
  elcb: { a: 30, kV: 0.38 },
  'branch-mccb': { a: 50, kV: 0.38 },
  mccb: { a: 225, kV: 0.38 },
  mms: { a: 25, kV: 0.38 },
  ms: { a: 18, kV: 0.38 },
  'dc-devices': { a: 100, kV: 0.8 },
  acb: { a: 1600, kV: 0.38 },
  'lv-drive': { a: 50, kV: 0.38 },
  'soft-starter': { a: 50, kV: 0.38 },
  'mv-drive': { a: 100, kV: 6.6 },
  'vc-vi': { a: 100, kV: 6.6 },
  pf: { a: 50, kV: 22.9 },
  vcb: { a: 60, kV: 22.9 },
  recloser: { a: 200, kV: 22.9 },
  'auto-switch': { a: 200, kV: 22.9 },
  'gis-154': { a: 600, kV: 154 },
  'ehv-gis': { a: 2000, kV: 345 },
};
/** 같은 기기라도 자리가 다른 노드 (변전소 피더 차단기는 수용가 VCB 보다 큰 정격) */
const RATING_BY_NODE: Record<string, TccRating> = {
  'n-feeder-cb': { a: 400, kV: 22.9 },
  'n-feeder-cb2': { a: 400, kV: 22.9 },
};
export function tccRating(eqId: string, nodeId?: string): TccRating {
  return (nodeId ? RATING_BY_NODE[nodeId] : undefined) ?? RATING_BY_EQ[eqId] ?? { a: 100, kV: 0.38 };
}

/** 대표 동작 시간(초) at I(정격 배수) — 동작하지 않는 전류면 null */
export function tccTime(kind: TccKind, I: number): number | null {
  if (I <= 1.05) return null;
  switch (kind) {
    case 'mcb':
      return I >= 7 ? 0.01 : 120 / (I * I - 1);
    case 'mccb':
      return I >= 10 ? 0.015 : 300 / (I * I - 1);
    case 'acb':
      if (I >= 15) return 0.05;
      if (I >= 6) return 0.3;
      return 600 / (I * I - 1);
    case 'ocr':
      // IEC 표준 반한시 (TMS 0.2) + 순시 20×
      return I >= 20 ? 0.08 : (0.14 * 0.2) / (Math.pow(I, 0.02) - 1);
    case 'fuse':
      return Math.max(0.004, 60 / Math.pow(I, 2.6));
    case 'thermal':
      return 900 / (I * I - 1);
    case 'drive':
      if (I >= 2.5) return 0.005;
      return I >= 1.5 ? 5 : 60;
  }
}

const KIND_LABEL: Record<TccKind, string> = tTable({ mcb: '소형·누전 차단기', mccb: '배선용 차단기', acb: '기중차단기(장한시·단한시·순시)', ocr: '과전류 계전기 + 차단기', fuse: '한류 퓨즈', thermal: '열동 계전기', drive: '전자식 보호' });

export interface TccCurve {
  id: string;
  label: string;
  kind: TccKind;
  role: 'primary' | 'backup' | 'failed';
  rating: TccRating;
}

export interface TccScaled extends TccCurve {
  /** 기준 전압으로 환산한 정격 (A) */
  inRef: number;
  /** 사고 전류에서 동작 시간 (초) — 닿지 않으면 null */
  tripAt: number | null;
}

/**
 * 같은 전류 축으로 맞추기 — 기준 = 1차(차단 실패 포함) 기기 = 사고 지점 쪽.
 * 사고 전류 = 기준 기기 정격 × faultMultiple (기준 전압 A).
 */
export function tccScale(curves: readonly TccCurve[], faultMultiple: number): { vref: number; faultA: number; items: TccScaled[] } {
  const ref = curves.find((c) => c.role !== 'backup') ?? curves[0];
  const vref = ref.rating.kV;
  const faultA = ref.rating.a * faultMultiple;
  const items = curves.map((c) => {
    const inRef = (c.rating.a * c.rating.kV) / vref;
    return { ...c, inRef, tripAt: tccTime(c.kind, faultA / inRef) };
  });
  return { vref, faultA, items };
}

const W = 360;
const H = 220;
const PAD = { l: 40, r: 10, t: 10, b: 28 };
const Y0 = Math.log10(0.005);
const Y1 = Math.log10(1000);
const sy = (t: number) => PAD.t + (1 - (Math.log10(t) - Y0) / (Y1 - Y0)) * (H - PAD.t - PAD.b);

/** 곡선 경로 — 가로 축 범위 [x0, x1] (log10 A) */
export function tccPath(kind: TccKind, inA = 1, x0 = 0, x1 = 2): string {
  const sx = (A: number) => PAD.l + ((Math.log10(A) - x0) / (x1 - x0)) * (W - PAD.l - PAD.r);
  const pts: string[] = [];
  for (let k = 0; k <= 160; k++) {
    const A = Math.pow(10, x0 + ((x1 - x0) * k) / 160);
    const t = tccTime(kind, A / inA);
    if (t === null) continue;
    const tt = Math.min(1000, Math.max(0.005, t));
    pts.push(`${pts.length ? 'L' : 'M'}${sx(A).toFixed(1)} ${sy(tt).toFixed(1)}`);
  }
  return pts.join('');
}

const COLOR: Record<TccCurve['role'], string> = { primary: '#c2410c', backup: '#1d4ed8', failed: '#7a271a' };

/** 380 → '380V' / 22.9 → '22.9kV' (영어는 숫자와 단위 사이 띄움) */
function voltText(kV: number): string {
  const sp = currentLang() === 'en' ? ' ' : '';
  return kV < 1 ? `${Math.round(kV * 1000)}${sp}V` : `${kV}${sp}kV`;
}
/** 전류 표시: 250 → '250 A', 4500 → '4.5 kA' */
function ampText(a: number): string {
  if (a >= 1000) return `${+(a / 1000).toFixed(a >= 10000 ? 0 : 1)} kA`;
  return `${+a.toFixed(a >= 10 ? 0 : 1)} A`;
}

export default function TccChart({ curves, faultMultiple }: { curves: TccCurve[]; faultMultiple: number }) {
  if (!curves.length) return null;
  const { vref, faultA, items } = tccScale(curves, faultMultiple);
  // 가로 축: 가장 작은 정격 아래 ~ 사고 전류·가장 큰 정격 × 30 위 (최대 6 decade)
  const minIn = Math.min(...items.map((c) => c.inRef));
  const maxIn = Math.max(...items.map((c) => c.inRef));
  const x0 = Math.floor(Math.log10(minIn * 0.8));
  const x1 = Math.min(x0 + 6, Math.max(x0 + 2, Math.ceil(Math.log10(Math.max(faultA * 2, maxIn * 30)))));
  const sx = (A: number) => PAD.l + ((Math.log10(A) - x0) / (x1 - x0)) * (W - PAD.l - PAD.r);
  const xt: number[] = [];
  for (let e = x0; e <= x1; e++) for (const m of x1 - x0 > 3 ? [1] : [1, 2, 5]) if (e + Math.log10(m) <= x1) xt.push(m * Math.pow(10, e));
  const yt = [0.01, 0.1, 1, 10, 100, 1000];
  const v = voltText(vref);
  const noReach = items.filter((c) => c.role === 'backup' && c.tripAt === null);
  return (
    <figure className="dsim-tcc" data-testid="sim-tcc">
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={t('보호협조 대표 곡선: 가로 전류(A, {v} 기준 환산), 세로 동작 시간', { v })}>
        <rect x={PAD.l} y={PAD.t} width={W - PAD.l - PAD.r} height={H - PAD.t - PAD.b} fill="none" stroke="#d0d5dd" />
        {xt.map((x) => (
          <g key={`x${x}`}>
            <line x1={sx(x)} x2={sx(x)} y1={PAD.t} y2={H - PAD.b} stroke="#eaecf0" />
            <text x={sx(x)} y={H - PAD.b + 12} fontSize="9" textAnchor="middle" fill="#667085">
              {ampText(x)}
            </text>
          </g>
        ))}
        {yt.map((y) => (
          <g key={`y${y}`}>
            <line x1={PAD.l} x2={W - PAD.r} y1={sy(y)} y2={sy(y)} stroke="#eaecf0" />
            <text x={PAD.l - 4} y={sy(y) + 3} fontSize="9" textAnchor="end" fill="#667085">
              {y >= 1 ? `${y}s` : `${y * 1000}ms`}
            </text>
          </g>
        ))}
        <line x1={sx(faultA)} x2={sx(faultA)} y1={PAD.t} y2={H - PAD.b} stroke="#d92d20" strokeDasharray="4 3" />
        <text x={sx(faultA) + 3} y={PAD.t + 10} fontSize="9" fill="#d92d20">
          {t('사고 전류 약 {a}', { a: ampText(faultA) })}
        </text>
        {items.map((c) => (
          <path key={c.id} d={tccPath(c.kind, c.inRef, x0, x1)} fill="none" stroke={COLOR[c.role]} strokeWidth={2} strokeDasharray={c.role === 'failed' ? '5 3' : undefined} />
        ))}
        <text x={(W + PAD.l) / 2} y={H - 2} fontSize="9" textAnchor="middle" fill="#667085">
          {t('전류 (A, {v} 기준 환산 · 로그)', { v })}
        </text>
      </svg>
      <figcaption>
        {items.map((c) => (
          <span key={c.id} className="dsim-tcc__leg">
            <i style={{ background: COLOR[c.role] }} />
            {c.role === 'primary' ? t('1차') : c.role === 'failed' ? t('1차(차단 실패)') : t('후비')} {c.label} — {KIND_LABEL[c.kind]} · {t('대표 정격 {a}', { a: `${ampText(c.rating.a)} @ ${voltText(c.rating.kV)}` })}
          </span>
        ))}
        {noReach.length > 0 && (
          <span className="dsim-tcc__warn" role="note" data-testid="sim-tcc-noreach" style={{ display: 'block', color: '#b42318', fontSize: 12, fontWeight: 600 }}>
            {t('후비 보호가 닿지 않음 — 사고 전류 약 {a}가 {names}의 동작 전류보다 작아 사고가 계속됩니다.', { a: ampText(faultA), names: noReach.map((c) => c.label).join(', ') })}
          </span>
        )}
        <span className="dsim-tcc__note">
          {t('기기 종류별 대표 곡선·대표 정격(가정) · 사고 전류는 1차 기기 정격의 {m}배로 가정 · 실제 정격·설정 곡선은 제품 카탈로그로 확인', { m: faultMultiple })}
        </span>
      </figcaption>
    </figure>
  );
}
