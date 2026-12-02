/**
 * 경쟁사 대비 미대응 (2026-12-02 사용자: "보유율 히트맵에서 경쟁사 대비 대응 안 되는 부분도 표기")
 * 경쟁사는 공급하지만 자사는 대응하지 못하거나 일부만 대응하는 기기 → 경쟁사·대표 시리즈.
 * 원본: src/data/competitor-lineup.json (각 사 공개 제품 정보 기준, 사업부 확인 필요)
 */
import { getData, type AppData } from '../../data/load';
import lineup from '../../data/competitor-lineup.json';
import { COMPETITORS } from './match';

export interface Rival {
  id: string;
  name: string;
  series: string;
}

export const RIVAL_BASIS: string = lineup.basis;
const RAW = lineup.equipment as Record<string, { competitor: string; series: string }[]>;
const NAME = new Map(COMPETITORS.map((c) => [c.id, c.name]));

/** 그 기기를 공급하는 경쟁사 (자사 보유 기기면 빈 목록) */
export function rivalsOf(eq: string, data: AppData = getData()): Rival[] {
  const e = data.equipmentTypeById.get(eq);
  if (!e || e.coverage === 'owned' || e.coverage === 'na') return [];
  return (RAW[eq] ?? []).map((r) => ({ id: r.competitor, name: NAME.get(r.competitor) ?? r.competitor, series: r.series }));
}

/** 원본 데이터 전체 (무결성 검사용) */
export const RIVAL_LINEUP = RAW;
