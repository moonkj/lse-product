/**
 * 단선도 그리기 (계통 구성 기본 화면, 2026-11-26 3차 고도화)
 * 상자(전원·모선·기기·반)를 캔버스에 놓고 선으로 잇는다. 반을 고르면 안에 들어갈 품목(ACB·MCCB…)을 구성한다.
 * 잘못 이은 곳·잘못 넣은 품목은 이유와 '제안대로 고치기'. 여러 장 저장, 되돌리기, 제품 목록·CSV.
 * 마우스 없이: 상자는 버튼(Tab), 방향키 이동, Delete 지우기, '연결하기' → 대상 상자 누르기.
 */
import { memo, startTransition, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type DragEvent, type PointerEvent as RPointerEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { getData, productImageUrl, type SpecsMap } from '../../data/load';
import CoverageBadge from '../../components/common/CoverageBadge';
import { useSpecs } from '../../components/compare/useSpecs';
import { announce } from '../../lib/announce';
import { currentLang, t } from '../../lib/i18n';
import { COVERAGE_ORDER, eqLabel, todayIso } from '../../lib/labels';
import { COVERAGE_LABELS, LAYER_LABELS, type Layer } from '../../lib/schema';
import { downloadText } from '../../lib/pages/catalog';
import { maxOf, productRatings } from '../../lib/builder/specParse';
import { QTY_MAX, candidateProducts, isInstrumentProduct } from '../../lib/builder/validate';
import {
  CANVAS_H,
  CANVAS_W,
  PANEL_TYPES,
  VOLTAGES,
  eqName,
  feederSource,
  isOffLine,
  isTransformer,
  makeNode,
  nodeSize,
  defaultSize,
  snap,
  SIZE_MAX,
  SIZE_MIN,
  nodeTitle,
  panelTypeById,
  labelText,
  voltageLabel,
  voltageOf,
  type DEdge,
  type DNode,
  type Diagram,
  type VoltageId,
} from '../../lib/draw/model';
import { validateDiagram, summarizeDiagram, type DFix, type DIssue } from '../../lib/draw/validate';
import {
  addItem,
  addNode,
  applyDFix,
  connect,
  placeBelow,
  diagramBom,
  diagramBomCsv,
  bomByFormat,
  fillProducts,
  moveItem,
  moveNode,
  removeEdge,
  removeItem,
  removeNode,
  reverseEdge,
  updateEdge,
  setItemQty,
  updateItem,
  updateNode,
} from '../../lib/draw/ops';
import { PRESETS } from '../../lib/draw/presets';
import { shortCircuitAt } from '../../lib/draw/sc';
import { CABLE_SIZES, recommendCable } from '../../lib/draw/cable';
import { scheduleCsv } from '../../lib/draw/schedule';
import { FEEDER_EQ, feederMap, feederPlan, feederVoltageDrop, pinFeederFixes } from '../../lib/draw/feeder';
import { variantFor } from '../../lib/draw/ratings';
import { downstreamKW, transformerLoadPct } from '../../lib/draw/load';
import { diagramFile, readDiagramFile } from '../../lib/draw/share';
import { edgeEnds, edgePath, edgeSlots, portPoint } from '../../lib/draw/geometry';
import { connectionGuide, type ConnectionGuide } from '../../lib/draw/guide';
import { buildReview, reviewHtml, type Review } from '../../lib/draw/review';
import { decodeDiagram, diagramShareUrl, encodeDiagram } from '../../lib/draw/share';
import { diagramSvgWithImages } from '../../lib/draw/exportSvg';
import DiagramManager from './DiagramManager';
import { isBreaker, simulate, type SimGraph, type SimNodeState } from '../../lib/diagram/sim';
import { useFeature } from '../../lib/features';
import { withShareParams } from '../../lib/share';
import { useCustomerView } from '../../lib/audience';

/** 반 안의 주 차단기 (사고 시뮬레이션에서 반을 차단기처럼 다룸) */
const PANEL_MAIN_EQ = ['vcb', 'acb', 'mccb', 'lbs', 'alts'];
const SIM_LABEL: Partial<Record<SimNodeState, string>> = { dead: '정전', backup: '비상 공급', open: '열림', tripped: '트립', fault: '사고', failed: '차단 실패' };
import { DEDUPED_ON_LOAD, useCurrentDiagram, useDrawStore } from '../../lib/draw/store';

/** 처음 연 화면에서 한 번만 정리 안내 */
let dedupeNoticeShown = false;
import PanelEditor from './PanelEditor';
import { itemSpecText } from '../../lib/draw/ratings';
import './DrawEditor.css';

const DRAG_TYPE = 'text/x-lse-draw';
type Sel = { type: 'node'; id: string } | { type: 'edge'; id: string } | null;

const eqById = (id: string) => getData().equipmentTypeById.get(id);

/** 왼쪽 목록에 넣지 않는 기기 (반 종류로 따로 있거나 선에 놓지 않는 소프트웨어·제어기) */
const PALETTE_SKIP = new Set(['mv-swgr', 'lv-swgr', 'panelboard', 'mcc', 'substation', 'hmi', 'plc', 'servo', 'gearbox', 'dmc', 'smart-device', 'empr', 'elcb', 'mcb-rcbo', 'branch-mccb']);
const LAYER_ORDER: Layer[] = ['L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7', 'REN', 'MON'];

export default function DrawEditor() {
  const d = useCurrentDiagram();
  const st = useDrawStore();
  const specsState = useSpecs('builder');
  const specs = specsState.status === 'ready' ? specsState.map : undefined;
  // 검사는 한 박자 늦게 (끌어 옮기는 동안 매 프레임 전체 검사를 돌리지 않게, 2026-12-01 렉)
  const dv = useDeferredValue(d);
  const issues = useMemo(() => validateDiagram(dv, specs), [dv, specs]);
  const summary = useMemo(() => summarizeDiagram(d, issues), [d, issues]);
  const customerView = useCustomerView();
  const [sel, setSel] = useState<Sel>(null);
  const [connectFrom, setConnectFrom] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [showBom, setShowBom] = useState(false);
  const [showReview, setShowReview] = useState(false);
  const [panelOpen, setPanelOpen] = useState<string | null>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  // 자동으로 붙은 빈 단선도 이름('단선도 1' / 'Diagram 1')은 지금 언어로 — 처음 단선도는 영어 사전을 받기 전에 만들어짐 (2026-12-02)
  useEffect(() => {
    const m = d.name.match(/^(?:단선도|Diagram) (\d+)$/);
    if (!m || d.nodes.length > 0) return;
    const want = t('단선도 {n}', { n: m[1] });
    if (want !== d.name) st.rename(want);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d.id]);

  /** 화면 맞추기 — 단선도 전체가 캔버스 창에 들어오도록 배율을 정하고 왼쪽 위로 */
  const fitView = () => {
    const w = wrapRef.current;
    if (!w || !d.nodes.length) return;
    const maxX = Math.max(...d.nodes.map((n) => n.x + nodeSize(n).w)) + 60;
    const maxY = Math.max(...d.nodes.map((n) => n.y + nodeSize(n).h)) + 60;
    // 너비는 꼭 맞추고, 세로로 긴 단선도는 75% 아래로 줄이지 않는다 (글자가 너무 작아지지 않게 — 세로는 스크롤)
    const z = Math.max(0.5, Math.min(1, Math.floor(Math.min(w.clientWidth / maxX, Math.max(w.clientHeight / maxY, 0.75)) * 10) / 10));
    setZoom(z);
    w.scrollTo({ left: 0, top: 0 });
  };
  useEffect(() => {
    setSel(null);
    setConnectFrom(null);
    // 단선도를 열면 한눈에 보이게
    const tm = window.setTimeout(fitView, 0);
    return () => window.clearTimeout(tm);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d.id]);
  // 지운 상자·선을 고르고 있으면 해제
  useEffect(() => {
    if (sel?.type === 'node' && !d.nodes.some((n) => n.id === sel.id)) setSel(null);
    if (sel?.type === 'edge' && !d.edges.some((e) => e.id === sel.id)) setSel(null);
  }, [d, sel]);

  // 되돌리기·다시 실행, Esc (입력란 밖에서만)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest('input, textarea, select')) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) st.redo();
        else st.undo();
      } else if (e.key === 'Escape') {
        // 연결하기 중이면 끝내고, 아니면 고른 상자 편집을 끝냄
        setConnectFrom((cf) => {
          if (!cf) setSel(null);
          return null;
        });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [st]);

  const commit = (next: Diagram, say?: string) => {
    st.commit(next);
    if (say) announce(say);
  };

  /** 보이는 화면 가운데 근처 빈 자리 — 상자 실제 크기·여백(30px)으로 겹치지 않는 곳 (2026-12-01: 새 상자가 기존 상자 위에 겹쳐 놓이던 문제) */
  const freeSpot = (size: { w: number; h: number } = { w: 150, h: 100 }): { x: number; y: number } => {
    const wr = wrapRef.current;
    const cx = wr ? (wr.scrollLeft + wr.clientWidth / 2) / zoom - size.w / 2 : 300;
    const cy = wr ? (wr.scrollTop + 80) / zoom : 60;
    const M = 30;
    const free = (x: number, y: number) =>
      d.nodes.every((n) => {
        const s0 = nodeSize(n);
        return x + size.w + M <= n.x || n.x + s0.w + M <= x || y + size.h + M <= n.y || n.y + s0.h + M <= y;
      });
    // 가운데에서 오른쪽·왼쪽으로 번갈아, 그다음 아래로
    for (let dy = 0; dy < 3000; dy += 40)
      for (const dx of [0, 200, -200, 400, -400, 600, -600]) {
        const x = Math.max(0, cx + dx);
        const y = Math.max(0, cy + dy);
        if (free(x, y)) return { x, y };
      }
    return { x: cx, y: cy };
  };

  const addFromPalette = (code: string, at?: { x: number; y: number }) => {
    const [kind, eq] = code.split(':') as [DNode['kind'], string | undefined];
    const probe = makeNode(kind, 0, 0, eq || undefined);
    const p = at ?? freeSpot(nodeSize(probe));
    const n = makeNode(kind, p.x, p.y, eq || undefined);
    let next = addNode(d, n);
    // 고른 상자 아래에 붙여 놓기: 고른 상자가 있으면 바로 잇는다
    if (!at && sel?.type === 'node' && kind !== 'source') next = connect(next, sel.id, n.id);
    commit(next, t('{name}을(를) 놓았습니다', { name: nodeTitle(n) }));
    setSel({ type: 'node', id: n.id });
  };

  const onCanvasDrop = (ev: DragEvent) => {
    const code = ev.dataTransfer.getData(DRAG_TYPE);
    if (!code || !canvasRef.current) return;
    ev.preventDefault();
    const r = canvasRef.current.getBoundingClientRect();
    addFromPalette(code, { x: (ev.clientX - r.left) / zoom - 70, y: (ev.clientY - r.top) / zoom - 30 });
  };

  /* ── 상자 끌어 옮기기 · 연결점 끌어 잇기 ── */
  const drag = useRef<{ id: string; sx: number; sy: number; ox: number; oy: number; before: Diagram; moved: boolean } | null>(null);
  // 연결선 끌기: 시작 상자만 상태로, 끝점은 화면에 직접 그림(마우스가 움직일 때마다 편집기 전체를 다시 그리지 않게)
  const [wire, setWire] = useState<{ from: string } | null>(null);
  const wirePathRef = useRef<SVGPathElement>(null);
  // 마우스 움직임은 한 프레임에 한 번만 반영
  const rafId = useRef(0);
  const pending = useRef<(() => void) | null>(null);
  const schedule = (fn: () => void) => {
    pending.current = fn;
    if (!rafId.current)
      rafId.current = requestAnimationFrame(() => {
        rafId.current = 0;
        const f = pending.current;
        pending.current = null;
        f?.();
      });
  };
  const flush = () => {
    if (rafId.current) cancelAnimationFrame(rafId.current);
    rafId.current = 0;
    const f = pending.current;
    pending.current = null;
    f?.();
  };

  const toCanvas = (cx: number, cy: number) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: (cx - r.left) / zoom, y: (cy - r.top) / zoom };
  };

  const onNodePointerDown = (ev: RPointerEvent, n: DNode) => {
    if (ev.button !== 0) return;
    if ((ev.target as HTMLElement).closest('.drw-port')) return;
    drag.current = { id: n.id, sx: ev.clientX, sy: ev.clientY, ox: n.x, oy: n.y, before: d, moved: false };
    (ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId);
  };
  const onNodePointerMove = (ev: RPointerEvent) => {
    const g = drag.current;
    if (!g) return;
    const dx = (ev.clientX - g.sx) / zoom;
    const dy = (ev.clientY - g.sy) / zoom;
    if (!g.moved && Math.hypot(dx, dy) < 4) return;
    g.moved = true;
    schedule(() => {
      const cur = useDrawStore.getState().diagrams[useDrawStore.getState().currentId];
      const me = cur.nodes.find((x) => x.id === g.id);
      let nx = g.ox + dx;
      // 이어진 상자와 가운데가 10px 안이면 가운데를 맞춰 붙임 — 붙는 자리는 그대로, 선은 곧게 (2026-12-01)
      if (me && me.kind !== 'bus') {
        const w = nodeSize(me).w;
        for (const e of cur.edges) {
          const oid = e.from === g.id ? e.to : e.to === g.id ? e.from : null;
          const o = oid ? cur.nodes.find((x) => x.id === oid) : undefined;
          if (!o || o.kind === 'bus') continue;
          const oc = o.x + nodeSize(o).w / 2;
          if (Math.abs(nx + w / 2 - oc) <= 10) {
            nx = oc - w / 2;
            break;
          }
        }
      }
      st.replace(moveNode(cur, g.id, nx, g.oy + dy));
    });
  };
  const onNodePointerUp = (n: DNode) => {
    flush();
    const g = drag.current;
    drag.current = null;
    if (g?.moved) st.commitFrom(g.before);
    else onNodeClick(n);
  };

  /* ── 상자 크기 조정 (오른쪽 아래 손잡이, 모선은 오른쪽 끝) ── */
  const sizing = useRef<{ id: string; sx: number; sy: number; w: number; h: number; before: Diagram } | null>(null);
  const onResizeDown = (ev: RPointerEvent, n: DNode) => {
    ev.stopPropagation();
    ev.preventDefault();
    const s0 = nodeSize(n);
    sizing.current = { id: n.id, sx: ev.clientX, sy: ev.clientY, w: s0.w, h: s0.h, before: d };
    (ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId);
  };
  const onResizeMove = (ev: RPointerEvent) => {
    const g = sizing.current;
    if (!g) return;
    const cur = useDrawStore.getState().diagrams[useDrawStore.getState().currentId];
    const n = cur.nodes.find((x) => x.id === g.id);
    if (!n) return;
    const w = snap(g.w + (ev.clientX - g.sx) / zoom);
    const h = snap(g.h + (ev.clientY - g.sy) / zoom);
    schedule(() => st.replace(updateNode(cur, g.id, n.kind === 'bus' ? { w: Math.min(2000, Math.max(160, w)) } : { w: Math.min(SIZE_MAX.w, Math.max(SIZE_MIN.w, w)), h: Math.min(SIZE_MAX.h, Math.max(SIZE_MIN.h, h)) })));
  };
  const onResizeUp = () => {
    flush();
    const g = sizing.current;
    sizing.current = null;
    if (g) st.commitFrom(g.before);
  };

  // ── 사고 시뮬레이션 (2026-11-27: 내 단선도에서도) — 상자 누르기 = 차단기(반은 주 차단기) 열기/닫기, 그 밖은 사고
  // 관리자 '기능 설정'에서 켜야 보임 (2026-11-27 — 기본 숨김)
  const simEnabled = useFeature('drawSim');
  const [simOnRaw, setSimOn] = useState(false);
  const simOn = simEnabled && simOnRaw;
  const [simOpen, setSimOpen] = useState<Set<string>>(() => new Set());
  const [simFault, setSimFault] = useState<Set<string>>(() => new Set());
  const simGraph = useMemo<SimGraph>(() => {
    const byId = new Map(d.nodes.map((n) => [n.id, n]));
    return {
      edges: d.edges.map((e) => ({ id: e.id, from: e.from, to: e.to, kind: 'power' })),
      dirs: new Map(),
      eqOf: (id) => {
        const n = byId.get(id);
        if (!n) return undefined;
        if (n.kind === 'equipment' && n.eq) return eqById(n.eq);
        if (n.kind === 'panel') {
          const main = (n.items ?? []).find((i) => PANEL_MAIN_EQ.includes(i.eq));
          return main ? eqById(main.eq) : undefined;
        }
        return undefined;
      },
    };
  }, [d]);
  const simResult = useMemo(() => (simOn ? simulate(simGraph, simOpen, simFault) : null), [simOn, simGraph, simOpen, simFault]);
  const toggleIn = (set: Set<string>, id: string) => {
    const n = new Set(set);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  };

  const onNodeClick = (n: DNode) => {
    if (simOn) {
      if (n.kind === 'bus' || n.kind === 'source') return;
      if (isBreaker(simGraph.eqOf(n.id))) setSimOpen((s0) => toggleIn(s0, n.id));
      else setSimFault((s0) => toggleIn(s0, n.id));
      announce(`${nodeTitle(n)} ${isBreaker(simGraph.eqOf(n.id)) ? t('열기/닫기') : t('사고')}`);
      return;
    }
    if (connectFrom && connectFrom !== n.id) {
      // 연결하기는 '완료'를 누를 때까지 이어서 여러 상자에 이을 수 있음 (2026-12-01)
      commit(connect(d, connectFrom, n.id), t("'{a}'와 '{b}'을(를) 이었습니다. 더 이을 상자를 누르거나 완료를 누르세요", { a: nodeTitle(d.nodes.find((x) => x.id === connectFrom)!), b: nodeTitle(n) }));
      return;
    }
    setSel({ type: 'node', id: n.id });
  };

  const onPortDown = (ev: RPointerEvent, n: DNode) => {
    ev.stopPropagation();
    ev.preventDefault();
    setWire({ from: n.id });
    (ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId);
  };
  const onPortMove = (ev: RPointerEvent) => {
    if (!wire) return;
    const a = d.nodes.find((x) => x.id === wire.from);
    const el = wirePathRef.current;
    if (!a || !el) return;
    const p = toCanvas(ev.clientX, ev.clientY);
    const sp = portPoint(a);
    // 놓았을 때 그려질 선과 같은 꺾은선 모양으로 미리 보여 줌
    const ym = p.y >= sp.y ? sp.y + Math.max(10, (p.y - sp.y) / 2) : sp.y + 16;
    el.setAttribute('d', `M${sp.x},${sp.y} V${ym} H${p.x} V${p.y}`);
  };
  const onPortUp = (ev: RPointerEvent) => {
    if (!wire) return;
    const el = document.elementsFromPoint(ev.clientX, ev.clientY).find((x) => (x as HTMLElement).dataset?.node && (x as HTMLElement).dataset.node !== wire.from) as HTMLElement | undefined;
    const target = el?.dataset.node;
    if (target) {
      const a = d.nodes.find((x) => x.id === wire.from)!;
      const b = d.nodes.find((x) => x.id === target)!;
      commit(connect(d, wire.from, target), t("'{a}'와 '{b}'을(를) 이었습니다", { a: nodeTitle(a), b: nodeTitle(b) }));
    }
    setWire(null);
  };

  const onNodeKey = (ev: React.KeyboardEvent, n: DNode) => {
    const step = 20;
    const mv: Record<string, [number, number]> = { ArrowUp: [0, -step], ArrowDown: [0, step], ArrowLeft: [-step, 0], ArrowRight: [step, 0] };
    if (mv[ev.key]) {
      ev.preventDefault();
      commit(moveNode(d, n.id, n.x + mv[ev.key][0], n.y + mv[ev.key][1]));
    } else if (ev.key === 'Delete' || ev.key === 'Backspace') {
      ev.preventDefault();
      commit(removeNode(d, n.id), t("'{name}'을(를) 지웠습니다", { name: nodeTitle(n) }));
      setNote({ kind: 'deleted', url: nodeTitle(n) });
    }
  };

  const apply = (f: DFix, say?: string) => commit(applyDFix(d, f), say);
  /** 캔버스 상자 아래 줄 메모 — 변압기 부하율, 아래쪽 합산 부하가 있는 반 */
  const nodeNote = (n: DNode, d: Diagram): string | undefined => {
    if (n.kind === 'equipment' && isTransformer(n.eq)) {
      const pct = transformerLoadPct(d, n);
      return pct !== undefined ? t('부하율 {pct}%', { pct: Math.round(pct) }) : undefined;
    }
    if (n.kind === 'panel') {
      const kw = downstreamKW(d, n.id);
      return kw ? t('합산 {kw}kW', { kw: kw.toLocaleString('ko-KR', { maximumFractionDigits: 1 }) }) : undefined;
    }
    if (n.kind === 'equipment' && n.loadKW) return `${n.loadKW * (n.qty ?? 1)}kW`;
    return undefined;
  };
  // 상자 아래 메모는 단선도가 바뀔 때 한 번만 (부하 합산은 그래프를 훑어 무거움 — 끌어 옮기는 동안 매 프레임 다시 계산하지 않게 한 박자 늦은 dv 기준, 성능 2026-12-03)
  const notes = useMemo(() => new Map(dv.nodes.map((n) => [n.id, nodeNote(n, dv)])), [dv]);
  const issuesByNode = useMemo(() => {
    const m = new Map<string, DIssue[]>();
    for (const i of issues) if (i.node) m.set(i.node, [...(m.get(i.node) ?? []), i]);
    return m;
  }, [issues]);
  const nodeIssues = (id: string) => issuesByNode.get(id) ?? NO_ISSUES;
  const edgeIssues = useMemo(() => {
    const m = new Map<string, DIssue['severity']>();
    for (const i of issues) if (i.edge && i.severity !== 'info') m.set(i.edge, i.severity === 'error' || m.get(i.edge) === 'error' ? 'error' : 'warn');
    return m;
  }, [issues]);

  const nodeById = useMemo(() => new Map(d.nodes.map((n) => [n.id, n])), [d.nodes]);
  const slots = useMemo(() => edgeSlots(d), [d]);
  // 고른 상자와 선으로 이어진 상자들 — 다른 끝이 어디인지 바로 보이게
  const linkedIds = useMemo(() => {
    const out = new Set<string>();
    if (sel?.type !== 'node') return out;
    for (const e of d.edges) {
      if (e.from === sel.id) out.add(e.to);
      if (e.to === sel.id) out.add(e.from);
    }
    return out;
  }, [d.edges, sel]);
  const selNode = sel?.type === 'node' ? d.nodes.find((n) => n.id === sel.id) : undefined;
  const selEdge = sel?.type === 'edge' ? d.edges.find((e) => e.id === sel.id) : undefined;
  // 연결 안내 (2026-12-01): 연결하기·연결점 끌기 중이거나, 고른 상자가 아직 아무 데도 이어지지 않았으면
  const guideFrom = connectFrom ?? wire?.from ?? (selNode && !d.edges.some((e) => e.from === selNode.id || e.to === selNode.id) ? selNode.id : null);
  const guideKey = useDeferredValue(guideFrom);
  const guide = useMemo<ConnectionGuide | null>(() => (guideKey ? connectionGuide(dv, guideKey, specs) : null), [guideKey, dv, specs]);
  const guideOk = useMemo(() => new Set(guide?.ok.map((t) => t.id) ?? []), [guide]);
  const guideBlocked = useMemo(() => new Map(guide?.blocked.map((t) => [t.id, t.reason ?? '']) ?? []), [guide]);

  const [note, setNote] = useState<{ kind: 'loaded' | 'bad' | 'copied' | 'manual' | 'file' | 'badfile' | 'deleted' | 'deduped'; url?: string } | null>(() => (DEDUPED_ON_LOAD && !dedupeNoticeShown ? ((dedupeNoticeShown = true), { kind: 'deduped', url: String(DEDUPED_ON_LOAD) }) : null));
  const saveError = useDrawStore((s) => s.saveError);
  const [managing, setManaging] = useState(false);
  const [params, setParams] = useSearchParams();
  const code = params.get('d');
  /**
   * 예시 열기 — 손대지 않은 같은 예시 단선도가 이미 있으면 새로 만들지 않고 그것을 연다
   * (2026-11-27: 경쟁 대응 '단선도 예시로 열기'·'예시로 시작'을 누를 때마다 같은 예시가 쌓이던 문제)
   */
  const openPreset = (label: string, fresh: Diagram) => {
    const s0 = useDrawStore.getState();
    const key = encodeDiagram(fresh);
    const same = s0.order.find((id) => s0.diagrams[id].name === fresh.name && encodeDiagram(s0.diagrams[id]) === key);
    if (same) {
      s0.open(same);
      announce(t('이미 있는 {label} 예시 단선도를 열었습니다', { label }));
    } else {
      s0.create(fresh);
      announce(t('{label} 예시로 새 단선도를 만들었습니다', { label }));
    }
  };
  const presetParam = params.get('preset');
  // 경쟁 대응 화면의 '단선도 예시로 열기' (#/builder?preset=datacenter) — 정격을 다 불러온 뒤 새 단선도로
  useEffect(() => {
    if (!presetParam || !specs) return;
    const p = PRESETS.find((x) => x.id === presetParam);
    if (p) openPreset(p.label, fillProducts(p.make(), specs));
    setParams({}, { replace: true });
  }, [presetParam, specs, setParams]);
  // 공유 링크(#/builder?d=…)로 들어오면 사본으로 추가
  useEffect(() => {
    if (!code) return;
    const shared = decodeDiagram(code);
    if (shared) {
      useDrawStore.getState().create(shared);
      setNote({ kind: 'loaded' });
      announce(t('공유받은 단선도를 사본으로 추가했습니다'));
    } else setNote({ kind: 'bad' });
    setParams({}, { replace: true });
  }, [code, setParams]);

  const copyShare = async () => {
    // 언어·고객 보기를 함께 실음 — 받는 사람도 같은 언어로 열림 (2026-12-03)
    const url = withShareParams(diagramShareUrl(d));
    try {
      await navigator.clipboard.writeText(url);
      setNote({ kind: 'copied' });
      announce(t('공유 링크를 복사했습니다'));
    } catch {
      setNote({ kind: 'manual', url });
    }
  };
  const fileBase = `${t('단선도@@filename')}_${d.name.replace(/[\\/:*?"<>|\s]+/g, '_')}_${todayIso()}`;
  // 제품 사진을 데이터 URL 로 넣은 그림 (사진 없으면 기호)
  const svgText = () => diagramSvgWithImages(d, issues, todayIso());
  const downloadSvg = async () => {
    downloadText(`${fileBase}.svg`, await svgText(), 'image/svg+xml;charset=utf-8');
    announce(t('단선도 그림(SVG)을 내려받았습니다'));
  };
  const downloadPng = async () => {
    const svg = await svgText();
    const m = svg.match(/width="(\d+(?:\.\d+)?)" height="(\d+(?:\.\d+)?)"/);
    const w = m ? Number(m[1]) : 1200;
    const h = m ? Number(m[2]) : 800;
    const img = new Image();
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
    img.onload = () => {
      const scale = 2;
      const c = document.createElement('canvas');
      c.width = w * scale;
      c.height = h * scale;
      const ctx = c.getContext('2d')!;
      ctx.scale(scale, scale);
      ctx.drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      c.toBlob((blob) => {
        if (!blob) return;
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `${fileBase}.png`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        announce(t('단선도 그림(PNG)을 내려받았습니다'));
      }, 'image/png');
    };
    img.src = url;
  };
  /**
   * 단선도 인쇄 — 화면 페이지 대신 숨은 인쇄용 창(iframe)에 그림만 넣어 인쇄한다.
   * (2026-11-26: 페이지 안에서 인쇄하면 사이트 인쇄 스타일·위치 때문에 빈 쪽이 나오던 문제)
   * 가로로 긴 단선도는 가로 방향, 그림은 한 쪽 너비에 맞춘다.
   */
  const printDiagram = async () => {
    const svg = await svgText();
    const m = svg.match(/width="(\d+(?:\.\d+)?)" height="(\d+(?:\.\d+)?)"/);
    const landscape = m ? Number(m[1]) > Number(m[2]) : false;
    document.querySelectorAll('iframe[data-print-frame]').forEach((x) => x.remove());
    const f = document.createElement('iframe');
    f.setAttribute('data-print-frame', '');
    f.setAttribute('data-testid', 'draw-print-frame');
    f.setAttribute('aria-hidden', 'true');
    f.tabIndex = -1;
    f.title = t('단선도 인쇄');
    Object.assign(f.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0', visibility: 'hidden' });
    document.body.appendChild(f);
    const doc = f.contentDocument;
    const win = f.contentWindow;
    if (!doc || !win) return;
    const title = d.name.replace(/[<>&]/g, '');
    doc.open();
    doc.write(
      `<!doctype html><html lang="${currentLang()}"><head><meta charset="utf-8"><title>${title}</title><style>` +
        `@page{size:A4 ${landscape ? 'landscape' : 'portrait'};margin:10mm}` +
        `html,body{margin:0;background:#fff}svg{display:block;width:100%;height:auto;max-height:190mm}` +
        `</style></head><body>${svg}</body></html>`,
    );
    doc.close();
    const cleanup = () => setTimeout(() => f.remove(), 1000);
    win.addEventListener('afterprint', cleanup);
    setTimeout(() => {
      win.focus();
      win.print();
      announce(t('단선도 인쇄 창을 열었습니다'));
    }, 150);
  };

  /** 검토서 인쇄 — 단선도 그림 + 판정·체크리스트·요약 */
  const printReview = async (rv: Review) => {
    const svg = await svgText();
    document.querySelectorAll('iframe[data-print-frame]').forEach((x) => x.remove());
    const f = document.createElement('iframe');
    f.setAttribute('data-print-frame', '');
    f.setAttribute('data-testid', 'draw-review-print-frame');
    f.setAttribute('aria-hidden', 'true');
    f.tabIndex = -1;
    f.title = t('단선도 검토서');
    Object.assign(f.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0', visibility: 'hidden' });
    document.body.appendChild(f);
    const doc = f.contentDocument;
    const win = f.contentWindow;
    if (!doc || !win) return;
    doc.open();
    doc.write(reviewHtml(d, rv, svg, todayIso()));
    doc.close();
    win.addEventListener('afterprint', () => setTimeout(() => f.remove(), 1000));
    setTimeout(() => {
      win.focus();
      win.print();
      // 인쇄 창이 닫히면 키보드 초점을 다시 검토 창으로 (Esc 로 닫을 수 있게)
      window.focus();
      (document.querySelector('[data-testid="draw-review-panel"]') as HTMLElement | null)?.focus();
      announce(t('검토서 인쇄 창을 열었습니다'));
    }, 150);
  };

  /* 파일·내보내기 메뉴 (<details>) — 항목을 누르거나 바깥을 누르거나 Esc 면 닫음 */
  const menusRef = useRef<HTMLDivElement>(null);
  const closeMenus = () => menusRef.current?.querySelectorAll('details[open]').forEach((m) => m.removeAttribute('open'));
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const host = menusRef.current;
      if (!host) return;
      host.querySelectorAll('details[open]').forEach((m) => {
        if (!m.contains(e.target as Node)) m.removeAttribute('open');
      });
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const open = menusRef.current?.querySelector('details[open]');
      if (!open) return;
      open.removeAttribute('open');
      open.querySelector('summary')?.focus();
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, []);
  /** 빈 단선도에서 꺼진 버튼의 이유 */
  const emptyReason = d.nodes.length ? undefined : t('상자를 하나 이상 놓으면 쓸 수 있습니다');

  const exportCsv = () => {
    const rows = diagramBom(d, specs);
    downloadText(`${t('단선도@@filename')}_${d.name.replace(/[\\/:*?"<>|\s]+/g, '_')}_${todayIso()}.csv`, diagramBomCsv(d, rows, todayIso()), 'text/csv;charset=utf-8');
    announce(t('제품 목록 CSV를 내려받았습니다'));
  };

  // 상자 이벤트 처리기 — 늘 같은 함수(최신 처리기를 ref 로 부름)를 넘겨 NodeBox 를 memo 로 건너뛸 수 있게 (성능 2026-12-03: 이름 한 글자·끌기 한 프레임마다 상자 전부 다시 그리던 문제)
  const evRef = useRef<NodeEvents>(null!);
  evRef.current = {
    pointerDown: onNodePointerDown,
    pointerMove: onNodePointerMove,
    pointerUp: onNodePointerUp,
    keyDown: onNodeKey,
    click: (e, n) => {
      // 키보드(Enter·Space)로 누른 경우만 — 마우스는 pointerup 에서 처리
      if (e.detail === 0) onNodeClick(n);
    },
    doubleClick: (n) => {
      if (n.kind === 'panel') setPanelOpen(n.id);
    },
    portDown: onPortDown,
    portMove: onPortMove,
    portUp: onPortUp,
    resizeDown: onResizeDown,
    resizeMove: onResizeMove,
    resizeUp: onResizeUp,
  };
  const nodeEvents = useMemo<NodeEvents>(
    () => ({
      pointerDown: (e, n) => evRef.current.pointerDown(e, n),
      pointerMove: (e) => evRef.current.pointerMove(e),
      pointerUp: (n) => evRef.current.pointerUp(n),
      keyDown: (e, n) => evRef.current.keyDown(e, n),
      click: (e, n) => evRef.current.click(e, n),
      doubleClick: (n) => evRef.current.doubleClick(n),
      portDown: (e, n) => evRef.current.portDown(e, n),
      portMove: (e) => evRef.current.portMove(e),
      portUp: (e) => evRef.current.portUp(e),
      resizeDown: (e, n) => evRef.current.resizeDown(e, n),
      resizeMove: (e) => evRef.current.resizeMove(e),
      resizeUp: () => evRef.current.resizeUp(),
    }),
    [],
  );
  const openPanel = useCallback((id: string | null) => setPanelOpen(id), []);
  const closePanel = useCallback(() => setPanelOpen(null), []);
  const closeReview = useCallback(() => setShowReview(false), []);
  const [moreTools, setMoreTools] = useState(false);
  const paletteRef = useRef(addFromPalette);
  paletteRef.current = addFromPalette;
  const pickPalette = useCallback((c: string) => paletteRef.current(c), []);
  // 검토는 열려 있을 때만, 단선도·사양이 바뀔 때만 다시 만듦. 화면 검사(issues)가 지금 단선도 기준이면 그대로 씀 (성능 2026-12-03)
  const review = useMemo(() => (showReview ? buildReview(d, dv === d ? issues : validateDiagram(d, specs)) : null), [showReview, d, dv, issues, specs]);

  return (
    <div className={`drw${moreTools ? ' is-more' : ''}`} data-testid="draw-editor">
      {/* 도구줄 한 줄 (2026-12-24 리디자인) — 단선도 고르기·편집 + 파일·검토 */}
      <div className="drw-tools">
      <div className="drw-bar" role="toolbar" aria-label={t('단선도')}>
        <label className="drw-bar__pick">
          <span className="visually-hidden">{t('단선도 고르기')}</span>
          <select value={d.id} onChange={(e) => st.open(e.target.value)} data-testid="draw-pick">
            {st.order.map((id) => (
              <option key={id} value={id}>
                {st.diagrams[id].name}
              </option>
            ))}
          </select>
        </label>
        <span className="drw-opt">
          <NameField key={d.id} name={d.name} onRename={st.rename} />
        </span>
        <button type="button" className="btn btn--secondary btn--sm drw-opt" onClick={() => (st.create(), announce(t('새 단선도를 만들었습니다')))} data-testid="draw-new">
          ＋ {t('새 단선도')}
        </button>
        <label className="drw-bar__preset">
          <span className="visually-hidden">{t('예시로 시작')}</span>
          <select
            value=""
            onChange={(e) => {
              const p = PRESETS.find((x) => x.id === e.target.value);
              if (!p) return;
              openPreset(p.label, fillProducts(p.make(), specs));
            }}
            disabled={!specs}
            data-testid="draw-preset"
          >
            <option value="">{specs ? t('예시로 시작…') : t('정격 불러오는 중…')}</option>
            {PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        {managing && (
          <DiagramManager
            onClose={(n) => {
              setManaging(false);
              if (n) announce(t('단선도 {n}개를 지웠습니다', { n }));
            }}
          />
        )}
        <button
          type="button"
          className="btn btn--secondary btn--sm drw-opt"
          onClick={() => {
            if (window.confirm(t("'{name}' 단선도를 지울까요? 이 브라우저에서 없어지며 되돌릴 수 없습니다.", { name: d.name }))) {
              st.remove(d.id);
              announce(t('단선도를 지웠습니다'));
            }
          }}
          data-testid="draw-delete"
        >
          {t('지우기')}
        </button>
        <span className="drw-bar__sep" aria-hidden="true" />
        {simEnabled && (
        <button
          type="button"
          className={`btn btn--sm ${simOn ? 'btn--primary drw-sim-on' : 'btn--secondary'}`}
          aria-pressed={simOn}
          onClick={() => {
            setSimOn((v) => !v);
            setSimOpen(new Set());
            setSimFault(new Set());
            setSel(null);
            announce(simOn ? t('사고 시뮬레이션 끝') : t('사고 시뮬레이션 — 상자를 누르면 사고, 차단기·반은 열고 닫기'));
          }}
          title={t('내 단선도에서 사고 시뮬레이션 — 상자를 누르면 사고, 차단기·반(주 차단기)은 열고 닫기')}
          data-testid="draw-sim"
        >
          ⚠ {t('사고 시뮬레이션')}
        </button>
        )}
        <button type="button" className="btn btn--secondary btn--sm" onClick={st.undo} disabled={!st.past.length} title={st.past.length ? 'Ctrl+Z' : t('되돌릴 작업이 없습니다')} aria-label={t('되돌리기')} data-testid="draw-undo">
          ↶ <span className="m-hide">{t('되돌리기')}</span>
        </button>
        <button type="button" className="btn btn--secondary btn--sm" onClick={st.redo} disabled={!st.future.length} title={st.future.length ? 'Ctrl+Shift+Z' : t('다시 할 작업이 없습니다')} aria-label={t('다시')} data-testid="draw-redo">
          ↷ <span className="m-hide">{t('다시')}</span>
        </button>
        <button type="button" className="btn btn--secondary btn--sm drw-opt" onClick={() => commit(fillProducts(d, specs), t('비어 있는 제품을 정격이 맞는 자사 제품으로 채웠습니다'))} disabled={!specs} data-testid="draw-fill">
          {specs ? t('제품 채우기') : t('정격 불러오는 중…')}
        </button>
        <span className="drw-bar__zoom drw-opt" role="group" aria-label={t('확대·축소')}>
          <button type="button" onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.1).toFixed(1)))} aria-label={t('축소')} data-testid="draw-zoom-out">
            −
          </button>
          <span aria-live="polite">{Math.round(zoom * 100)}%</span>
          <button type="button" onClick={() => setZoom((z) => Math.min(1.5, +(z + 0.1).toFixed(1)))} aria-label={t('확대')} data-testid="draw-zoom-in">
            ＋
          </button>
          <button type="button" className="drw-bar__fit" onClick={fitView} data-testid="draw-fit">
            {t('화면 맞추기')}
          </button>
        </span>
      </div>
      {/* 파일·내보내기는 메뉴로 묶음 — 처음 화면에 꺼진 버튼이 줄줄이 보이지 않게 (2026-12-03 IA 검토). 꺼진 항목은 이유를 title 로 */}
      <div className="drw-bar drw-bar--out" role="toolbar" aria-label={t('파일·내보내기·검토')} ref={menusRef}>
        <details className="drw-menu drw-opt" data-testid="draw-menu-file">
          <summary className="btn btn--secondary btn--sm">{t('파일')}</summary>
          <div className="drw-menu__list" role="group" aria-label={t('파일')}>
            <button
              type="button"
              className="drw-menu__item"
              onClick={() => {
                closeMenus();
                downloadText(`${fileBase}.json`, diagramFile(d), 'application/json;charset=utf-8');
                announce(t('단선도 파일(.json)을 저장했습니다'));
              }}
              disabled={!d.nodes.length}
              title={emptyReason}
              data-testid="draw-save-file"
            >
              {t('파일 저장')}
            </button>
            <label className="drw-menu__item drw-file">
              {t('파일 불러오기')}
              <input
                type="file"
                accept=".json,application/json"
                className="visually-hidden"
                onChange={async (e) => {
                  closeMenus();
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (!f) return;
                  const loaded = f.size < 5_000_000 ? readDiagramFile(await f.text()) : null;
                  if (loaded) {
                    useDrawStore.getState().create(loaded);
                    setNote({ kind: 'file' });
                    announce(t('단선도 파일을 불러왔습니다'));
                  } else setNote({ kind: 'badfile' });
                }}
                data-testid="draw-load-file"
              />
            </label>
            <button type="button" className="drw-menu__item" onClick={() => (closeMenus(), void copyShare())} disabled={!d.nodes.length} title={emptyReason} data-testid="draw-share">
              {t('공유 링크 복사')}
            </button>
            <button type="button" className="drw-menu__item" onClick={() => (closeMenus(), st.duplicate(), announce(t('단선도를 복제했습니다')))} data-testid="draw-dup">
              {t('복제')}
            </button>
            <button type="button" className="drw-menu__item" onClick={() => (closeMenus(), setManaging(true))} disabled={st.order.length < 2} title={st.order.length < 2 ? t('단선도가 2개 이상일 때 쓸 수 있습니다') : t('쌓인 단선도를 한 번에 골라 지우기')} data-testid="draw-manage">
              {t('목록 정리')}
            </button>
          </div>
        </details>
        <details className="drw-menu drw-opt" data-testid="draw-menu-export">
          <summary className="btn btn--secondary btn--sm">{t('내보내기')}</summary>
          <div className="drw-menu__list" role="group" aria-label={t('내보내기')}>
            <button type="button" className="drw-menu__item" onClick={() => (closeMenus(), void downloadPng())} disabled={!d.nodes.length} title={emptyReason} data-testid="draw-png">
              {t('그림 PNG')}
            </button>
            <button type="button" className="drw-menu__item" onClick={() => (closeMenus(), void downloadSvg())} disabled={!d.nodes.length} title={emptyReason} data-testid="draw-svg">
              {t('그림 SVG')}
            </button>
            <button type="button" className="drw-menu__item" onClick={() => (closeMenus(), void printDiagram())} disabled={!d.nodes.length} title={emptyReason} data-testid="draw-print">
              {t('단선도 인쇄')}
            </button>
          </div>
        </details>
        <span className="drw-bar__sep" aria-hidden="true" />
        <span className="drw-bar__group" role="group" aria-label={t('검토')}>
          <button type="button" className="btn btn--primary btn--sm" onClick={() => startTransition(() => setShowReview(true))} disabled={!d.nodes.length} title={emptyReason} data-testid="draw-review">
            {t('검토하기')}
          </button>
          <button type="button" className="btn btn--secondary btn--sm" aria-expanded={showBom} onClick={() => setShowBom((v) => !v)} data-testid="draw-bom-top">
            {t('제품 목록')}
          </button>
        </span>
        {/* 휴대폰: 자주 쓰는 버튼만 보이고 나머지는 더보기로 (2026-12-08 사용자: "모바일은 좀 심플하게") */}
        <button type="button" className="btn btn--secondary btn--sm m-only" aria-expanded={moreTools} onClick={() => setMoreTools((v) => !v)} data-testid="draw-more">
          {moreTools ? t('접기') : t('더보기')}
        </button>
      </div>
      </div>
      {note && (
        <div className={`bld-share-note${note.kind === 'bad' ? ' is-bad' : ''}`} role="status" data-testid="draw-share-note">
          {note.kind === 'loaded' && <span>{t('공유받은 단선도를 내 목록에 사본으로 추가했습니다. 원래 단선도들은 그대로 있습니다.')}</span>}
          {note.kind === 'bad' && <span>{t('공유 링크를 읽을 수 없습니다. 링크가 잘렸는지 확인하세요.')}</span>}
          {note.kind === 'file' && <span>{t('단선도 파일을 불러와 목록에 추가했습니다.')}</span>}
          {note.kind === 'deduped' && <span data-testid="draw-deduped">{t('이름과 내용이 완전히 같은 단선도 {n}개를 정리했습니다 (같은 것 하나씩은 남김, 고친 단선도는 그대로).', { n: note.url ?? '' })}</span>}
          {note.kind === 'deleted' && (
            <span>
              {t("'{name}'을(를) 지웠습니다.", { name: note.url ?? '' })}{' '}
              <button type="button" className="drw-undo-link" onClick={() => (st.undo(), setNote(null))} data-testid="draw-undo-delete">
                {t('되돌리기')}
              </button>
            </span>
          )}
          {note.kind === 'badfile' && <span>{t('단선도 파일이 아니거나 더 새 버전에서 저장한 파일이라 읽을 수 없습니다.')}</span>}
          {note.kind === 'copied' && <span>{t('공유 링크를 복사했습니다. 받는 사람이 열면 이 단선도가 사본으로 추가됩니다.')}</span>}
          {note.kind === 'manual' && (
            <label>
              {t('복사가 막혀 있습니다. 아래 링크를 직접 복사하세요.')}
              <input readOnly value={note.url} onFocus={(e) => e.currentTarget.select()} data-testid="draw-share-url" />
            </label>
          )}
          <button type="button" className="bld-share-note__x" onClick={() => setNote(null)} aria-label={t('알림 닫기')}>
            ×
          </button>
        </div>
      )}

      {saveError && (
        <p className="bld-share-note is-bad" role="alert" data-testid="draw-save-error">
          {t("이 브라우저에 저장하지 못했습니다(저장 공간 부족 등). 지금 단선도는 '파일 저장'으로 따로 보관하세요.")}
        </p>
      )}
      {connectFrom && (
        <p className="drw-connecting" role="status" data-testid="draw-connecting">
          {t("'{name}'에서 이을 상자를 누르세요.", { name: nodeTitle(d.nodes.find((n) => n.id === connectFrom)!) })}
          {guide && guide.from === connectFrom && (
            <span className="drw-connecting__guide" data-testid="draw-connecting-guide">
              {' '}
              {t('파란 점선 상자 {n}개에 이을 수 있습니다{more}.', {
                n: guide.ok.length,
                more: guide.blocked.length > 0 ? t(' · 흐린 상자 {n}개는 전압 등이 맞지 않아 이을 수 없음', { n: guide.blocked.length }) : '',
              })}
            </span>
          )}{' '}
          <button type="button" className="drw-done" onClick={() => (setConnectFrom(null), announce(t('연결을 마쳤습니다')))} data-testid="draw-connect-done">
            {t('연결 완료 (Esc)')}
          </button>
        </p>
      )}

      <div className="drw-grid">
        <Palette onPick={pickPalette} />

        <div
          ref={wrapRef}
          className={`drw-wrap${simOn ? ' drw-wrap--sim' : ''}`}
          onDragOver={(e) => e.dataTransfer.types.includes(DRAG_TYPE) && e.preventDefault()}
          onDrop={onCanvasDrop}
          data-testid="draw-canvas-wrap"
        >
          {simResult && (
            <div className="drw-simbar" role="status" aria-live="polite" data-testid="draw-sim-bar">
              {!simOpen.size && !simFault.size ? (
                <span>{t('상자를 누르면 그 자리에 사고가 납니다 — 전원 쪽 가장 가까운 차단기(반은 주 차단기)가 동작합니다. 차단기·반을 누르면 열고 닫습니다.')}</span>
              ) : (
                <>
                  <b className="drw-simbar__dead">{t('정전')} {simResult.dead.filter((id) => d.nodes.some((n) => n.id === id && n.kind !== 'bus')).length}</b>
                  <b className="drw-simbar__backup">{t('비상 공급')} {simResult.backup.length}</b>
                  {simResult.tripped.length > 0 && <span>{t('트립')}: {simResult.tripped.map((id) => nodeTitle(d.nodes.find((n) => n.id === id)!)).join(', ')}</span>}
                  {simResult.transferred.length > 0 && <span>{t('절체')}: {simResult.transferred.map((id) => nodeTitle(d.nodes.find((n) => n.id === id)!)).join(', ')}</span>}
                  <button type="button" className="btn btn--secondary btn--sm" onClick={() => (setSimOpen(new Set()), setSimFault(new Set()))} data-testid="draw-sim-reset">
                    {t('처음으로')}
                  </button>
                </>
              )}
            </div>
          )}
          <div
            ref={canvasRef}
            className="drw-canvas"
            style={{ width: CANVAS_W * zoom, height: CANVAS_H * zoom }}
            onPointerDown={(e) => {
              if (e.target === e.currentTarget) setSel(null);
            }}
            role="region"
            aria-label={t('{name} 캔버스 — 상자 {n}개, 선 {m}개', { name: d.name, n: d.nodes.length, m: d.edges.length })}
            data-testid="draw-canvas"
          >
            <div className="drw-canvas__inner" style={{ transform: `scale(${zoom})`, width: CANVAS_W, height: CANVAS_H }}>
              <svg className="drw-edges" width={CANVAS_W} height={CANVAS_H} aria-hidden="true">
                <defs>
                  {/* 선 끝 화살표 — 전력 흐름 방향과 아래 상자에 붙는 자리 (2026-12-01) */}
                  <marker id="drw-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                    <path d="M0,0 L10,5 L0,10 z" className="drw-arrow" />
                  </marker>
                  <marker id="drw-arrow-on" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                    <path d="M0,0 L10,5 L0,10 z" className="drw-arrow drw-arrow--on" />
                  </marker>
                </defs>
                {d.edges.map((e) => {
                  const a = nodeById.get(e.from);
                  const b = nodeById.get(e.to);
                  if (!a || !b) return null;
                  const path = edgePath(a, b, { ...e, ...slots.get(e.id) });
                  const sev = edgeIssues.get(e.id);
                  return (
                    <g key={e.id} className={`drw-edge${sev ? ` drw-edge--${sev}` : ''}${sel?.type === 'edge' && sel.id === e.id ? ' is-selected' : ''}${sel?.type === 'node' && (e.from === sel.id || e.to === sel.id) ? ' is-linked' : ''}${simResult?.edges.get(e.id) === 'dead' ? ' drw-edge--simdead' : simResult?.edges.get(e.id) === 'backup' ? ' drw-edge--simbackup' : ''}`} data-testid={`draw-edge-${e.id}`}>
                      <path d={path} className="drw-edge__hit" onPointerDown={(ev) => (ev.stopPropagation(), setSel({ type: 'edge', id: e.id }))} />
                      <title>{`${nodeTitle(a)} → ${nodeTitle(b)}`}</title>
                      <path d={path} className="drw-edge__line" markerEnd={sel?.type === 'node' && (e.from === sel.id || e.to === sel.id) ? 'url(#drw-arrow-on)' : 'url(#drw-arrow)'} />
                    </g>
                  );
                })}
                {wire && (() => {
                  const a = d.nodes.find((n) => n.id === wire.from);
                  if (!a) return null;
                  const s = portPoint(a);
                  return <path ref={wirePathRef} className="drw-wire" d={`M${s.x},${s.y} L${s.x},${s.y}`} />;
                })()}
              </svg>
              {d.nodes.map((n) => {
                const own = nodeIssues(n.id);
                return (
                  <NodeBox
                    key={n.id}
                    n={n}
                    note={notes.get(n.id)}
                    errors={countSeverity(own, 'error')}
                    warns={countSeverity(own, 'warn')}
                    selected={sel?.type === 'node' && sel.id === n.id}
                    linked={linkedIds.has(n.id)}
                    connectTarget={!!connectFrom && connectFrom !== n.id}
                    guide={guide && guide.from !== n.id ? (guideOk.has(n.id) ? 'ok' : guideBlocked.has(n.id) ? 'blocked' : undefined) : undefined}
                    guideReason={guideBlocked.get(n.id)}
                    sim={simResult?.nodes.get(n.id)}
                    ev={nodeEvents}
                  />
                );
              })}
              {/* 접점 — 선이 상자에 붙는 자리를 상자 위에 점으로 (2026-12-01: 움직여 봐야 어디 연결됐는지 보이던 문제) */}
              <svg className="drw-joints" width={CANVAS_W} height={CANVAS_H} aria-hidden="true">
                {d.edges.map((e) => {
                  const a = nodeById.get(e.from);
                  const b = nodeById.get(e.to);
                  if (!a || !b) return null;
                  const p = edgeEnds(a, b, { ...e, ...slots.get(e.id) });
                  const sev = edgeIssues.get(e.id);
                  return (
                    <g key={e.id} className={`drw-joint${sev ? ` drw-joint--${sev}` : ''}${(sel?.type === 'edge' && sel.id === e.id) || (sel?.type === 'node' && (e.from === sel.id || e.to === sel.id)) ? ' is-selected' : ''}`}>
                      <circle cx={p.x1} cy={p.y1} r={4} />
                      <circle cx={p.x2} cy={p.y2} r={4} />
                    </g>
                  );
                })}
              </svg>
              {d.nodes.length === 0 && (
                <div className="drw-empty" data-testid="draw-empty">
                  <b>{t('빈 단선도입니다')}</b>
                  <span className="m-hide">{t('왼쪽 목록에서 전원·모선·반·기기를 끌어다 놓거나 누르세요.')}</span>
                  {/* 휴대폰은 목록이 그림 아래에 있음 (페르소나 검토 2026-12-08) */}
                  <span className="m-only">{t('아래 목록에서 전원·모선·반·기기를 눌러 넣으세요.')}</span>
                  <span>
                    {t('처음이면 위')} <b>{t('예시로 시작…')}</b>
                    {t('에서 수전설비·데이터센터·전체 계통을 골라 보세요.')}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>

        {selNode && (
          <div className="drw-mobilebar" data-testid="draw-mobilebar">
            <b>{nodeTitle(selNode)}</b>
            {!(selNode.kind === 'equipment' && isOffLine(selNode.eq)) && (
              <button type="button" onClick={() => (setConnectFrom(selNode.id), announce(t('이을 상자를 누르세요')))}>
                {t('연결하기')}
              </button>
            )}
            <button type="button" onClick={() => (commit(removeNode(d, selNode.id), t("'{name}'을(를) 지웠습니다", { name: nodeTitle(selNode) })), setNote({ kind: 'deleted', url: nodeTitle(selNode) }))}>
              {t('지우기')}
            </button>
            <button type="button" onClick={() => document.querySelector('.drw-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
              {t('자세히')} ↓
            </button>
          </div>
        )}

        <Inspector
          d={d}
          node={selNode}
          edge={selEdge}
          issues={issues}
          specs={specs}
          onCommit={commit}
          onApply={apply}
          onSelect={setSel}
          onConnect={(id) => (setConnectFrom(id), announce(t('이을 상자를 누르세요')))}
          onOpenPanel={openPanel}
          onDone={() => (setConnectFrom(null), setSel(null), announce(t('편집을 마쳤습니다')))}
          guide={guide}
        />
      </div>

      <div className="bld-summary drw-summary" role="status" data-testid="draw-summary">
        <span>
          {t('상자')} <b>{summary.nodes}</b>
        </span>
        <span>
          {t('선')} <b>{summary.edges}</b>
        </span>
        <span className={summary.attention ? 'is-warn' : undefined}>
          {t('확인할 점')} <b>{summary.attention}</b>
        </span>
        {/* 고객 보기에서는 라인업 밖 품목 수를 보이지 않음 (2026-12-03 영업 검토) */}
        {!customerView && (
          <span>
            {t('자사 보유 아님')} <b>{summary.notOwned}</b>
          </span>
        )}
        <button type="button" className="bld-summary__btn" aria-expanded={showBom} onClick={() => setShowBom((v) => !v)} data-testid="draw-bom-toggle">
          {t('제품 목록')} {showBom ? `${t('접기')} ▴` : `${t('보기')} ▾`}
        </button>
      </div>
      {showBom && <Bom d={d} specs={specs} onCsv={exportCsv} />}
      {review && (
        <ReviewPanel
          review={review}
          onClose={closeReview}
          onApply={apply}
          onGo={(id) => (setShowReview(false), setSel({ type: 'node', id }))}
          onPrint={printReview}
        />
      )}
      {panelOpen && d.nodes.some((x) => x.id === panelOpen && x.kind === 'panel') && (
        <PanelEditor d={d} n={d.nodes.find((x) => x.id === panelOpen)!} specs={specs} issues={issues} onCommit={commit} onApply={apply} onClose={closePanel} />
      )}
    </div>
  );
}

/**
 * 단선도 이름 — 입력하는 동안은 이 칸만 다시 그림, 저장은 칸을 떠날 때·Enter (성능 2026-12-03: 한 글자마다 편집기 전체를 다시 그리던 문제)
 */
const NameField = memo(function NameField({ name, onRename }: { name: string; onRename: (name: string) => void }) {
  const [v, setV] = useState(name);
  useEffect(() => setV(name), [name]);
  return (
    <label className="drw-bar__name">
      <span className="visually-hidden">{t('단선도 이름')}</span>
      <input value={v} maxLength={40} onChange={(e) => setV(e.target.value)} onBlur={() => v !== name && onRename(v)} onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()} data-testid="draw-name" />
    </label>
  );
});

/* ── 상자 ── */
/** 상자 이벤트 — DrawEditor 가 한 번 만든 같은 객체를 모든 상자에 넘김 */
interface NodeEvents {
  pointerDown: (e: RPointerEvent, n: DNode) => void;
  pointerMove: (e: RPointerEvent) => void;
  pointerUp: (n: DNode) => void;
  keyDown: (e: React.KeyboardEvent, n: DNode) => void;
  click: (e: React.MouseEvent, n: DNode) => void;
  doubleClick: (n: DNode) => void;
  portDown: (e: RPointerEvent, n: DNode) => void;
  portMove: (e: RPointerEvent) => void;
  portUp: (e: RPointerEvent) => void;
  resizeDown: (e: RPointerEvent, n: DNode) => void;
  resizeMove: (e: RPointerEvent) => void;
  resizeUp: () => void;
}

const countSeverity = (list: DIssue[], sev: DIssue['severity']) => {
  let c = 0;
  for (const i of list) if (i.severity === sev) c++;
  return c;
};

interface NodeBoxProps {
  n: DNode;
  note?: string;
  /** 사고 시뮬레이션 상태 */
  sim?: SimNodeState;
  /** 이 상자의 오류·주의 수 (배지·테두리) */
  errors: number;
  warns: number;
  selected: boolean;
  /** 고른 상자와 선으로 이어진 상자 */
  linked?: boolean;
  connectTarget: boolean;
  /** 연결 안내: 이을 수 있음 / 없음 */
  guide?: 'ok' | 'blocked';
  guideReason?: string;
  ev: NodeEvents;
}

/** 상자 — props 가 같으면 다시 그리지 않음 (끌어 옮기는 상자만 다시 그림) */
const NodeBox = memo(function NodeBox({ n, note, sim, errors, warns, selected, linked, connectTarget, guide, guideReason, ev }: NodeBoxProps) {
  const s = nodeSize(n);
  const state = errors ? 'error' : warns ? 'warn' : 'ok';
  const title = nodeTitle(n);
  const p = n.product ? getData().productById.get(n.product) : undefined;
  const e = n.eq ? eqById(n.eq) : undefined;
  const pt = n.kind === 'panel' ? panelTypeById(n.eq) : undefined;
  const sub =
    n.kind === 'bus' || n.kind === 'source'
      ? voltageLabel(n.v)
      : isTransformer(n.eq)
        ? `${voltageLabel(n.hv)} → ${voltageLabel(n.lv)} · ${n.kVA ?? '-'}kVA`
        : n.kind === 'equipment' && isOffLine(n.eq)
          ? t('신호·감시')
          : voltageLabel(n.v);
  const img = p ? productImageUrl(p.id, true) : undefined;
  const itemSummary = (n.items ?? []).map((i) => `${eqById(i.eq)?.abbr ?? eqName(i.eq)}${i.qty && i.qty > 1 ? `×${i.qty}` : ''}`);
  return (
    <div
      className={`drw-node drw-node--${n.kind} drw-node--${state}${selected ? ' is-selected' : ''}${linked ? ' is-linked' : ''}${connectTarget && guide !== 'blocked' ? ' is-target' : ''}${guide ? ` is-guide-${guide}` : ''}`}
      data-guide={guide}
      style={{ left: n.x, top: n.y, width: s.w, height: s.h }}
      data-sim={sim && sim !== 'normal' ? sim : undefined}
      data-sim-label={sim && SIM_LABEL[sim] ? t(SIM_LABEL[sim]!) : undefined}
    >
      <button
        type="button"
        className="drw-node__body"
        data-node={n.id}
        title={[title, sub, p?.name, note, guide === 'blocked' && guideReason ? `${t('이을 수 없음')}: ${guideReason}` : guide === 'ok' ? t('이을 수 있음') : ''].filter(Boolean).join(' · ')}
        aria-pressed={selected}
        onPointerDown={(e) => ev.pointerDown(e, n)}
        onPointerMove={ev.pointerMove}
        onPointerUp={() => ev.pointerUp(n)}
        onKeyDown={(e) => ev.keyDown(e, n)}
        onClick={(e) => ev.click(e, n)}
        onDoubleClick={() => ev.doubleClick(n)}
        data-testid={`draw-node-${n.id}`}
        data-kind={n.kind}
        data-eq={n.eq}
        data-state={state}
      >
        {n.kind === 'bus' ? (
          <span className="drw-node__buslabel">{title}</span>
        ) : n.kind === 'source' ? (
          <>
            <span className="drw-node__icon" aria-hidden="true">
              ⚡
            </span>
            <span className="drw-node__title">{title}</span>
            <span className="drw-node__sub">{sub}</span>
          </>
        ) : n.kind === 'panel' ? (
          <>
            <span className="drw-node__head">
              <b>{title}</b>
              <small>{sub}</small>
            </span>
            <span className="drw-node__items">{itemSummary.length ? itemSummary.slice(0, 8).join(' · ') + (itemSummary.length > 8 ? ' …' : '') : t('안이 비어 있음')}</span>
            <span className="drw-node__product">{note ?? (p ? p.name : pt?.label)}</span>
          </>
        ) : (
          <>
            <span className="drw-node__pic" aria-hidden="true">
              {img ? <img src={img} alt="" loading="lazy" draggable={false} /> : e ? <CoverageBadge coverage={e.coverage} variant="icon" /> : null}
            </span>
            <span className="drw-node__title">
              {e ? eqLabel({ name: n.label ? labelText(n.label) : e.name, abbr: e.abbr }) : n.label && labelText(n.label)}
              {n.qty && n.qty > 1 ? <span className="drw-node__qty"> ×{n.qty}</span> : null}
            </span>
            <span className="drw-node__sub">{sub}</span>
            <span className="drw-node__product">{note ?? p?.name ?? (e && e.coverage !== 'owned' && e.coverage !== 'partial' ? e.coverage === 'affiliate' ? COVERAGE_LABELS.affiliate : t(e.coverage === 'sourced' ? '자사 제품 없음@@sourced' : '자사 제품 없음') : '')}</span>
          </>
        )}
        {n.kind === 'bus' && <span className="visually-hidden">, {sub}</span>}
        {errors + warns > 0 && <span className="visually-hidden">, {t('확인할 점 {n}개', { n: errors + warns })}</span>}
      </button>
      {/* 버튼은 내용을 잘라내므로(overflow) 배지는 버튼 밖, 상자 모서리에 (2026-12-01 오른쪽 위 잘림) */}
      {(errors > 0 || warns > 0) && (
        <span className={`drw-node__badge drw-node__badge--${errors ? 'error' : 'warn'}`} aria-hidden="true">
          {errors ? '⛔' : '⚠'} {errors + warns}
        </span>
      )}
      {!(n.kind === 'equipment' && isOffLine(n.eq)) && (
        <span className="drw-port" title={t('끌어서 다른 상자에 놓으면 선이 이어집니다')} onPointerDown={(e) => ev.portDown(e, n)} onPointerMove={ev.portMove} onPointerUp={ev.portUp} data-testid={`draw-port-${n.id}`} aria-hidden="true" />
      )}
      {selected && (
        <span
          className={`drw-resize${n.kind === 'bus' ? ' drw-resize--bus' : ''}`}
          title={t('끌어서 상자 크기 조정')}
          onPointerDown={(e) => ev.resizeDown(e, n)}
          onPointerMove={ev.resizeMove}
          onPointerUp={ev.resizeUp}
          data-testid={`draw-resize-${n.id}`}
          aria-hidden="true"
        />
      )}
    </div>
  );
});

/* ── 왼쪽 목록 ── */
const Palette = memo(function Palette({ onPick }: { onPick: (code: string) => void }) {
  const [q, setQ] = useState('');
  const groups = useMemo(() => {
    const all = [...getData().equipmentTypeById.values()].filter((e) => !PALETTE_SKIP.has(e.id) && e.coverage !== undefined);
    const match = (s: string) => !q || s.toLowerCase().includes(q.toLowerCase());
    const rank = (c: string) => COVERAGE_ORDER.indexOf(c as never);
    return LAYER_ORDER.map((layer) => ({
      layer,
      items: all.filter((e) => e.layer === layer && match(`${e.abbr ?? ''} ${e.name}`)).sort((a, b) => rank(a.coverage) - rank(b.coverage)),
    })).filter((g) => g.items.length);
  }, [q]);
  const item = (code: string, label: string, extra?: React.ReactNode) => (
    <li key={code}>
      <button
        type="button"
        className="drw-pal-item"
        draggable
        onDragStart={(ev) => {
          ev.dataTransfer.setData(DRAG_TYPE, code);
          ev.dataTransfer.effectAllowed = 'copy';
        }}
        onClick={() => onPick(code)}
        data-testid={`draw-pal-${code.replace(':', '-')}`}
      >
        {extra}
        <span title={label}>{label}</span>
      </button>
    </li>
  );
  return (
    <aside className="drw-palette" aria-label={t('상자 목록')}>
      <h2 className="drw-palette__title">{t('상자 목록')}</h2>
      <p className="drw-palette__hint">{t('캔버스로 끌어 놓거나 누르세요. 상자를 고른 채 누르면 그 아래에 이어 붙습니다.')}</p>
      <h3 className="drw-palette__h">{t('기본')}</h3>
      <ul className="drw-palette__list">
        {item('source:', t('전원 (한전 수전)'), <span className="drw-pal-ico" aria-hidden="true">⚡</span>)}
        {item('bus:', t('모선'), <span className="drw-pal-ico" aria-hidden="true">━</span>)}
      </ul>
      <h3 className="drw-palette__h">{t('반 (안에 제품 구성)')}</h3>
      <ul className="drw-palette__list">{PANEL_TYPES.map((p) => item(`panel:${p.id}`, p.label, <span className="drw-pal-ico" aria-hidden="true">▤</span>))}</ul>
      <label className="visually-hidden" htmlFor="drw-pal-q">
        {t('기기 검색')}
      </label>
      <input id="drw-pal-q" className="drw-palette__search" type="search" placeholder={t('기기 검색 (예: VCB, 변압기)')} value={q} onChange={(e) => setQ(e.target.value)} />
      {groups.map((g) => (
        <section key={g.layer}>
          <h3 className="drw-palette__h">{t(LAYER_LABELS[g.layer])}</h3>
          <ul className="drw-palette__list">{g.items.map((e) => item(`equipment:${e.id}`, eqLabel(e), <CoverageBadge coverage={e.coverage} variant="icon" />))}</ul>
        </section>
      ))}
    </aside>
  );
});

/* ── 오른쪽 패널 ── */
interface InspectorProps {
  d: Diagram;
  node?: DNode;
  edge?: DEdge;
  issues: DIssue[];
  specs?: SpecsMap;
  onCommit: (d: Diagram, say?: string) => void;
  onApply: (f: DFix, say?: string) => void;
  onSelect: (s: Sel) => void;
  onConnect: (id: string) => void;
  onOpenPanel: (id: string) => void;
  /** 편집 끝 (고른 것 풀기) */
  onDone: () => void;
  /** 고른 상자의 연결 안내 */
  guide?: ConnectionGuide | null;
}

const NO_ISSUES: DIssue[] = [];

function fitNote(productId: string, v: VoltageId | undefined, specs?: SpecsMap): { ok: boolean | null; text: string } {
  if (!specs) return { ok: null, text: t('정격 불러오는 중') };
  const s = specs.get(productId);
  if (!s) return { ok: null, text: t('정격 정보 없음') };
  if (isInstrumentProduct(productId)) return { ok: true, text: t('PT·CT로 연결') };
  const vo = voltageOf(v);
  const kv = maxOf(productRatings(s).kV);
  if (!vo || vo.dc || kv === undefined) return { ok: true, text: t('정격 정보 있음') };
  return kv >= vo.kV * 0.95 ? { ok: true, text: t('전압 맞음') } : { ok: false, text: t('최대 {kv}kV — 안 맞음', { kv }) };
}

function Inspector({ d, node, edge, issues, specs, onCommit, onApply, onSelect, onConnect, onOpenPanel, onDone, guide }: InspectorProps) {
  if (edge) {
    const a = d.nodes.find((n) => n.id === edge.from);
    const b = d.nodes.find((n) => n.id === edge.to);
    const list = issues.filter((i) => i.edge === edge.id);
    return (
      <aside className="drw-panel" aria-label={t('선')} data-testid="draw-panel">
        <h2 className="drw-panel__title">{t('선')}</h2>
        <p className="drw-panel__meta">
          {a ? nodeTitle(a) : '?'} → {b ? nodeTitle(b) : '?'}
        </p>
        {a?.kind === 'panel' || (a?.kind === 'bus' && b?.kind === 'panel') || edge.cable ? (
          <EdgeFeeder d={d} edge={edge} specs={specs} onCommit={onCommit} />
        ) : (
          <p className="drw-panel__note">{t('반에서 다른 반으로 가는 선(피더)이면 전선 굵기·길이를 넣어 아래 반의 단락전류를 계산할 수 있습니다.')}</p>
        )}
        {list.length > 0 && <IssueList issues={list} onApply={onApply} />}
        <div className="drw-panel__actions">
          <button type="button" className="btn btn--secondary btn--sm" onClick={() => onCommit(reverseEdge(d, edge.id), t('선 방향을 바꿨습니다'))}>
            {t('방향 바꾸기')}
          </button>
          <button type="button" className="btn btn--secondary btn--sm" onClick={() => onCommit(removeEdge(d, edge.id), t('선을 지웠습니다'))} data-testid="draw-edge-delete">
            {t('선 지우기')}
          </button>
        </div>
      </aside>
    );
  }
  if (!node) {
    const list = issues.filter((i) => i.severity !== 'info');
    return (
      <aside className="drw-panel" aria-label={t('확인할 점')} data-testid="draw-panel">
        <h2 className="drw-panel__title">
          {t('확인할 점')} {list.length}
        </h2>
        {d.nodes.length === 0 ? (
          <p className="drw-panel__ok">{t('상자를 놓으면 연결·전압·반 구성·정격을 확인해 알려 줍니다.')}</p>
        ) : list.length === 0 ? (
          <p className="drw-panel__ok">{t('지금 단선도에서 규칙에 걸리는 곳이 없습니다. 상자를 누르면 제품과 반 안 구성을 고를 수 있습니다.')}</p>
        ) : (
          <IssueList issues={list} onApply={onApply} onGo={(id) => onSelect({ type: 'node', id })} />
        )}
      </aside>
    );
  }
  const n = node;
  const title = nodeTitle(n);
  const list = issues.filter((i) => i.node === n.id && !i.item);
  const conns = d.edges.filter((e) => e.from === n.id || e.to === n.id);
  const set = (patch: Partial<DNode>, say?: string) => onCommit(updateNode(d, n.id, patch), say);
  const tr = n.kind === 'equipment' && isTransformer(n.eq);
  const offline = n.kind === 'equipment' && isOffLine(n.eq);
  const products = n.eq && n.kind !== 'bus' && n.kind !== 'source' ? candidateProducts(n.eq) : [];
  const pt = n.kind === 'panel' ? panelTypeById(n.eq) : undefined;
  const e = n.eq ? eqById(n.eq) : undefined;
  return (
    <aside className="drw-panel" aria-label={t('{name} 상자', { name: title })} data-testid="draw-panel">
      <div className="drw-panel__top">
        <h2 className="drw-panel__title">{title}</h2>
        <button type="button" className="drw-done" onClick={onDone} data-testid="draw-edit-done" title={t('편집 끝내기 (Esc)')}>
          {t('완료')}
        </button>
      </div>
      <p className="drw-panel__meta">
        {n.kind === 'panel' ? pt?.hint : n.kind === 'bus' ? t('여러 선이 붙는 모선') : n.kind === 'source' ? t('전원 — 단선도의 시작점') : e ? `${t(LAYER_LABELS[e.layer])} · ${e.voltage}` : ''}
      </p>
      {e && n.kind === 'equipment' && <CoverageBadge coverage={e.coverage} />}

      <label className="drw-field">
        {t('이름')}
        <input value={n.label ?? ''} placeholder={title} maxLength={30} onChange={(ev) => set({ label: ev.target.value || undefined })} data-testid="draw-label" />
      </label>

      {tr ? (
        <div className="drw-fields">
          <label className="drw-field">
            {t('1차 전압')}
            <VoltageSelect value={n.hv} onChange={(v) => set({ hv: v })} testId="draw-hv" />
          </label>
          <label className="drw-field">
            {t('2차 전압')}
            <VoltageSelect value={n.lv} onChange={(v) => set({ lv: v })} testId="draw-lv" />
          </label>
          <label className="drw-field">
            {t('용량 (kVA)')}
            <input type="number" min={10} step={50} value={n.kVA ?? ''} onChange={(ev) => set({ kVA: Math.max(1, Number(ev.target.value) || 0) })} data-testid="draw-kva" />
          </label>
          <label className="drw-field">
            %Z
            <input type="number" min={1} max={20} step={0.5} value={n.pctZ ?? 6} onChange={(ev) => set({ pctZ: Math.max(0.5, Number(ev.target.value) || 0) })} />
          </label>
        </div>
      ) : !offline ? (
        <label className="drw-field">
          {t('전압')}
          <VoltageSelect value={n.v} onChange={(v) => set({ v })} testId="draw-voltage" />
        </label>
      ) : (
        <p className="drw-panel__note">{t('계전기·계측기·감시 기기는 PT·CT나 통신으로 연결되므로 선을 잇지 않아도 됩니다.')}</p>
      )}

      {n.kind === 'bus' ? (
        <label className="drw-field">
          {t('모선 길이 (px)')}
          <input type="number" min={160} max={2000} step={20} value={n.w ?? 420} onChange={(ev) => set({ w: Math.min(2000, Math.max(160, Number(ev.target.value) || 420)) })} data-testid="draw-bus-w" />
        </label>
      ) : (
        <div className="drw-fields drw-size" role="group" aria-label={t('상자 크기')}>
          <label className="drw-field">
            {t('너비 (px)')}
            <input type="number" min={SIZE_MIN.w} max={SIZE_MAX.w} step={20} value={nodeSize(n).w} onChange={(ev) => set({ w: Math.min(SIZE_MAX.w, Math.max(SIZE_MIN.w, Number(ev.target.value) || defaultSize(n.kind).w)) })} data-testid="draw-w" />
          </label>
          <label className="drw-field">
            {t('높이 (px)')}
            <input type="number" min={SIZE_MIN.h} max={SIZE_MAX.h} step={20} value={nodeSize(n).h} onChange={(ev) => set({ h: Math.min(SIZE_MAX.h, Math.max(SIZE_MIN.h, Number(ev.target.value) || defaultSize(n.kind).h)) })} data-testid="draw-h" />
          </label>
          {(n.w || n.h) && (
            <button type="button" className="drw-size__reset" onClick={() => set({ w: undefined, h: undefined }, t('상자 크기를 기본으로 되돌렸습니다'))} data-testid="draw-size-reset">
              {t('기본 크기')}
            </button>
          )}
        </div>
      )}

      {products.length > 0 && (
        <label className="drw-field">
          {n.kind === 'panel' ? t('반 제품 (함체)') : t('자사 제품')}
          <select value={n.product ?? ''} onChange={(ev) => set({ product: ev.target.value || undefined })} data-testid="draw-product">
            <option value="">{t('(제품 고르기)')}</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} — {fitNote(p.id, tr ? n.hv : n.v, specs).text}
              </option>
            ))}
          </select>
        </label>
      )}
      {n.product && (
        <p className="drw-panel__link">
          <Link to={`/product/${encodeURIComponent(n.product)}`}>{t('제품 상세 보기')} →</Link>
        </p>
      )}
      {n.kind === 'equipment' && n.eq && (
        <QtyField value={n.qty ?? 1} onChange={(q) => set({ qty: q > 1 ? q : undefined })} testId="draw-qty" />
      )}
      {n.kind === 'equipment' && n.eq && !tr && !offline && (
        <label className="drw-field">
          {t('부하 (kW, 1대)')}
          <input type="number" min={0} step={0.1} value={n.loadKW ?? ''} placeholder={t('예: 15')} onChange={(ev) => set({ loadKW: Number(ev.target.value) > 0 ? Math.min(1_000_000, Number(ev.target.value)) : undefined })} data-testid="draw-load" />
        </label>
      )}
      {(tr || n.kind === 'panel') && (() => {
        const kw = downstreamKW(d, n.id);
        if (!kw) return null;
        const pct = tr ? transformerLoadPct(d, n) : undefined;
        return (
          <p className="drw-panel__note" data-testid="draw-downstream">
            {t('아래쪽 합산 부하 {kw}kW', { kw: kw.toLocaleString('ko-KR', { maximumFractionDigits: 1 }) })}
            {pct !== undefined ? t(' · 변압기 부하율 약 {pct}% (역률 0.9)', { pct: Math.round(pct) }) : ''}
          </p>
        );
      })()}

      {pt && <PanelItems d={d} n={n} specs={specs} issues={issues} onCommit={onCommit} onApply={onApply} onOpen={() => onOpenPanel(n.id)} />}

      <h3 className="drw-panel__h">{t('확인할 점')}</h3>
      {list.length === 0 ? <p className="drw-panel__ok">{t('이 상자에는 확인할 점이 없습니다.')}</p> : <IssueList issues={list} onApply={onApply} />}

      <h3 className="drw-panel__h">
        {t('연결')} {conns.length}
      </h3>
      {guide && guide.from === n.id && (
        <div className="drw-guide" data-testid="draw-guide">
          <p className="drw-guide__h">
            {conns.length === 0 ? `${t('아직 이어지지 않았습니다.')} ` : ''}
            {t('이을 수 있는 곳')} <b>{guide.ok.length}</b>
            {guide.blocked.length > 0 && <span className="drw-guide__muted"> · {t('이을 수 없는 곳 {n}', { n: guide.blocked.length })}</span>}
          </p>
          {guide.ok.length > 0 ? (
            <ul className="drw-guide__list">
              {guide.ok.slice(0, 6).map((tg) => {
                return (
                  <li key={tg.id}>
                    <span>{tg.title}</span>
                    <button
                      type="button"
                      onClick={() => {
                        // 아직 아무 데도 안 이어진 상자(새로 놓은 상자)는 위 상자 바로 밑 빈 자리로 옮겨 선이 곧게
                        const linked = connect(d, n.id, tg.id);
                        const ne = linked.edges[linked.edges.length - 1];
                        onCommit(conns.length === 0 && ne && ne.to === n.id ? placeBelow(linked, n.id, ne.from) : linked, t("'{a}'와 '{b}'을(를) 이었습니다", { a: title, b: tg.title }));
                      }}
                      data-testid={`draw-guide-link-${tg.id}`}
                    >
                      {t('잇기')}
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="drw-guide__muted">{t('지금 단선도에는 이 상자와 전압이 맞는 곳이 없습니다. 전압이 맞는 모선·변압기를 먼저 놓아 보세요.')}</p>
          )}
          {guide.blocked.length > 0 && (
            <p className="drw-guide__muted" data-testid="draw-guide-blocked">
              {t('예:')} {guide.blocked[0].title} — {guide.blocked[0].reason}
            </p>
          )}
        </div>
      )}
      {conns.length > 0 && (
        <ul className="drw-conns">
          {conns.map((c) => {
            const other = d.nodes.find((x) => x.id === (c.from === n.id ? c.to : c.from));
            return (
              <li key={c.id}>
                <span>
                  {c.from === n.id ? `${t('아래로')} → ` : `${t('위에서')} ← `}
                  {other ? nodeTitle(other) : '?'}
                </span>
                <button type="button" onClick={() => onCommit(removeEdge(d, c.id), t('선을 지웠습니다'))} aria-label={t('{name} 선 지우기', { name: other ? nodeTitle(other) : '' })}>
                  {t('지우기')}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <div className="drw-panel__actions">
        {!offline && (
          <button type="button" className="btn btn--secondary btn--sm" onClick={() => onConnect(n.id)} data-testid="draw-connect">
            {t('연결하기')}
          </button>
        )}
        <button type="button" className="btn btn--secondary btn--sm" onClick={() => onCommit(removeNode(d, n.id), t("'{name}'을(를) 지웠습니다", { name: title }))} data-testid="draw-node-delete">
          {t('상자 지우기')}
        </button>
        <button type="button" className="btn btn--primary btn--sm" onClick={onDone} data-testid="draw-edit-done-bottom">
          {t('완료')}
        </button>
      </div>
    </aside>
  );
}

/** 선(피더) 정보 — 보내는 회로, 전선 굵기·길이, 아래 반 예상 단락전류 */
function EdgeFeeder({ d, edge, specs, onCommit }: { d: Diagram; edge: DEdge; specs?: SpecsMap; onCommit: (d: Diagram, say?: string) => void }) {
  const a = feederSource(d, edge);
  const b = d.nodes.find((n) => n.id === edge.to);
  const set = (patch: Partial<DEdge>) => onCommit(updateEdge(d, edge.id, patch));
  const feederItems = a?.kind === 'panel' ? (a.items ?? []).filter((i) => FEEDER_EQ.has(i.eq)) : [];
  const fm = feederMap(d).get(edge.id);
  const feederA = fm?.item.amps;
  const sc = b ? shortCircuitAt(d, b.id) : undefined;
  const vd = feederVoltageDrop(d, edge);
  const plan = feederPlan(d, edge);
  return (
    <div className="drw-feeder" data-testid="draw-feeder">
      <h3 className="drw-panel__h">{t('피더')}</h3>
      {feederItems.length > 0 && (
        <label className="drw-field">
          {t('보내는 회로')} ({a ? nodeTitle(a) : ''})
          <select value={edge.feeder ?? ''} onChange={(e) => set({ feeder: e.target.value || undefined })} data-testid="draw-feeder-item">
            <option value="">{fm?.auto ? `${t('자동')}: ${[fm.item.name, eqName(fm.item.eq), fm.item.amps ? `${fm.item.amps}A` : ''].filter(Boolean).join(' · ')}` : t('(자동으로 정할 회로 없음)')}</option>
            {feederItems.map((i) => (
              <option key={i.id} value={i.id}>
                {[i.name, eqName(i.eq), i.amps ? `${i.amps}A` : ''].filter(Boolean).join(' · ')}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="drw-fields">
        <label className="drw-field">
          {t('전선 (SQ)')}
          <select value={edge.cable ?? ''} onChange={(e) => set({ cable: Number(e.target.value) || undefined })} data-testid="draw-feeder-cable">
            <option value="">{feederA && recommendCable(feederA) ? t('권장 {c}SQ', { c: recommendCable(feederA)! }) : t('(모름)')}</option>
            {CABLE_SIZES.map((c) => (
              <option key={c.mm2} value={c.mm2}>
                {c.mm2}SQ
              </option>
            ))}
          </select>
        </label>
        <label className="drw-field">
          {t('길이 (m)')}
          <input type="number" min={0} step={1} value={edge.lengthM ?? ''} onChange={(e) => set({ lengthM: Number(e.target.value) > 0 ? Math.min(5000, Number(e.target.value)) : undefined })} data-testid="draw-feeder-length" />
        </label>
      </div>
      {plan && (
        <div className="drw-feeder__plan" data-testid="draw-feeder-plan">
          <p className="drw-panel__note">
            {t('제안: 보내는 회로 {a}A', { a: plan.amps })}
            {plan.item ? t(' ({name} 올림)', { name: plan.item.name || eqName(plan.item.eq) }) : t(' (새 MCCB 회로)')}
            {plan.cable ? t(' · 피더 전선 {c}SQ', { c: plan.cable }) : ''} — {b?.kind === 'panel' ? t('아래 반 주차단기의 1.6배 기준') : t('아래 부하 전류의 1.25배 기준')}
          </p>
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            disabled={plan.enough}
            onClick={() => {
              const fixes: DFix[] = pinFeederFixes(d, edge, plan.src, plan.item, plan.amps, {
                cable: plan.cable,
                name: b ? t('{b} 피더', { b: nodeTitle(b) }) : undefined,
                variantOf: (p, amps) => variantFor(p, amps, specs)?.id,
              });
              onCommit(applyDFix(d, { type: 'multi', fixes }), t('피더 정격·전선을 제안대로 맞췄습니다'));
            }}
            data-testid="draw-feeder-apply"
          >
            {plan.enough ? t('이미 충분합니다') : t('제안대로 맞추기')}
          </button>
        </div>
      )}
      {vd !== undefined && (
        <p className="drw-panel__note" data-testid="draw-feeder-vd">
          {t('간선 전압강하 약 {vd}% (아래쪽 합산 부하 기준)', { vd: vd.toFixed(1) })}
        </p>
      )}
      {b?.kind === 'panel' && sc && (
        <p className="drw-panel__note" data-testid="draw-feeder-isc">
          {sc.kind === 'ok'
            ? t("'{name}' 예상 단락전류 약 {ka}kA{more}", {
                name: nodeTitle(b),
                ka: sc.ka.toLocaleString('ko-KR', { maximumFractionDigits: 1 }),
                more: sc.feeders ? t(' (피더 전선 {n}구간 반영)', { n: sc.feeders }) : '',
              })
            : sc.kind === 'missing'
              ? t('전선 굵기와 길이를 넣으면 아래 반의 예상 단락전류를 계산합니다.')
              : t('위쪽에 변압기가 없어 단락전류를 계산하지 않습니다.')}
        </p>
      )}
    </div>
  );
}

function VoltageSelect({ value, onChange, testId }: { value?: VoltageId; onChange: (v: VoltageId) => void; testId: string }) {
  return (
    <select value={value ?? ''} onChange={(e) => onChange(e.target.value as VoltageId)} data-testid={testId}>
      {!value && <option value="">{t('(전압 없음)')}</option>}
      {VOLTAGES.map((v) => (
        <option key={v.id} value={v.id}>
          {v.label}
        </option>
      ))}
    </select>
  );
}

function QtyField({ value, onChange, testId, label = t('수량') }: { value: number; onChange: (q: number) => void; testId: string; label?: string }) {
  return (
    <div className="drw-qty" role="group" aria-label={label}>
      <button type="button" aria-label={t('{label} 줄이기', { label })} disabled={value <= 1} onClick={() => onChange(value - 1)}>
        −
      </button>
      <input type="number" min={1} max={QTY_MAX} aria-label={label} value={value} onChange={(e) => onChange(Math.min(QTY_MAX, Math.max(1, Number(e.target.value) || 1)))} data-testid={testId} />
      <button type="button" aria-label={t('{label} 늘리기', { label })} disabled={value >= QTY_MAX} onClick={() => onChange(value + 1)}>
        ＋
      </button>
    </div>
  );
}

/** 반 안 구성 — 품목마다 기기·제품·수량, 순서 바꾸기, 빼기 / 넣을 수 있는 기기 목록에서 넣기 */
function PanelItems({ d, n, specs, issues, onCommit, onApply, onOpen }: { d: Diagram; n: DNode; specs?: SpecsMap; issues: DIssue[]; onCommit: (d: Diagram, say?: string) => void; onApply: (f: DFix, say?: string) => void; onOpen: () => void }) {
  const pt = panelTypeById(n.eq)!;
  const [add, setAdd] = useState(pt.accepts[0]);
  useEffect(() => setAdd(pt.accepts[0]), [pt]);
  const items = n.items ?? [];
  return (
    <section className="drw-items" aria-labelledby={`drw-items-${n.id}`} data-testid="draw-items">
      <h3 id={`drw-items-${n.id}`} className="drw-panel__h">
        {t('반 안 구성')} <small>{t('{k}종 · {n}개', { k: items.length, n: items.reduce((s, i) => s + (i.qty ?? 1), 0) })}</small>
      </h3>
      <button type="button" className="btn btn--primary btn--sm drw-items__open" onClick={onOpen} data-testid="draw-panel-open">
        {t('반 안 구성 열기 (회로표·결선도)')}
      </button>
      {items.length === 0 && <p className="drw-panel__note">{t('비어 있습니다. 아래에서 기기를 넣으세요.')}</p>}
      <ol className="drw-items__list">
        {items.map((it, idx) => {
          const own = issues.filter((i) => i.node === n.id && i.item === it.id && i.severity !== 'info');
          const products = candidateProducts(it.eq);
          const isMain = pt.main.includes(it.eq) && items.findIndex((x) => pt.main.includes(x.eq)) === idx;
          return (
            <li key={it.id} className={`drw-item${own.some((i) => i.severity === 'error') ? ' is-error' : own.length ? ' is-warn' : ''}`} data-testid={`draw-item-${it.eq}`}>
              <div className="drw-item__head">
                <b>
                  {eqName(it.eq)}
                  {isMain && <span className="drw-item__tag">{t('주차단기')}</span>}
                </b>
                <span className="drw-item__tools">
                  <button type="button" aria-label={t('위로')} disabled={idx === 0} onClick={() => onCommit(moveItem(d, n.id, it.id, -1))}>
                    ↑
                  </button>
                  <button type="button" aria-label={t('아래로')} disabled={idx === items.length - 1} onClick={() => onCommit(moveItem(d, n.id, it.id, 1))}>
                    ↓
                  </button>
                  <button type="button" aria-label={t('{name} 빼기', { name: eqName(it.eq) })} onClick={() => onCommit(removeItem(d, n.id, it.id), t('{name}을(를) 뺐습니다', { name: eqName(it.eq) }))} data-testid="draw-item-remove">
                    ✕
                  </button>
                </span>
              </div>
              {(it.name || itemSpecText(it, specs)) && (
                <span className="drw-item__spec">{[it.name, itemSpecText(it, specs)].filter(Boolean).join(' · ')}</span>
              )}
              <div className="drw-item__row">
                {products.length > 0 ? (
                  <select aria-label={t('{name} 제품', { name: eqName(it.eq) })} value={it.product ?? ''} onChange={(e) => onCommit(updateItem(d, n.id, it.id, { product: e.target.value || undefined }))} data-testid="draw-item-product">
                    <option value="">{t('(제품 고르기)')}</option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} — {fitNote(p.id, n.v, specs).text}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="drw-item__none">{eqById(it.eq)?.coverage === 'owned' ? t('개별 제품 없음') : t('자사 제품 없음')}</span>
                )}
                <QtyField value={it.qty ?? 1} onChange={(q) => onCommit(setItemQty(d, n.id, it.id, q))} testId="draw-item-qty" label={t('{name} 수량', { name: eqName(it.eq) })} />
              </div>
              {own.length > 0 && <IssueList issues={own} onApply={onApply} compact />}
            </li>
          );
        })}
      </ol>
      <div className="drw-items__add">
        <label>
          <span className="visually-hidden">{t('넣을 기기')}</span>
          <select value={add} onChange={(e) => setAdd(e.target.value)} data-testid="draw-item-add-eq">
            {pt.accepts.map((id) => (
              <option key={id} value={id}>
                {eqName(id)}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="btn btn--secondary btn--sm" onClick={() => onCommit(addItem(d, n.id, add), t('{name}을(를) 넣었습니다', { name: eqName(add) }))} data-testid="draw-item-add">
          ＋ {t('넣기')}
        </button>
      </div>
    </section>
  );
}

/**
 * 라인업 밖 품목을 고객에게 보여도 되는 말로 묶음 (2026-12-03 영업 검토 — '자사 미보유·개발 필요' 같은 내부 표현 대신)
 *  - 패널 구성품(sourced) → LS 수배전반에 포함해 공급
 *  - 계열사(affiliate) → LS 계열사 공급
 *  - 그 밖(미보유·개발 중) → 별도 사양(타사 공급)
 */
function supplyGroups(list: Review['products']['notOwned']) {
  const groups: { id: string; label: string; items: Review['products']['notOwned'] }[] = [
    { id: 'panel', label: t('LS 수배전반에 포함해 공급'), items: [] },
    { id: 'affiliate', label: t('LS 계열사 공급'), items: [] },
    { id: 'separate', label: t('별도 사양(타사 공급)'), items: [] },
  ];
  for (const x of list) {
    const c = eqById(x.eq)?.coverage;
    groups[c === 'sourced' ? 0 : c === 'affiliate' ? 1 : 2].items.push(x);
  }
  return groups.filter((g) => g.items.length);
}

/** 단선도 검토 (2026-12-01) — 종합 판정, 항목별 체크리스트, 계통 요약, 자사 제품 구성, 검토서 인쇄 */
function ReviewPanel({ review: rv, onClose, onApply, onGo, onPrint }: { review: Review; onClose: () => void; onApply: (f: DFix, say?: string) => void; onGo: (id: string) => void; onPrint: (r: Review) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const mark = { pass: t('통과'), warn: t('확인@@review'), fail: t('고칠 점') } as const;
  const sy = rv.system;
  const loc = currentLang() === 'en' ? 'en-US' : 'ko-KR';
  return (
    <div className="drw-review__backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="drw-review" role="dialog" aria-modal="true" aria-labelledby="drw-review-h" tabIndex={-1} ref={ref} data-testid="draw-review-panel">
        <div className="drw-review__head">
          <h2 id="drw-review-h">{t('단선도 검토')}</h2>
          <div className="drw-review__actions">
            <button type="button" className="btn btn--secondary btn--sm" onClick={() => onPrint(rv)} data-testid="draw-review-print">
              {t('검토서 인쇄')}
            </button>
            <button type="button" className="drw-done" onClick={onClose} data-testid="draw-review-close">
              {t('닫기')}
            </button>
          </div>
        </div>
        <p className={`drw-review__verdict drw-review__verdict--${rv.verdict}`} data-testid="draw-review-verdict">
          {rv.verdictText}
        </p>
        <ol className="drw-review__checks" data-testid="draw-review-checks">
          {rv.checks.map((c) => (
            <li key={c.id} className={`drw-review__check is-${c.na ? 'na' : c.status}`} data-check={c.id} data-status={c.status} data-na={c.na ? 'true' : undefined}>
              <div className="drw-review__checkhead">
                {/* 확인할 입력이 없으면 '통과' 대신 '해당 없음' (2026-12-03 엔지니어 검토) */}
                <span className={`drw-review__mark is-${c.na ? 'na' : c.status}`}>{c.na ? `– ${t('해당 없음')}` : mark[c.status]}</span>
                <b>{c.title}</b>
                <span className="drw-review__what">{c.what}</span>
              </div>
              {c.issues.length > 0 && <IssueList issues={c.issues} onApply={onApply} onGo={onGo} compact />}
            </li>
          ))}
        </ol>
        <div className="drw-review__grid">
          <section>
            <h3>{t('계통 요약')}</h3>
            <p>
              {t('전원 {src} · 변압기 {tr}대 (합계 {kva}kVA) · 모선 {bus} · 반 {pnl} · 기기 {eq} · 선 {ln}', {
                src: sy.sources,
                tr: sy.transformers,
                kva: sy.totalKVA.toLocaleString(loc),
                bus: sy.buses,
                pnl: sy.panels,
                eq: sy.equipment,
                ln: sy.lines,
              })}
              <br />
              {t('입력한 부하 합계 {kw}kW', { kw: sy.loadKW.toLocaleString(loc) })}
            </p>
          </section>
          <section data-testid="draw-review-products">
            <h3>{t('자사 제품 구성')}</h3>
            <p>
              {t('제품을 고른 칸')} <b>{rv.products.filled}</b> / {rv.products.slots}
              {rv.products.filled < rv.products.slots && t(' — 위 도구줄 "제품 채우기"로 한 번에 채울 수 있습니다.')}
            </p>
            {rv.products.notOwned.length > 0 ? (
              supplyGroups(rv.products.notOwned).map((g) => (
                <p key={g.id} className="drw-review__miss" data-supply={g.id}>
                  {g.label}: {g.items.map((x) => `${x.name}${x.count > 1 ? ` ×${x.count}` : ''}`).join(', ')}
                </p>
              ))
            ) : (
              <p>{t('별도 공급 품목 없음')}</p>
            )}
          </section>
        </div>
        <p className="drw-review__foot">{t('기본 규칙 검토이며 설계 검토·적합성 판정이 아닙니다. 실제 정격·차단용량·보호협조는 KEC 등 설계 기준과 제품 카탈로그로 확인하세요.')}</p>
      </div>
    </div>
  );
}

function IssueList({ issues, onApply, onGo, compact }: { issues: DIssue[]; onApply: (f: DFix, say?: string) => void; onGo?: (id: string) => void; compact?: boolean }) {
  return (
    <ul className={`bld-issues${compact ? ' drw-issues--compact' : ''}`} data-testid="draw-issues">
      {issues.map((i) => (
        <li key={i.key} className={`bld-issue bld-issue--${i.severity}`} data-rule={i.rule}>
          <span className="bld-issue__icon" aria-hidden="true">
            {i.severity === 'error' ? '⛔' : i.severity === 'warn' ? '⚠' : 'ℹ'}
          </span>
          <span className="visually-hidden">{i.severity === 'error' ? `${t('규칙에 맞지 않음')}: ` : i.severity === 'warn' ? `${t('확인 필요')}: ` : `${t('안내')}: `}</span>
          <span className="bld-issue__msg">{i.message}</span>
          <span className="bld-issue__actions">
            {i.fix && (
              <button type="button" className="bld-fix" onClick={() => onApply(i.fix!.fix, t('제안대로 고쳤습니다: {fix}', { fix: i.fix!.label }))} data-testid="draw-fix">
                {i.fix.label}
              </button>
            )}
            {onGo && i.node && (
              <button type="button" className="bld-go" onClick={() => onGo(i.node!)}>
                {t('상자로')}
              </button>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Bom({ d, specs, onCsv }: { d: Diagram; specs?: SpecsMap; onCsv: () => void }) {
  const rows = diagramBom(d, specs);
  const [byFormat, setByFormat] = useState(false);
  const sums = bomByFormat(rows);
  return (
    <section className="pg-card bld-bom" aria-labelledby="drw-bom-h" data-testid="draw-bom">
      <div className="bld-bom__head">
        <h2 id="drw-bom-h">
          {t('제품 목록')} {byFormat ? sums.length : rows.length}
        </h2>
        <div className="bld-modes drw-bom-modes" role="group" aria-label={t('제품 목록 보기')}>
          <button type="button" aria-pressed={!byFormat} aria-selected={!byFormat} onClick={() => setByFormat(false)} data-testid="draw-bom-rows">
            {t('위치별')}
          </button>
          <button type="button" aria-pressed={byFormat} aria-selected={byFormat} onClick={() => setByFormat(true)} data-testid="draw-bom-format">
            {t('형식별 합계')}
          </button>
        </div>
        <div className="bld-bom__actions">
          {d.nodes.some((n) => n.kind === 'panel') && (
            <button
              type="button"
              className="btn btn--secondary btn--sm"
              onClick={() => {
                downloadText(`${t('회로표@@filename')}_${d.name.replace(/[\\/:*?"<>|\s]+/g, '_')}_${todayIso()}.csv`, scheduleCsv(d, specs, todayIso()), 'text/csv;charset=utf-8');
                announce(t('모든 반의 회로표 CSV를 내려받았습니다'));
              }}
              data-testid="draw-schedule-csv"
            >
              {t('회로표 CSV (모든 반)')}
            </button>
          )}
          <button type="button" className="btn btn--secondary btn--sm" onClick={onCsv} data-testid="draw-csv">
            {t('CSV 내려받기')}
          </button>
          <button type="button" className="btn btn--secondary btn--sm" onClick={() => window.print()}>
            {t('인쇄')}
          </button>
        </div>
      </div>
      <div className="bld-bom__scroll">
        {byFormat ? (
          <table className="bld-table" data-testid="draw-bom-format-table">
            <thead>
              <tr>
                <th scope="col">{t('기기')}</th>
                <th scope="col">{t('형식 (발주용)')}</th>
                <th scope="col">{t('보유 상태')}</th>
                <th scope="col">{t('수량')}</th>
                <th scope="col">{t('위치')}</th>
              </tr>
            </thead>
            <tbody>
              {sums.map((r) => (
                <tr key={r.key}>
                  <td>{r.equipment}</td>
                  <td>{r.format || t('(제품 미선택)')}</td>
                  <td>{r.coverage}</td>
                  <td>{r.qty}</td>
                  <td>{r.where.join(', ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <table className="bld-table">
            <thead>
              <tr>
                <th scope="col">{t('위치')}</th>
                <th scope="col">{t('기기')}</th>
                <th scope="col">{t('보유 상태')}</th>
                <th scope="col">{t('선택 제품')}</th>
                <th scope="col">{t('형식 (발주용)')}</th>
                <th scope="col">{t('수량')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key}>
                  <td>{r.where}</td>
                  <td>{r.equipment}</td>
                  <td>{r.coverage}</td>
                  <td>{r.product}</td>
                  <td>{r.format || r.rating}</td>
                  <td>{r.qty}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
