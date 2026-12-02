/** 계통 구성 시뮬레이션 — 제품 목록(BOM) 표·CSV */
import { eqLabel } from '../labels';
import { getData, type SpecsMap } from '../../data/load';
import { COVERAGE_LABELS } from '../schema';
import { csvCell } from '../pages/catalog';
import { addableSlotLabel, slotsOf, type Template } from './templates';
import { t as tr } from '../i18n';
import { DISCLAIMER, candidateProducts, type Build } from './validate';

export interface BomRow {
  key: string;
  section: string;
  slot: string;
  equipment: string;
  coverage: string;
  product: string;
  rating: string;
  qty: number;
}

const RATING_KEYS = ['ratedVoltage', 'ratedCurrent', 'capacity', 'breakingCapacity'];

function ratingText(productId: string | undefined, specs?: SpecsMap): string {
  if (!productId) return '';
  const s = specs?.get(productId);
  if (!s) return '';
  const items = [...s.items, ...(s.variants?.[0]?.items ?? [])].filter((i) => RATING_KEYS.includes(i.key));
  const seen = new Set<string>();
  return items
    .filter((i) => (seen.has(i.key) ? false : (seen.add(i.key), true)))
    .slice(0, 2)
    .map((i) => `${i.label} ${i.value.replace(/\s*\([^)]*\)/g, '')}${i.unit ? ` ${i.unit}` : ''}`)
    .join(' · ');
}

export function buildBom(b: Build, t: Template, specs?: SpecsMap): BomRow[] {
  const d = getData();
  const rows: BomRow[] = [];
  const add = (key: string, section: string, slot: string, eqId: string, productId?: string, qty = 1) => {
    const eq = d.equipmentTypeById.get(eqId);
    if (!eq) return;
    const product = productId ? d.productById.get(productId) : undefined;
    rows.push({
      key,
      section,
      slot,
      equipment: eqLabel(eq, 'suffix'),
      coverage: tr(COVERAGE_LABELS[eq.coverage]),
      product: product?.name ?? (eq.coverage === 'owned' || eq.coverage === 'partial' ? (candidateProducts(eqId).length ? tr('(제품 미선택)') : tr('(개별 제품 없음 · 일괄 공급)')) : tr('자사 제품 없음')),
      rating: ratingText(productId, specs),
      qty,
    });
  };
  for (const { row, slot } of slotsOf(t)) {
    const p = b.slots[slot.id];
    if (p?.eq) add(slot.id, `${row.label} ${row.voltage}`, slot.label, p.eq, p.product, p.qty ?? 1);
  }
  for (const x of b.extras) {
    const row = t.rows.find((r) => r.id === x.row);
    if (row) add(x.id, `${row.label} ${row.voltage}`, (row.addable ? addableSlotLabel(row.addable.label) : tr('추가')), x.eq, x.product, x.qty ?? 1);
  }
  return rows;
}

export function bomCsv(rows: BomRow[], t: Template, b: Build, today: string): string {
  const head = [
    [tr('계통 구성 시뮬레이션 — {name}', { name: t.label })],
    [tr('기준일 {today} · 변압기 {kVA}kVA · %Z {pctZ}%', { today, kVA: b.params.kVA, pctZ: b.params.pctZ })],
    [tr(DISCLAIMER)],
    [],
    [tr('구간'), tr('칸'), tr('기기'), tr('보유 상태'), tr('선택 제품'), tr('대표 정격'), tr('수량')],
  ];
  const body = rows.map((r) => [r.section, r.slot, r.equipment, r.coverage, r.product, r.rating, String(r.qty)]);
  return '﻿' + [...head, ...body].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
