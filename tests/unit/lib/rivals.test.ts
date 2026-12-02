/** 경쟁사 대비 미대응 (2026-12-02) — competitor-lineup.json 무결성과 rivalsOf */
import { describe, expect, it } from 'vitest';
import { getData } from '../../../src/data/load';
import { COMPETITORS } from '../../../src/lib/counter/match';
import { RIVAL_LINEUP, rivalsOf } from '../../../src/lib/counter/rivals';

describe('경쟁사 대비 미대응', () => {
  it('기기 id·경쟁사 id 가 있고, 자사 보유(owned)·범위 밖(na) 기기는 없음', () => {
    const d = getData();
    const ids = new Set(COMPETITORS.map((c) => c.id));
    for (const [eq, list] of Object.entries(RIVAL_LINEUP)) {
      const e = d.equipmentTypeById.get(eq);
      expect(e, eq).toBeDefined();
      expect(['owned', 'na']).not.toContain(e!.coverage);
      expect(list.length, eq).toBeGreaterThan(0);
      for (const r of list) {
        expect(ids.has(r.competitor), `${eq} ${r.competitor}`).toBe(true);
        expect(r.series.trim().length).toBeGreaterThan(0);
      }
    }
  });
  it('UPS → Schneider·Eaton 등, 자사 보유 기기 ACB 는 빈 목록', () => {
    expect(rivalsOf('ups').map((r) => r.name)).toEqual(expect.arrayContaining(['Schneider Electric', 'Eaton']));
    expect(rivalsOf('acb')).toEqual([]);
  });
});
