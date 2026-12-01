/**
 * 단선도 그리기 — 연결 안내 (2026-12-01 사용자: "제품을 넣었을 때 어디에 연결 가능한지 가이드를 줘야 함")
 * 고른 상자를 다른 상자마다 '가상으로' 이어 보고, 새로 생기는 오류(전압 불일치·변압기 없음 등 validateDiagram 규칙)가
 * 없으면 연결 가능, 있으면 그 이유와 함께 연결 불가로 나눈다. 가까운 상자부터.
 */
import type { SpecsMap } from '../../data/load';
import { connect } from './ops';
import { isOffLine, nodeSize, nodeTitle, type Diagram } from './model';
import { validateDiagram } from './validate';

export interface GuideTarget {
  id: string;
  title: string;
  /** 연결 불가 이유 (가능하면 없음) */
  reason?: string;
}
export interface ConnectionGuide {
  from: string;
  ok: GuideTarget[];
  blocked: GuideTarget[];
}

/** 상자가 많으면 가까운 순으로 이만큼만 따져 본다 (화면 멈춤 방지) */
const MAX_CANDIDATES = 60;

export function connectionGuide(d: Diagram, fromId: string, specs?: SpecsMap): ConnectionGuide | null {
  const from = d.nodes.find((n) => n.id === fromId);
  if (!from || (from.kind === 'equipment' && isOffLine(from.eq))) return null;
  const baseErr = new Set(validateDiagram(d, specs).filter((i) => i.severity === 'error').map((i) => i.key));
  const fs = nodeSize(from);
  const fc = { x: from.x + fs.w / 2, y: from.y + fs.h / 2 };
  const linked = new Set(d.edges.filter((e) => e.from === fromId || e.to === fromId).map((e) => (e.from === fromId ? e.to : e.from)));
  const cands = d.nodes
    .filter((m) => m.id !== fromId && !linked.has(m.id) && !(m.kind === 'equipment' && isOffLine(m.eq)))
    .map((m) => {
      const s = nodeSize(m);
      return { m, dist: Math.hypot(m.x + s.w / 2 - fc.x, m.y + s.h / 2 - fc.y) };
    })
    .sort((a, b) => a.dist - b.dist)
    .slice(0, MAX_CANDIDATES);
  const ok: GuideTarget[] = [];
  const blocked: GuideTarget[] = [];
  for (const { m } of cands) {
    // 위(전원 쪽)에 있는 상자에서 아래로 잇는 방향으로 가정
    const [a, b] = m.y <= from.y ? [m.id, fromId] : [fromId, m.id];
    const next = connect(d, a, b);
    if (next === d) continue;
    const newErr = validateDiagram(next, specs).filter((i) => i.severity === 'error' && !baseErr.has(i.key));
    if (newErr.length) blocked.push({ id: m.id, title: nodeTitle(m), reason: newErr[0].message });
    else ok.push({ id: m.id, title: nodeTitle(m) });
  }
  return { from: fromId, ok, blocked };
}
