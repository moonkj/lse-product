/** 단선도 그리기 — 선 경로 (캔버스·SVG 내보내기 공용) */
import { BUS_H, nodeSize, type DNode, type Diagram } from './model';

function center(n: DNode) {
  const s = nodeSize(n);
  return { x: n.x + s.w / 2, y: n.y + s.h / 2 };
}
export function portPoint(n: DNode) {
  const s = nodeSize(n);
  return { x: n.x + s.w / 2, y: n.y + s.h };
}
/** 모선에 붙는 자리 (모선 왼쪽 기준 px): 저장된 값, 없으면 상대 상자 가운데 */
export function busOffset(bus: DNode, other: DNode, saved?: number): number {
  const s = nodeSize(bus);
  const v = saved ?? center(other).x - bus.x;
  return Math.min(s.w - 12, Math.max(12, v));
}

/** 한 상자에 선이 여럿 들고 나면 그 상자 변을 나눠 붙는 자리를 따로 (i번째 / n개) — 겹쳐 한 줄로 보이던 문제 (2026-12-01) */
export type Slot = [number, number];
type EdgeLike = { fx?: number; tx?: number; slotIn?: Slot; slotOut?: Slot };

/** 선마다 위 상자 쪽(out)·아래 상자 쪽(in) 자리 번호 — 상대 상자 가운데 x 순으로 */
export function edgeSlots(d: Diagram): Map<string, { slotIn?: Slot; slotOut?: Slot }> {
  const byId = new Map(d.nodes.map((n) => [n.id, n]));
  const out = new Map<string, { slotIn?: Slot; slotOut?: Slot }>();
  const cx = (id: string) => {
    const n = byId.get(id);
    return n ? center(n).x : 0;
  };
  for (const n of d.nodes) {
    if (n.kind === 'bus') continue;
    const ins = d.edges.filter((e) => e.to === n.id).sort((a, b) => cx(a.from) - cx(b.from));
    const outs = d.edges.filter((e) => e.from === n.id).sort((a, b) => cx(a.to) - cx(b.to));
    if (ins.length > 1) ins.forEach((e, i) => out.set(e.id, { ...out.get(e.id), slotIn: [i, ins.length] }));
    if (outs.length > 1) outs.forEach((e, i) => out.set(e.id, { ...out.get(e.id), slotOut: [i, outs.length] }));
  }
  return out;
}

/**
 * 선 양 끝점 — 붙는 자리는 고정 (2026-12-01 사용자: "붙은 곳은 움직이지 않아야 사용자가 확인할 수 있음")
 *  · 위 상자: 아랫변 가운데(연결점) · 아래 상자: 윗변 가운데 — 상자를 움직여도 상자 안에서의 자리는 그대로
 *  · 모선: 선에 저장된 자리(fx·tx), 없으면 상대 상자 가운데에 맞춤
 */
export function edgeEnds(a: DNode, b: DNode, e?: EdgeLike): { x1: number; y1: number; x2: number; y2: number } {
  const sa = nodeSize(a);
  const sb = nodeSize(b);
  const slotX = (n: DNode, w: number, sl?: Slot) => (sl && sl[1] > 1 ? n.x + Math.round((w * (sl[0] + 1)) / (sl[1] + 1)) : n.x + w / 2);
  const x1 = a.kind === 'bus' ? a.x + busOffset(a, b, e?.fx) : slotX(a, sa.w, e?.slotOut);
  const x2 = b.kind === 'bus' ? b.x + busOffset(b, a, e?.tx) : slotX(b, sb.w, e?.slotIn);
  const y1 = a.y + (a.kind === 'bus' ? BUS_H : sa.h);
  const y2 = b.y;
  return { x1, y1, x2, y2 };
}

export function edgePath(a: DNode, b: DNode, e?: EdgeLike): string {
  const sa = nodeSize(a);
  const sb = nodeSize(b);
  const { x1, y1, x2, y2 } = edgeEnds(a, b, e);
  if (y2 >= y1) {
    if (x1 === x2) return `M${x1},${y1} V${y2}`;
    // 길게 내려가면 가로 구간을 대상 상자 바로 위(24px)에 — 가운데에 두면 그 사이 모선·다른 선과 겹쳐 어디에 붙었는지 헷갈림
    // 같은 상자로 들어오는 선이 여럿이면 가로 구간 높이도 엇갈리게 (한 줄로 겹쳐 보이지 않게)
    const base = y2 - y1 > 120 ? y2 - 24 : y1 + Math.max(10, (y2 - y1) / 2);
    const ym = e?.slotIn && e.slotIn[1] > 1 ? Math.max(y1 + 6, base - e.slotIn[0] * 12) : base;
    return `M${x1},${y1} V${ym} H${x2} V${y2}`;
  }
  // 아래 상자가 위에 있으면 옆으로 돌아간다
  const side = Math.max(a.x + sa.w, b.x + sb.w) + 30;
  return `M${x1},${y1} V${y1 + 16} H${side} V${y2 - 16} H${x2} V${y2}`;
}
