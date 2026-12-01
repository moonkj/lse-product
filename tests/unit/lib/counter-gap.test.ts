/**
 * 경쟁 대응 — 자사 대응 불가·제한 상세 (2026-12-02)
 */
import { describe, expect, it } from 'vitest';
import { gapDetail, gapList } from '../../../src/lib/counter/gap';
import { getData } from '../../../src/data/load';

describe('대응 불가·제한 상세', () => {
  it('자사 보유 기기는 상세 없음', () => {
    expect(gapDetail('acb')).toBeUndefined();
    expect(gapDetail('없는기기')).toBeUndefined();
  });

  it('UPS(미보유): 대응 불가 · 이유(gapNote) · 조달·개발 방안 · 확인할 사양 · 같은 계통 자사 기기 · 근거', () => {
    const g = gapDetail('ups')!;
    expect(g.level).toBe('none');
    expect(g.reason).toContain('UPS');
    expect(g.options.join(' ')).toMatch(/조달/);
    expect(g.options.join(' ')).toMatch(/개발/);
    expect(g.checkSpec).toMatch(/배터리/);
    expect(g.neighbors.length).toBeGreaterThan(0);
    const data = getData();
    for (const n of g.neighbors) expect(['owned', 'partial']).toContain(data.equipmentTypeById.get(n.eq)!.coverage);
    expect(g.basis).toMatch(/2026-11-18/);
  });

  it('계열사·수배전반 조달·개발 중·범위 밖·일부 — 수준과 방안이 다름', () => {
    expect(gapDetail('dist-line')!.level).toBe('alternative');
    expect(gapDetail('dist-line')!.options[0]).toContain('LS전선');
    expect(gapDetail('la')!.reason).toContain('수배전반');
    expect(gapDetail('sst')!.level).toBe('developing');
    const gen = gapDetail('generator')!;
    expect(gen.level).toBe('out');
    expect(gen.checkSpec).toBeUndefined();
    expect(gen.neighbors.length).toBeGreaterThan(0);
    expect(gapDetail('relay-tx')!.level).toBe('partial');
    expect(gapDetail('relay-tx')!.reason).toContain('송전급');
  });

  it('미보유 기기 전부: 이유·방안이 비지 않음', () => {
    for (const e of getData().equipmentTypes.filter((x) => x.coverage !== 'owned')) {
      const g = gapDetail(e.id)!;
      expect(g.reason.length, e.id).toBeGreaterThan(5);
      expect(g.options.length, e.id).toBeGreaterThan(0);
    }
  });

  it('목록: 중복 제거, 보유 기기 제외, 어려운 순서', () => {
    const l = gapList(['relay-tx', 'acb', 'ups', 'ups', 'sst', 'generator']);
    expect(l.map((g) => g.eq)).toEqual(['ups', 'generator', 'sst', 'relay-tx']);
  });
});
