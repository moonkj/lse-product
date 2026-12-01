/** 경쟁 대응 — 사양으로 자사 대응 제품 찾기 (2026-12-01) */
import { describe, expect, it } from 'vitest';
import { getData, loadSpecs } from '../../../src/data/load';
import { parseSpecs, searchBySpec } from '../../../src/lib/counter/spec';

describe('parseSpecs', () => {
  it('A·AF·kA·kV·P·kW·kVA·mA 를 구분해 읽음', () => {
    const r = Object.fromEntries(parseSpecs('MCCB 3P 250A 50kA 690V').map((x) => [x.field, x.value]));
    expect(r).toEqual({ breaking: 50, current: 250, voltage: 690, poles: 3 });
    expect(Object.fromEntries(parseSpecs('VCB 24kV 630A 25kA').map((x) => [x.field, x.value]))).toEqual({ breaking: 25, current: 630, voltage: 24000 });
    expect(parseSpecs('ACB 4000AF').map((x) => x.field)).toEqual(['frame']);
    expect(parseSpecs('인버터 37kW').map((x) => [x.field, x.value])).toEqual([['power', 37]]);
    expect(parseSpecs('ELCB 30mA').map((x) => [x.field, x.value])).toEqual([['sensitivity', 30]]);
    expect(parseSpecs('몰드변압기 2MVA').map((x) => [x.field, x.value])).toEqual([['capacity', 2000]]);
  });
});

describe('searchBySpec (실제 사양 데이터)', async () => {
  const specs = await loadSpecs();
  const data = getData();
  it('ACB 4000A 85kA → 대응 가능 제품 있음', () => {
    const s = searchBySpec('ACB 4000A 85kA', specs, data);
    expect(s.equipment.map((e) => e.id)).toContain('acb');
    expect(s.results.some((r) => r.verdict === 'ok')).toBe(true);
  });
  it('ACB 20000A → 자사 대응 불가 (모두 미충족)', () => {
    const s = searchBySpec('ACB 20000A', specs, data);
    expect(s.results.length).toBeGreaterThan(0);
    expect(s.results.every((r) => r.verdict === 'fail')).toBe(true);
  });
  it('ACB 8000A → 가장 가까운 것은 정격전류가 가장 큰 옵션 (미충족끼리 가까운 순)', () => {
    const s = searchBySpec('ACB 8000A', specs, data);
    const maxOf = (r: (typeof s.results)[number]) => Number(r.options[0].checks[0].have!.replace(/[^\d.]/g, ''));
    const first = maxOf(s.results[0]);
    for (const r of s.results) expect(maxOf(r)).toBeLessThanOrEqual(first);
    expect(first).toBeGreaterThanOrEqual(5000);
  });
});
