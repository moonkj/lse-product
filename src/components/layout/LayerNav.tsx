import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { COVERAGES, type Coverage, type Layer } from '../../lib/schema';
import { COVERAGE_LABELS, isMainLayer } from '../../lib/labels';
import { getDiagramModel, layerTitle, type DiagramModel } from '../../lib/diagram/model';
import { announce } from '../../lib/announce';
import { getDiagramController, useView, viewStore, type ViewState } from '../../lib/diagram/view';
import { useMediaQuery, useViewMode } from '../../lib/diagram/url';
import type { JumpState } from '../diagram/DiagramCanvas';
import './LayerNav.css';
import { useLiquidPill } from '../../lib/useLiquidPill';
import { GRID_LABELS, getActiveGrid } from '../../lib/diagram/grid';
import { currentLang, t } from '../../lib/i18n';
import { useCustomerView } from '../../lib/audience';

/** 내비 짧은 이름 — 전압은 둘째 줄(데이터 voltage)로 내려 한 줄 유지 (5라운드 합의) */
const SHORT: Partial<Record<Layer, string>> = {
  L1: '초고압',
  L7: '분전반·부하',
  REN: '신재생·저장',
};
/** 미국(UL) 계통 사이드바 짧은 이름 — 계층 줄이 낮아 긴 이름(특히 영어)이 넘침 (2026-12-07) */
const SHORT_US: Partial<Record<Layer, { ko: string; en: string }>> = {
  L1: { ko: '발전·송전', en: 'Generation' },
  L2: { ko: '송변전', en: 'Substation' },
  L3: { ko: '배전', en: 'Distribution' },
  L4: { ko: '수전', en: 'Service entrance' },
  L5: { ko: '변압', en: 'Transformer' },
  L6: { ko: '저압 배전', en: 'LV distribution' },
  L7: { ko: '분전반·부하', en: 'Panels & loads' },
  REN: { ko: '신재생·저장', en: 'Renewables' },
};
/** 연계 묶음 칩 아이콘 (E3) */
const SIDE_ICON: Partial<Record<Layer, string>> = { MON: '▣', REN: '☀' };

/** 계층 축 줄 높이 (5라운드 합의: 밴드 높이 비례, 최소 56·최대 120 / 화면 높이 700 미만은 44 고정 목록) */
export const NAV_ROW_MIN = 56;
export const NAV_ROW_MAX = 140;
const ROW_GAP = 6; // 줄 사이 — LayerNav.css .layer-nav__list gap 과 같게 (층 상자 외곽선 사이 여백, 2026-11-19)

type Rect = { x: number; y: number; w: number; h: number };

/**
 * 밴드 높이 비율로 가용 높이를 나눈 줄 높이 (최소·최대로 자름).
 * 최대에 걸려 남는 높이는 줄마다 고르게 나눠 빈칸을 없앤다 (넓은 화면 1920).
 */
export function axisRowHeights(bandHeights: readonly number[], avail: number): number[] {
  const n = bandHeights.length;
  const sum = bandHeights.reduce((a, b) => a + b, 0) || 1;
  const usable = Math.max(0, avail - ROW_GAP * (n - 1));
  const rows = bandHeights.map((h) => Math.round(Math.min(NAV_ROW_MAX, Math.max(NAV_ROW_MIN, (h / sum) * usable))));
  const left = usable - rows.reduce((a, b) => a + b, 0);
  if (left <= 0 || n === 0) return rows;
  const each = Math.floor(left / n);
  return rows.map((r) => r + each);
}

const overlaps = (r: Rect, v: Pick<ViewState, 'x' | 'y' | 'w' | 'h'>) => {
  const ox = Math.min(r.x + r.w, v.x + v.w) - Math.max(r.x, v.x);
  const oy = Math.min(r.y + r.h, v.y + v.h) - Math.max(r.y, v.y);
  return ox > 0 && oy > Math.min(40, r.h * 0.1);
};

/** 지금 화면에 보이는 계층 id 목록 (원시 문자열 — useView 선택자용) */
export function visibleLayersKey(model: DiagramModel, v: Pick<ViewState, 'x' | 'y' | 'w' | 'h'>): string {
  if (v.w <= 0 || v.h <= 0) return '';
  return model.layers
    .filter((l) => {
      const r = model.layerRect.get(l.id);
      return r ? overlaps(r, v) : false;
    })
    .map((l) => l.id)
    .join(' ');
}

/** 계층별 커버리지 6상태 개수 (보유율 막대 — 범례 순서 고정) */
function layerCoverage(model: DiagramModel): Map<Layer, Record<Coverage, number>> {
  const out = new Map<Layer, Record<Coverage, number>>();
  for (const l of model.layers) out.set(l.id, Object.fromEntries(COVERAGES.map((c) => [c, 0])) as Record<Coverage, number>);
  for (const n of model.nodes) {
    const rec = out.get(n.layer);
    if (rec) rec[n.coverage] += 1;
  }
  return out;
}

function CoverageBar({ counts, className }: { counts: Record<Coverage, number>; className: string }) {
  return (
    <span className={className} aria-hidden="true">
      {COVERAGES.filter((c) => counts[c] > 0).map((c) => (
        <i key={c} className={`layer-nav__seg layer-nav__seg--${c}`} style={{ flexGrow: counts[c] }} />
      ))}
    </span>
  );
}

/**
 * 좌측 내비 = 계통도 '계층 축' (5라운드 디자이너 합의).
 * - L1~L7 줄 높이는 계통도 밴드 높이 비율, 왼쪽 세로 축선으로 잇고 지금 보이는 세로 범위를 괄호로 표시.
 * - 감시·신재생은 '연계' 묶음, 맨 아래 전체 보유 요약 카드.
 * - 모바일(≤900px)·압축 화면(app-shell--navrow)에서는 계층 칩 가로 스크롤만 보인다.
 */
export default function LayerNav() {
  const model = getDiagramModel();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const onHome = pathname === '/';
  const urlMode = useViewMode();
  const mode = onHome ? urlMode : 'product';
  const gap = mode === 'gap';
  const current = useView((s) => (s.ready ? s.layer : null));
  const focus = useView((s) => (s.ready ? s.focus : null));
  const visibleKey = useView((s) => (onHome && s.ready ? visibleLayersKey(model, s) : ''));
  const visible = useMemo(() => new Set(visibleKey.split(' ').filter(Boolean)), [visibleKey]);
  const listMode = useMediaQuery('(max-height: 699px)');
  // 고객 보기: 보유/전체 숫자·보완 알약·보유율 막대·요약 카드·라인업 현황 링크를 숨김 (2026-12-03 영업 검토)
  const cv = useCustomerView();

  const coverage = useMemo(() => layerCoverage(model), [model]);
  const mainLayers = useMemo(() => model.layers.filter((l) => isMainLayer(l.id)), [model]);
  const sideLayers = useMemo(() => model.layers.filter((l) => !isMainLayer(l.id)), [model]);
  const totals = useMemo(() => {
    let owned = 0;
    let total = 0;
    let gaps = 0;
    for (const s of model.layerStats.values()) {
      owned += s.owned;
      total += s.total;
      gaps += s.gaps;
    }
    return { owned, total, gaps, pct: total ? Math.round((owned / total) * 100) : 0 };
  }, [model]);

  // ── 줄 높이: 사이드바 가용 높이를 밴드 높이 비율로 나눔 ──
  const navRef = useRef<HTMLElement>(null);
  const axisRef = useRef<HTMLDivElement>(null);
  const rangeRef = useRef<HTMLSpanElement>(null);
  const [rowHeights, setRowHeights] = useState<number[] | null>(null);
  // 지금 계층 테두리가 계층을 옮길 때 물방울처럼 늘었다 줄며 이동 (2026-11-27 사용자: 레벨 선택에도 리퀴드 효과)
  const curPillRef = useRef<HTMLSpanElement>(null);
  useLiquidPill(navRef, curPillRef, `${current ?? ''}|${rowHeights?.join(',') ?? ''}`, {
    selector: '.layer-nav__btn.is-current',
    memoryKey: 'layer-nav',
    onPlace: (el, pill) => pill.style.setProperty('--pill-accent', getComputedStyle(el).getPropertyValue('--layer-accent') || 'var(--color-link)'),
  });
  const bandHeights = useMemo(() => mainLayers.map((l) => model.layerRect.get(l.id)?.h ?? 1), [model, mainLayers]);

  useLayoutEffect(() => {
    const nav = navRef.current;
    const axis = axisRef.current;
    if (!nav || !axis || listMode) {
      setRowHeights(null);
      return;
    }
    const measure = () => {
      // 칩 줄(모바일·압축)에서는 계산하지 않음
      if (nav.closest('.app-shell--navrow') || nav.clientHeight === 0) {
        setRowHeights(null);
        return;
      }
      const block = axis.parentElement!;
      const cs = getComputedStyle(nav);
      const inner = nav.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      const bcs = getComputedStyle(block);
      const rowGap = parseFloat(bcs.rowGap) || 0;
      let others = 0;
      let count = 0;
      for (const el of Array.from(block.children) as HTMLElement[]) {
        if (el === axis || el.offsetParent === null) continue;
        others += el.offsetHeight;
        count += 1;
      }
      const avail = inner - others - rowGap * count;
      const next = axisRowHeights(bandHeights, avail);
      setRowHeights((prev) => (prev && prev.length === next.length && prev.every((v, i) => v === next[i]) ? prev : next));
    };
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(nav);
    window.addEventListener('resize', measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [bandHeights, listMode]);

  // ── 보이는 세로 범위 괄호: 계통도 y 범위를 축(줄 위치)에 구간별 선형으로 옮김. 펜·줌마다 스타일만 갱신 ──
  const updateRange = useCallback(() => {
    const axis = axisRef.current;
    const range = rangeRef.current;
    if (!axis || !range) return;
    const v = viewStore.get();
    const rows = Array.from(axis.querySelectorAll<HTMLElement>('[data-axis-row]'));
    const first = model.layerRect.get(mainLayers[0]?.id);
    const showable = onHome && v.ready && v.h > 0 && rows.length === mainLayers.length && first && v.x < first.x + first.w && v.x + v.w > first.x;
    if (!showable) {
      range.style.display = 'none';
      return;
    }
    const map = (y: number) => {
      for (let i = 0; i < mainLayers.length; i++) {
        const r = model.layerRect.get(mainLayers[i].id)!;
        const row = rows[i];
        if (y <= r.y + r.h || i === mainLayers.length - 1) {
          const t = Math.min(1, Math.max(0, (y - r.y) / r.h));
          return row.offsetTop + t * row.offsetHeight;
        }
      }
      return 0;
    };
    const top = map(v.y);
    const bottom = map(v.y + v.h);
    if (bottom - top < 1) {
      range.style.display = 'none';
      return;
    }
    range.style.display = '';
    range.style.transform = `translateY(${top.toFixed(1)}px)`;
    range.style.height = `${Math.max(8, bottom - top).toFixed(1)}px`;
  }, [model, mainLayers, onHome]);

  useEffect(() => {
    updateRange();
    return viewStore.subscribe(updateRange);
  }, [updateRange, rowHeights, listMode]);

  // ── 줄에 마우스를 올리면 계통도의 그 밴드에 계층색 테두리 (CSS: [data-hover-layer] .dband--*) ──
  const setHover = (layer: Layer | null) => {
    const root = document.documentElement;
    if (layer) root.setAttribute('data-hover-layer', layer);
    else root.removeAttribute('data-hover-layer');
  };
  useEffect(() => () => document.documentElement.removeAttribute('data-hover-layer'), []);

  // ── 범위 괄호 끌기 → 계통도 세로 이동 (centerOn, 가로 중심 유지) ──
  const axisToDiagramY = (axisY: number) => {
    const rows = Array.from(axisRef.current?.querySelectorAll<HTMLElement>('[data-axis-row]') ?? []);
    for (let i = 0; i < rows.length && i < mainLayers.length; i++) {
      const r = model.layerRect.get(mainLayers[i].id)!;
      const row = rows[i];
      if (axisY <= row.offsetTop + row.offsetHeight || i === rows.length - 1) {
        const t = Math.min(1, Math.max(0, (axisY - row.offsetTop) / (row.offsetHeight || 1)));
        return r.y + t * r.h;
      }
    }
    return 0;
  };
  const dragRef = useRef<{ id: number; grab: number } | null>(null);
  const axisPointerY = (e: React.PointerEvent) => e.clientY - (axisRef.current?.getBoundingClientRect().top ?? 0);
  const onRangeDown = (e: React.PointerEvent<HTMLSpanElement>) => {
    const range = rangeRef.current;
    if (!range || e.button !== 0) return;
    e.preventDefault();
    const top = range.offsetTop + new DOMMatrixReadOnly(getComputedStyle(range).transform).m42;
    dragRef.current = { id: e.pointerId, grab: axisPointerY(e) - (top + range.offsetHeight / 2) };
    range.setPointerCapture(e.pointerId);
    range.classList.add('is-dragging');
  };
  const onRangeMove = (e: React.PointerEvent<HTMLSpanElement>) => {
    const d = dragRef.current;
    const c = getDiagramController();
    if (!d || d.id !== e.pointerId || !c) return;
    const v = viewStore.get();
    c.centerOn(v.x + v.w / 2, axisToDiagramY(axisPointerY(e) - d.grab));
  };
  const onRangeUp = (e: React.PointerEvent<HTMLSpanElement>) => {
    if (dragRef.current?.id !== e.pointerId) return;
    dragRef.current = null;
    rangeRef.current?.classList.remove('is-dragging');
    if (rangeRef.current?.hasPointerCapture(e.pointerId)) rangeRef.current.releasePointerCapture(e.pointerId);
  };

  const jump = (layer: Layer) => {
    const c = getDiagramController();
    announce(t('{name} 보기', { name: layerTitle(layer) }));
    if (onHome && c) c.jumpToLayer(layer);
    // 계통도가 아직 마운트되지 않았으므로 도착한 쪽(DiagramCanvas)이 마운트 시 이동
    else navigate('/', { state: { jumpTo: layer } satisfies JumpState });
  };

  const renderRow = (l: DiagramModel['layers'][number], idx: number) => {
    const s = model.layerStats.get(l.id)!;
    const isCurrent = onHome && current === l.id;
    const isFocus = onHome && focus === l.id;
    const isVisible = onHome && visible.has(l.id);
    // 짧은 이름은 국내 표준 계통도용 — 다른 계통(데이터센터)은 그 계통도의 계층 이름 그대로
    const grid = getActiveGrid();
    const short = grid === 'std' ? SHORT[l.id] : undefined;
    const shortUs = grid === 'us' ? SHORT_US[l.id] : undefined;
    const name = shortUs ? shortUs[currentLang() === 'en' ? 'en' : 'ko'] : short !== undefined ? t(short) : l.label;
    const main = isMainLayer(l.id);
    const h = main && rowHeights ? rowHeights[idx] : undefined;
    const cls = [
      'layer-nav__btn',
      `layer-nav__btn--${l.id.toLowerCase()}`,
      isCurrent ? 'is-current' : '',
      isFocus ? 'is-focus' : '',
      isVisible ? 'is-visible' : '',
      h !== undefined && h >= 72 ? 'is-tall' : '',
    ]
      .filter(Boolean)
      .join(' ');
    return (
      <li key={l.id} data-axis-row={main ? '' : undefined} style={h !== undefined ? ({ '--row-h': `${h}px` } as React.CSSProperties) : undefined}>
        <button
          type="button"
          className={cls}
          data-testid={`layer-nav-${l.id}`}
          aria-current={isCurrent ? 'true' : undefined}
          onClick={() => jump(l.id)}
          onMouseEnter={() => setHover(l.id)}
          onMouseLeave={() => setHover(null)}
        >
          {/* 이름 = 화면 글자 + 보조 설명(스크린리더 전용) — aria-label 로 덮으면 화면 글자와 이름이 달라짐 (WCAG 2.5.3, 리뷰 R5) */}
          <span className="layer-nav__name">
            {main ? (
              <b className="layer-nav__code">
                {l.id}
                <span className="visually-hidden">&nbsp;</span>
              </b>
            ) : (
              <span className="layer-nav__icon" aria-hidden="true">
                {SIDE_ICON[l.id] ?? '•'}
              </span>
            )}
            <span className="layer-nav__label" title={name}>{name}</span>
            {main && l.voltage && (
              <span className="layer-nav__volt">
                <span className="visually-hidden">&nbsp;</span>
                {l.voltage}
              </span>
            )}
          </span>
          {!cv && (
            <>
              <span className="visually-hidden">&nbsp;</span>
              <span className="layer-nav__count">{`${s.owned}/${s.total}`}</span>
              {/* 공백 알약 — 0이면 자리만. 읽기는 아래 보조 설명이 맡음 */}
              <span className={`layer-nav__gap${s.gaps > 0 ? ' has-gap' : ''}`} aria-hidden="true" data-testid="layer-nav-gap">
                {/* 영어는 'Not in lineup N'이 길어 이름 칸이 좁아짐 → 사이드바만 'Gap N' (2026-12-07) */}
                {s.gaps > 0 ? (currentLang() === 'en' ? `Gap ${s.gaps}` : t('보완 필요 {n}', { n: s.gaps })) : ''}
              </span>
              <CoverageBar counts={coverage.get(l.id)!} className="layer-nav__bar" />
              <span className="visually-hidden">{` · ${l.label}, ${t('보유 {owned} / 전체 {total}, 보완 필요 {gaps}', { owned: s.owned, total: s.total, gaps: s.gaps })}`}</span>
            </>
          )}
        </button>
      </li>
    );
  };

  return (
    <nav
      ref={navRef}
      className={`layer-nav${gap && !cv ? ' layer-nav--gap' : ''}${cv ? ' layer-nav--customer' : ''}${listMode || !rowHeights ? ' layer-nav--list' : ' layer-nav--axis'}`}
      aria-label={t('계층 바로가기')}
      data-testid="layer-nav"
    >
      <span className="layer-nav__curpill" ref={curPillRef} aria-hidden="true" />
      <div className="nav-block">
        <h2 className="nav-section-title">
          {t('계층 바로가기')}
          {!cv && (
            <>
              {' '}
              <span className="nav-section-title__sub" title={t('보완 필요 = 미보유 + 일부 보유')}>
                · {t('보유/전체')}
              </span>
            </>
          )}
        </h2>
        <div
          className="layer-nav__axis"
          ref={axisRef}
          style={
            rowHeights && !listMode
              ? ({ '--rail-top': `${rowHeights[0] / 2}px`, '--rail-bottom': `${rowHeights[rowHeights.length - 1] / 2}px` } as React.CSSProperties)
              : undefined
          }
        >
          <span className="layer-nav__rail" aria-hidden="true" />
          <span
            className="layer-nav__range"
            ref={rangeRef}
            aria-hidden="true"
            title={t('지금 화면에 보이는 범위 — 끌어서 계통도 세로 이동')}
            style={{ display: 'none' }}
            onPointerDown={onRangeDown}
            onPointerMove={onRangeMove}
            onPointerUp={onRangeUp}
            onPointerCancel={onRangeUp}
          />
          <ul className="layer-nav__list layer-nav__list--main">{mainLayers.map((l, i) => renderRow(l, i))}</ul>
        </div>
        {sideLayers.length > 0 && (
          <div className="layer-nav__side">
            {/* 데이터센터 계통의 옆 묶음은 DC 배전(주 경로)이라 '연계'가 아니다 (2026-11-23 UX 토론) */}
            <h3 className="layer-nav__group-title">{getActiveGrid() === 'dc' ? t('차세대 DC 경로') : t('연계')}</h3>
            <ul className="layer-nav__list layer-nav__list--side">{sideLayers.map((l, i) => renderRow(l, i))}</ul>
          </div>
        )}
        {!cv && (
        <section className="layer-nav__summary" aria-label={t('전체 보유 요약')} data-testid="layer-nav-summary">
          <p className="layer-nav__summary-title" data-testid="layer-nav-summary-basis">
            {/* 숫자 기준을 밝힌다 — 라인업 현황(전체 기기)과 숫자가 다른 이유 (2026-11-23 UX 토론 P0) */}
            {t('{grid} 계통 기준', { grid: GRID_LABELS[getActiveGrid()] })}
            {model.coverageCounts.na > 0 && (
              <span className="layer-nav__summary-excl" data-testid="layer-nav-na-excluded">
                {' '}
                · {t('해당 없음 {n}종 제외', { n: model.coverageCounts.na })}
              </span>
            )}
          </p>
          <p className="layer-nav__summary-num">
            <b>
              {totals.owned}/{totals.total}
            </b>
            {t('종')} · {totals.pct}%
          </p>
          <CoverageBar counts={model.coverageCounts} className="layer-nav__bar layer-nav__bar--summary" />
          <span className="visually-hidden">
            {COVERAGES.filter((c) => model.coverageCounts[c] > 0)
              .map((c) => `${COVERAGE_LABELS[c]} ${model.coverageCounts[c]}`)
              .join(', ')}
          </span>
          <p className="layer-nav__summary-foot">
            <span className="layer-nav__summary-gaps">
              {t('보완 필요 {n}종', { n: totals.gaps })}{' '}
              <span className="layer-nav__summary-gaps-detail">
                ({t('미보유 {missing} · 일부 {partial}', { missing: model.coverageCounts.missing, partial: model.coverageCounts.partial })})
              </span>
            </span>
            <Link to={getActiveGrid() === 'us' ? '/gap?market=us' : '/gap'} className="layer-nav__summary-link" data-testid="layer-nav-gap-table-link">
              {t('라인업 현황')} <span aria-hidden="true">→</span>
            </Link>
          </p>
        </section>
        )}
        {/* 휴대폰 세로: 헤더의 "계통도 · 공백 표" 메뉴는 검색창 자리를 위해 숨김 → 칩 줄 끝에서 공백 표로 */}
        {!cv && (
          <Link to={getActiveGrid() === 'us' ? '/gap?market=us' : '/gap'} className="layer-nav__gaplink" data-testid="gap-table-link-mobile">
            {t('라인업 현황')} <span aria-hidden="true">→</span>
          </Link>
        )}
      </div>
    </nav>
  );
}
