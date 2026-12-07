/**
 * 미국(UL) 계통도의 "미국 시장 제품" 기준 (2026-12-07 사용자 결정)
 * - 미국 계통도에서는 미국 시장 제품만 보인다: US-* 제품(LS ELECTRIC America 페이지) + product-markets.json 의 us 목록
 * - 보유 판정도 미국 시장 제품으로: 국내 보유·일부 보유인데 미국 시장 제품이 0개면 '미보유(missing)'
 * 다른 계통(국내 표준·데이터센터)은 그대로.
 */
import type { AppData } from '../../data/load';
import { resolveProducts } from '../../data/load';
import type { EquipmentType, Product } from '../schema';
import { t } from '../i18n';
import markets from '../../data/product-markets.json';
import type { GridId } from './grid';

const US_IDS = new Set<string>((markets as { us: string[] }).us);

export const isUsMarketProduct = (p: Pick<Product, 'id'>) => p.id.startsWith('US-') || US_IDS.has(p.id);

/** 미국 계통에서 보유를 다시 따지는 판정 (국내 보유·일부 보유만) */
const RECHECK = new Set<EquipmentType['coverage']>(['owned', 'partial']);

/**
 * 미국 계통에서만 다르게 보는 기기 (2026-12-07 사용자 결정)
 * - fullAtUs: 국내 '일부'의 이유가 765kV 미대응뿐 — 미국 계통 최고 전압은 345/230kV 라 미국 시장 제품이 있으면 보유
 * - extraUs: 국내 제품만 연결된 기기에 미국에서 같은 역할을 하는 UL 제품을 더함
 *   (UL67 분전반의 분기 차단기 = UL489 — Susol UL MCCB, BK63HU, UL MCB, L-Series MCB U형. BK63H 는 UL1077 보조보호기라 뺌)
 */
const US_FULL_AT_345KV = new Set(['step-up-tr', 'ehv-gis']);
const US_EXTRA_PRODUCTS: Record<string, string[]> = {
  'branch-mccb': ['P01022', 'P02209', 'EN-P00025', 'P03087'],
};

export interface UsAdjusted {
  eq: EquipmentType;
  /** 국내 기준 제품 수 / 미국 시장 제품 수 */
  total: number;
  us: number;
  /** 미국 시장 제품이 없어 보유 → 미보유로 바뀜 */
  downgraded: boolean;
}

const usCache = new WeakMap<AppData, Map<string, UsAdjusted>>();

/** 기기별 미국 기준 사본 — productIds 를 미국 시장 제품으로 고정(카테고리 접두사 수집 끔), 보유 판정 조정 */
export function usEquipment(data: AppData): Map<string, UsAdjusted> {
  const hit = usCache.get(data);
  if (hit) return hit;
  const out = new Map<string, UsAdjusted>();
  for (const eq of data.equipmentTypes) {
    const all = resolveProducts(eq, data);
    const us = all.filter(isUsMarketProduct);
    for (const id of US_EXTRA_PRODUCTS[eq.id] ?? []) {
      const p = data.productById.get(id);
      if (p && isUsMarketProduct(p) && !us.includes(p)) us.push(p);
    }
    const downgraded = RECHECK.has(eq.coverage) && us.length === 0 && all.length > 0;
    const upgraded = eq.coverage === 'partial' && US_FULL_AT_345KV.has(eq.id) && us.length > 0;
    const copy: EquipmentType = {
      ...eq,
      productIds: us.map((p) => p.id),
      lseCategoryCodes: [],
      excludeProductIds: undefined,
      ...(upgraded
        ? {
            coverage: 'owned' as const,
            gapNote: t('미국 계통 최고 전압(345/230kV) 대응 — 765kV 미대응은 미국 계통에 해당 없음'),
            gapAssessment: undefined,
          }
        : {}),
      ...(downgraded
        ? {
            coverage: 'missing' as const,
            gapNote: t('미국 UL 시장 제품 미대응 — 국내 제품은 있으나 UL 인증·미국 판매가 확인되지 않음'),
            gapAssessment: undefined,
          }
        : {}),
    };
    out.set(eq.id, { eq: copy, total: all.length, us: us.length, downgraded });
  }
  usCache.set(data, out);
  return out;
}

/** 계통 종류에 맞춘 데이터 — 미국이면 기기 정보가 미국 기준 사본 */
const gridDataCache = new WeakMap<AppData, AppData>();
export function dataForGrid(data: AppData, grid: GridId): AppData {
  if (grid !== 'us') return data;
  const hit = gridDataCache.get(data);
  if (hit) return hit;
  const adj = usEquipment(data);
  const equipmentTypes = data.equipmentTypes.map((e) => adj.get(e.id)?.eq ?? e);
  const out = { ...data, equipmentTypes, equipmentTypeById: new Map(equipmentTypes.map((e) => [e.id, e])) };
  gridDataCache.set(data, out);
  return out;
}
