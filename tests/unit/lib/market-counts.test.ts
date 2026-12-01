/** 시장 신호 배지 건수 — 한 번에 센 결과가 기기별 marketForEquipment 와 같아야 한다 (2026-12-01 화면 멈춤 수정) */
import { describe, expect, it } from 'vitest';
import equipment from '../../../src/data/equipment-types.json';
import { marketCounts, marketForEquipment } from '../../../src/lib/market/feed';

describe('marketCounts', () => {
  it('모든 기기에서 진행 중 입찰·뉴스 건수가 marketForEquipment 와 일치', () => {
    const now = new Date('2026-12-01T03:00:00Z');
    const counts = marketCounts(now);
    for (const e of equipment as { id: string }[]) {
      const m = marketForEquipment(e.id, now);
      expect({ id: e.id, ...(counts.get(e.id) ?? { bids: 0, news: 0 }) }).toEqual({ id: e.id, bids: m.openBids.length, news: m.news.length });
    }
  }, 60_000); // 비교 기준(기기별 반복)은 느림 — 그래서 바꾼 것
});
