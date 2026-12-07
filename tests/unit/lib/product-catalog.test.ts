import { isUsMarketProduct } from '../../../src/lib/diagram/market';
/** 제품 조회 (/products) 필터·검색·CSV — src/lib/pages/productCatalog.ts */
import { describe, expect, it } from 'vitest';
import { getData } from '../../../src/data/load';
import type { ProductSpecs } from '../../../src/lib/schema';
import specsJson from '../../../src/data/specs.json';
import {
  EMPTY_FILTERS,
  buildProductCsv,
  buildProductRows,
  facetCounts,
  filterProducts,
  parseProductFilters,
  productFiltersToParams,
  ratingMatch,
  representativeRatings,
  voltageOfLayer,
} from '../../../src/lib/pages/productCatalog';

const data = getData();
const rows = buildProductRows(data);
const f = (patch = {}) => ({ ...EMPTY_FILTERS, ...patch });

describe('제품 조회', () => {
  it('모든 제품이 한 줄씩, 단종은 기본 숨김', () => {
    expect(rows.length).toBe(data.products.length);
    const disc = data.products.filter((p) => p.discontinued).length;
    expect(filterProducts(rows, f()).length).toBe(data.products.length - disc);
    expect(filterProducts(rows, f({ showDiscontinued: true })).length).toBe(data.products.length);
  });

  it('UL67 패널보드는 분전반 기기·수용가 단계·저압·미국 법인·UL', () => {
    const r = rows.find((x) => x.product.id === 'US-1671')!;
    expect(r.equipment.map((e) => e.id)).toContain('panelboard');
    expect(r.stages).toContain('L7');
    expect(r.voltages).toContain('lv');
    expect(r.source).toBe('us');
    expect(r.ul).toBe(true);
  });

  it('북미 UL 제품 = 미국 시장 제품 기준 (미국(UL) 계통도와 같은 목록)', () => {
    const ul = rows.filter((r) => r.ul).map((r) => r.product.id);
    expect(ul).toContain('US-1671');
    expect(ul).toContain('P01183'); // H100 — UL 인증 확인된 국내 제품
    expect(ul).toContain('P01021'); // Susol MCCB — 1000V·UL489 트립유닛 (IEC/UL 겸용)
    expect(ul).not.toContain('P01255'); // GIMAC1000 — UL 근거 없음 (IEC60255·IEC61000-4)
    expect(rows.filter((r) => r.ul).every((r) => isUsMarketProduct(r.product))).toBe(true);
  });

  it('검색: 띄어 쓴 낱말은 모두 포함, 대소문자·기호 무시, 기기 별칭(브랜드)은 다른 제품에 번지지 않음', () => {
    const susol = filterProducts(rows, f({ q: 'susol' }));
    expect(susol.length).toBeGreaterThan(0);
    expect(susol.every((r) => /susol/i.test(r.product.name))).toBe(true);
    const both = filterProducts(rows, f({ q: 'susol mccb' }));
    expect(both.every((r) => /susol/i.test(r.product.name))).toBe(true);
    expect(both.some((r) => r.product.name === 'Susol MCCB')).toBe(true);
  });

  it('필터 조합: 같은 묶음 안은 또는, 묶음 사이는 그리고', () => {
    const lv = filterProducts(rows, f({ voltage: ['lv'] }));
    const lvPower = filterProducts(rows, f({ voltage: ['lv'], business: ['power'] }));
    expect(lvPower.length).toBeLessThanOrEqual(lv.length);
    expect(lvPower.every((r) => r.product.business === 'power' && r.voltages.includes('lv'))).toBe(true);
    const either = filterProducts(rows, f({ source: ['en', 'us'] }));
    expect(either.length).toBe(filterProducts(rows, f({ source: ['en'] })).length + filterProducts(rows, f({ source: ['us'] })).length);
  });

  it('묶음 개수는 그 묶음 선택을 빼고 계산', () => {
    const counts = facetCounts(rows, f({ business: ['power'] }), 'business');
    expect(counts.get('automation')).toBeGreaterThan(0);
  });

  it('주소 ↔ 필터 왕복, 모르는 값은 버림', () => {
    const fl = f({ q: 'ACB', business: ['power'], stage: ['L7'], voltage: ['lv'], ul: true, sort: 'name' as const });
    expect(parseProductFilters(productFiltersToParams(fl))).toEqual(fl);
    // 화면에서 없앤 출처·정격 사양·단종 필터는 옛 주소에 있어도 무시 (2026-11-20)
    expect(parseProductFilters(new URLSearchParams('src=ko&specs=1&disc=1'))).toMatchObject({ source: [], specsOnly: false, showDiscontinued: false });
    expect(parseProductFilters(new URLSearchParams('biz=x,power&volt=zz&sort=bad')).business).toEqual(['power']);
    expect(parseProductFilters(new URLSearchParams('sort=bad')).sort).toBe('system');
  });

  it('변압(L5)은 특고압·저압 둘 다', () => {
    expect(voltageOfLayer('L5')).toEqual(['mv', 'lv']);
    expect(voltageOfLayer('MON')).toEqual(['system']);
  });

  it('CSV: BOM·CRLF·수식 주입 방지', () => {
    const csv = buildProductCsv(rows.slice(0, 2));
    expect(csv.startsWith('﻿제품 ID,')).toBe(true);
    expect(csv.slice(0, csv.indexOf(String.fromCharCode(13, 10)))).not.toContain('출처'); // 국문·영문 사이트 출처 표시 전부 삭제 (2026-11-20 사용자)
    expect(csv).toContain('\r\n');
    const evil = { ...rows[0], product: { ...rows[0].product, name: '=HYPERLINK("x")' } };
    expect(buildProductCsv([evil])).toContain(`"'=HYPERLINK(""x"")"`);
  });
});

describe('제품 조회 정격 검색·CSV (2026-12-03)', () => {
  const specs = new Map(Object.entries((specsJson as { products: Record<string, ProductSpecs> }).products));
  const srows = buildProductRows(data, specs);
  it.each(['ACB 4000A', 'VFD 37kW', '인버터 37kW', '몰드변압기 1000kVA', 'VCB 25.8kV', 'busway 4000A', '50kA 차단기'])('"%s" → 충족 제품이 있고 맨 앞', (q) => {
    const rm = ratingMatch(srows, q)!;
    expect(rm, q).not.toBeNull();
    expect(rm.checked).toBe(true);
    const res = filterProducts(srows, f({ q }));
    expect(res.length, q).toBeGreaterThan(0);
    expect(rm.okIds.has(res[0].product.id), q).toBe(true);
    // 미충족이 확인된 제품은 결과에 없음
    expect(res.some((r) => rm.failIds.has(r.product.id)), q).toBe(false);
  });
  it('정격 판정 예: VCB 25.8kV → 24kV 이하 VCB 는 빠짐, 몰드변압기 1000kVA → P01110', () => {
    const vcb = filterProducts(srows, f({ q: 'VCB 25.8kV' })).map((r) => r.product.id);
    expect(vcb).toEqual(expect.arrayContaining(['P01062', 'P02216']));
    expect(ratingMatch(srows, '몰드변압기 1000kVA')!.okIds).toEqual(new Set(['P01110']));
  });
  it('정격 토큰이 없거나 낱말이 없으면 정격 검색 아님 (기존 검색 그대로)', () => {
    expect(ratingMatch(srows, 'Susol')).toBeNull();
    expect(ratingMatch(srows, '250AF')).toBeNull();
    expect(filterProducts(srows, f({ q: '250AF' })).map((r) => r.product.id)).toContain('P01023');
  });
  it('사양을 못 불렀으면 낱말로만 좁히고 checked=false', () => {
    const rm = ratingMatch(rows, 'ACB 4000A')!;
    expect(rm.checked).toBe(false);
    expect(filterProducts(rows, f({ q: 'ACB 4000A' })).length).toBeGreaterThan(0);
  });
  it('CSV 대표 정격 열: 전압·전류·차단전류·프레임 (예전 "있음" 대신)', () => {
    const csv = buildProductCsv(srows.filter((r) => r.product.id === 'P00206'));
    const header = csv.split('\r\n')[0];
    expect(header).toContain('대표 정격');
    expect(csv).toMatch(/정격전류 200~6300 A/);
    expect(csv).toMatch(/정격차단전류 65~150 kA/);
    expect(csv).toMatch(/프레임 630~6300 AF/);
    expect(csv).not.toMatch(/,있음,/);
    expect(representativeRatings(undefined)).toBe('');
  });
  it('CSV 분류: 한국어 화면이면 국문 사이트의 영어 분류명을 한국어로 (Power Transmission → 송변전)', () => {
    const csv = buildProductCsv(srows.filter((r) => r.product.id === 'AAA009004'));
    expect(csv).toContain('송변전');
    expect(csv).not.toContain('Power Transmission');
  });
});
