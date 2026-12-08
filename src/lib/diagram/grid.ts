/**
 * 계통 종류 (2026-11-23 사용자: 데이터센터 계통 탭) — 계통도 화면에서 [국내 표준 | 데이터센터(국내)] 전환.
 * 주소 `?grid=dc`·`?grid=us` 가 원본 (국내 표준은 생략). 데이터센터 노드 id 는 'dc-', 미국(UL) 노드 id 는 'us-' 로 시작한다.
 * 미국(UL) 계통도(2026-12-07 사용자)는 미국 시장 제품만 보이고 보유 여부도 미국 시장 제품 기준 (lib/market/usMarket.ts).
 *
 * 계통도 모델(getDiagramModel)은 렌더 중 "지금 계통"을 읽는다 → AppLayout 이 자식보다 먼저 setActiveGrid 로 맞춘다.
 */
import { tTable } from '../i18n';
import { useSearchParams } from 'react-router-dom';
import type { Diagram } from '../schema';

export type GridId = 'std' | 'dc' | 'us';
export const GRID_IDS: readonly GridId[] = ['std', 'dc', 'us'];
export const GRID_LABELS: Record<GridId, string> = tTable({ std: '국내 표준', dc: '데이터센터(국내)', us: '미국(UL)' });
export const GRID_TITLES: Record<GridId, string> = tTable({
  std: '발전·송변전부터 수용가 부하까지 국내 표준 전력계통',
  dc: '22.9kV 수전 데이터센터 — 기존 AC(변압기·UPS) 경로와 차세대 DC(SST·800V DC) 경로',
  us: '미국 전력계통 (ANSI·UL) — 발전·송변전·배전(전력회사)부터 13.8kV 수전, 480Y/277V·208Y/120V 부하까지, 미국 시장 제품 기준',
});

export const parseGrid = (v: string | null | undefined): GridId => (v === 'dc' || v === 'us' ? v : 'std');

/** 노드 id 로 어느 계통도 노드인지 (데이터센터 = 'dc-', 미국(UL) = 'us-' 접두사) */
export const gridOfNode = (nodeId: string | undefined | null): GridId =>
  nodeId?.startsWith('dc-') ? 'dc' : nodeId?.startsWith('us-') ? 'us' : 'std';

let active: GridId = 'std';
export const getActiveGrid = (): GridId => active;
export function setActiveGrid(g: GridId): void {
  active = g;
}

export function useGrid(): GridId {
  const [params] = useSearchParams();
  return parseGrid(params.get('grid'));
}

/** 계통 전환 — 선택 노드는 다른 계통도에 없으므로 지운다 */
export function useSetGrid() {
  const [params, setParams] = useSearchParams();
  return (g: GridId) => {
    const next = new URLSearchParams(params);
    if (g === 'std') next.delete('grid');
    else next.set('grid', g);
    next.delete('node');
    setParams(next);
  };
}

export function diagramOf(data: { diagram: Diagram; diagramDc: Diagram; diagramUs?: Diagram }, g: GridId): Diagram {
  // 테스트용 가짜 데이터처럼 그 계통도가 없으면 국내 표준
  if (g === 'dc' && data.diagramDc) return data.diagramDc;
  if (g === 'us' && data.diagramUs) return data.diagramUs;
  return data.diagram;
}

/**
 * 상단·모바일 메뉴 링크 (2026-12-08): 미국 계통도를 보고 있으면 라인업 현황도 미국 기준(market=us)으로 연다.
 * 이미 미국 기준 라인업 화면이면 그대로 유지.
 */
export function useNavHref(): (to: string) => string {
  const [params] = useSearchParams();
  const us = params.get('grid') === 'us' || params.get('market') === 'us';
  return (to) => (to === '/gap' && us ? '/gap?market=us' : to);
}
