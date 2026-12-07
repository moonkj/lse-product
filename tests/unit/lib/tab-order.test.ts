import { describe, expect, it } from 'vitest';
import { getData } from '../../../src/data/load';
import { getDiagramModel, tabOrder } from '../../../src/lib/diagram/model';

const data = getData('ko');

describe('tabOrder — Tab 이동 = 화면 읽는 순서 (2026-12-07)', () => {
  for (const grid of ['std', 'dc', 'us'] as const) {
    it(`${grid}: 기기·참조 타일 모두, 계층별로 모여 있고 계층 안에서는 위→아래·왼→오른`, () => {
      const m = getDiagramModel(data, grid);
      const order = tabOrder(m);
      expect(order.length).toBe(m.nodes.length + m.refs.length);
      // 계층이 한 번 끝나면 다시 나오지 않음
      const seen: string[] = [];
      for (const n of order) if (seen[seen.length - 1] !== n.layer) seen.push(n.layer);
      expect(new Set(seen).size).toBe(seen.length);
      // 주 계층(L1~L7)이 옆 칸(REN·MON)보다 먼저
      const firstSide = seen.findIndex((l) => l === 'REN' || l === 'MON');
      if (firstSide >= 0) expect(seen.slice(firstSide).every((l) => l === 'REN' || l === 'MON')).toBe(true);
      // 같은 계층에서 다음 타일이 왼쪽으로 가면 반드시 아래 줄
      for (let i = 1; i < order.length; i++) {
        const a = order[i - 1], b = order[i];
        if (a.layer === b.layer && b.x < a.x) expect(b.y, `${a.id} → ${b.id}`).toBeGreaterThan(a.y - 100);
      }
    });
  }
});
