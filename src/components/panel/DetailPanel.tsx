import MgmtSection from '../mgmt/MgmtSection';
import { t, tTable } from '../../lib/i18n';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import type { Coverage, Product } from '../../lib/schema';
import { docsByProductId, resolveProducts } from '../../data/load';
import { CATEGORY_LABELS, COVERAGE_LABELS, abbrShown, gapConfidence, isGapCoverage } from '../../lib/labels';
import CoverageReason from '../common/CoverageReason';
import { getDiagramModel, layerTitle } from '../../lib/diagram/model';
import { productsForEquipment } from '../../lib/pages/catalog';
import { getActiveGrid } from '../../lib/diagram/grid';
import {
  MOBILE_QUERY,
  PANEL_TITLE_ID,
  focusNode,
  focusPanelTitle,
  requestPanelFocus,
  takePanelFocusRequest,
  useMediaQuery,
  useSelectNode,
  useSelectedNodeId,
  useViewMode,
  type PanelHistoryState,
} from '../../lib/diagram/url';
import { getDiagramController } from '../../lib/diagram/view';
import { announce } from '../../lib/announce';
import { useCompactState } from '../layout/shellLayout';
import { useUiStore } from '../../store/useUiStore';
import { overviewParts } from '../../lib/overview';
import CoverageBadge from '../common/CoverageBadge';
import CompareToggle from '../compare/CompareToggle';
import { useData } from '../../data/load';
import { ButtonLink } from '../common/Button';
import DocsList from '../common/DocsList';
import EmptyProducts, { FamilyInfo } from '../common/EmptyProducts';
import GapSections from './GapSections';
import NeighborChips from './NeighborChips';
import PanelHero from './PanelHero';
import EquipmentOverview from '../common/EquipmentOverview';
import MarketCard from '../market/MarketCard';
import ProductVisual, { hasProductPhoto } from '../pages/ProductVisual';
import { useCustomerView } from '../../lib/audience';
import { customerCoverageCaption, isCustomerNeutral } from '../../lib/audienceLabels';
import './DetailPanel.css';

const MAX_PRODUCTS = 8;

/** 패널 헤더 커버리지 문구 */
function pillText(coverage: Coverage, productCount: number, confirmed: boolean, relatedCount = 0): string {
  // 2026-12-08 사용자: 미보유는 '해당 없음/미보유' 한 가지로 (보완 확정·후보 구분 표시 안 함)
  void confirmed;
  const base = COVERAGE_LABELS[coverage];
  if (coverage !== 'owned' && coverage !== 'partial') return base;
  if (productCount > 0) return `${base} · ${t('제품 {n}개', { n: productCount })}`;
  // 시스템·솔루션 기기: 개별 제품 대신 공식 제품군의 관련 제품 수 (2026-11-19 사용자)
  return relatedCount > 0 ? `${base} · ${t('관련 제품 {n}개', { n: relatedCount })}` : base;
}

/** 고객 보기 머리글 문구 (2026-12-03) — 미보유·개발 중 = '별도 공급', 패널 구성품 = 'LS 수배전반에 포함', 일부 보유 = 제품 수만 */
function customerPillText(coverage: Coverage, productCount: number, relatedCount = 0): string {
  const cap = customerCoverageCaption(coverage);
  if (cap) return cap;
  const n = productCount > 0 ? t('제품 {n}개', { n: productCount }) : relatedCount > 0 ? t('관련 제품 {n}개', { n: relatedCount }) : '';
  if (coverage === 'partial') return n || t('LS ELECTRIC 제품');
  if (coverage !== 'owned') return COVERAGE_LABELS[coverage];
  return n ? `${COVERAGE_LABELS[coverage]} · ${n}` : COVERAGE_LABELS[coverage];
}

/** 기록 항목(location.key)별 패널 스크롤 위치 — 제품 페이지 등에서 뒤로가기로 돌아오면 복원 (B5). 최근 100개만 (리뷰 S7) */
const panelScroll = new Map<string, number>();
const MAX_PANEL_SCROLL = 100;
function savePanelScroll(key: string, top: number) {
  panelScroll.delete(key);
  panelScroll.set(key, top);
  if (panelScroll.size > MAX_PANEL_SCROLL) panelScroll.delete(panelScroll.keys().next().value!);
}

/**
 * 접힌 하단 시트의 실제 높이를 CSS 변수 --sheet-h 로 내보낸다 (문서 루트). 비교 바(Compare.css)가 시트 바로 위에 붙도록
 * — 접힌 시트 높이는 요약 내용에 맞춰 바뀐다(상한 --sheet-collapsed-h). ResizeObserver 가 없으면 CSS 기본값(상한).
 */
function useSheetHeightVar(ref: React.RefObject<HTMLElement | null>, active: boolean) {
  useEffect(() => {
    const el = ref.current;
    const root = document.documentElement;
    if (!active || !el) return;
    const apply = () => root.style.setProperty('--sheet-h', `${Math.ceil(el.getBoundingClientRect().height)}px`);
    apply();
    const RO = globalThis.ResizeObserver;
    const ro = RO ? new RO(apply) : undefined;
    ro?.observe(el);
    return () => {
      ro?.disconnect();
      root.style.removeProperty('--sheet-h');
    };
  }, [ref, active]);
}

/** 자료를 보여줄 대표 제품: 자료가 있는 첫 제품, 없으면 첫 제품 */
function representative(products: Product[]): Product | undefined {
  return products.find((p) => (docsByProductId(p.id)?.docs.length ?? 0) > 0) ?? products[0];
}

/**
 * 모바일 하단 시트 3단 (P1): peek = 요약(머리글·설명 1~2줄), half = 화면 반, full = 전체(88dvh).
 * 기록 항목 state.sheet 에 남긴다 — 'half' | 'expanded'(= full, 기존 값 호환). 없으면 peek.
 */
type SheetSize = 'peek' | 'half' | 'full';
type SheetHistoryState = Omit<PanelHistoryState, 'sheet'> & { sheet?: 'expanded' | 'half' };
const SHEET_NEXT: Record<SheetSize, SheetSize> = { peek: 'half', half: 'full', full: 'peek' };
const SHEET_TOGGLE_TEXT: Record<SheetSize, string> = tTable({ peek: '더 보기@@sheet', half: '전체 보기', full: '시트 줄이기' }); // 영문은 버튼 줄 폭 때문에 짧게 (More)
const SHEET_SIZE_NAME: Record<SheetSize, string> = tTable({ peek: '요약', half: '반', full: '전체' });

/**
 * 패널 고정 버튼 줄의 "비교에 담기 ↔ ✓ 담김 n/4" (P1). 누르면 빼기, 상태는 aria-pressed.
 * testid 는 공용 CompareToggle 과 같은 compare-toggle-{기기id} (E2E 호환).
 */
function PanelCompareButton({ id, name, className = '' }: { id: string; name: string; className?: string }) {
  // 공용 CompareToggle(C 담당, Button secondary)로 통일 — 모양·문구("✓ 담김 n/4")·testid 동일
  return <CompareToggle kind="equipment" id={id} name={name} className={`cmp-toggle--sm dp-compare${className ? ` ${className}` : ''}`} />;
}

/** 설명: 기본 1줄 요약, "펼치기"로 요약 전문 + 항목 (P1 패널 순서 — 맨 아래) */
function PanelDescription({ eq }: { eq: Parameters<typeof EquipmentOverview>[0]['eq'] }) {
  const [open, setOpen] = useState(true); // 2026-11-19 사용자: 설명을 접지 말고 열어 두기
  const bodyId = useId();
  const { summary, points } = overviewParts(eq);
  const canExpand = points.length > 0 || summary.length > 40;
  return (
    <section className="dp-section dp-descsec" aria-labelledby="dp-desc-title">
      <div className="dp-descsec__head">
        <h3 id="dp-desc-title" className="dp-label">
          {t('설명')}
        </h3>
        {canExpand && (
          <button
            type="button"
            className="dp-desc-toggle"
            aria-expanded={open}
            aria-controls={bodyId}
            data-testid="detail-desc-toggle"
            onClick={() => setOpen((v) => !v)}
          >
            {open ? t('접기') : t('펼치기')}
          </button>
        )}
      </div>
      <div className="dp-overview" id={bodyId} data-collapsed={canExpand && !open ? 'true' : 'false'}>
        <EquipmentOverview eq={eq} className="dp-desc" testId="detail-desc" />
      </div>
    </section>
  );
}

/**
 * 태블릿(터치)에서 '상세' 레일 버튼을 계통도 상자 위끝에 맞춘다 (2026-12-08 사용자: 아이패드 — 수급 알약을 가리지 않되 너무 내려오지 않게).
 * 레일 위끝과 #diagram-viewport 위끝의 차이를 --rail-top 으로 넘기고, CSS 는 터치·넓은 화면에서만 이 값을 쓴다.
 */
function useRailTop(railRef: React.RefObject<HTMLDivElement | null>, open: boolean) {
  useLayoutEffect(() => {
    const rail = railRef.current;
    if (!rail || open) return;
    const update = () => {
      const vp = document.getElementById('diagram-viewport');
      if (!vp) {
        rail.style.removeProperty('--rail-top');
        return;
      }
      const d = Math.round(vp.getBoundingClientRect().top - rail.getBoundingClientRect().top);
      if (d > 0) rail.style.setProperty('--rail-top', `${d}px`);
      else rail.style.removeProperty('--rail-top');
    };
    update();
    window.addEventListener('resize', update);
    const vp = document.getElementById('diagram-viewport');
    const ro = typeof ResizeObserver !== 'undefined' && vp?.parentElement ? new ResizeObserver(update) : null;
    if (ro && vp?.parentElement) ro.observe(vp.parentElement);
    const mo = new MutationObserver(update);
    mo.observe(document.getElementById('main') ?? document.body, { childList: true, subtree: true });
    return () => {
      window.removeEventListener('resize', update);
      ro?.disconnect();
      mo.disconnect();
    };
  }, [railRef, open]);
}

/**
 * 빈 상세 패널 (넓은 화면). 기본은 오른쪽 레일("‹ 상세") — 누르면 빈 안내 패널을 펼치고 제목으로 포커스,
 * 안내 패널의 "접기"는 레일로 되돌리고 포커스를 레일 버튼으로 (P0-8).
 */
function EmptyPanel() {
  const open = useUiStore((s) => s.emptyPanelOpen);
  const setOpen = useUiStore((s) => s.setEmptyPanelOpen);
  const pending = useRef<'title' | 'rail' | null>(null);
  const railRef = useRef<HTMLDivElement>(null);
  useRailTop(railRef, open);
  useLayoutEffect(() => {
    const target = pending.current;
    pending.current = null;
    if (target === 'title') focusPanelTitle();
    else if (target === 'rail') document.querySelector<HTMLElement>('[data-testid="panel-rail-open"]')?.focus({ preventScroll: true });
  }, [open]);

  if (!open) {
    return (
      <div className="detail-panel-rail" data-testid="panel-rail" ref={railRef}>
        <button
          type="button"
          className="detail-panel-rail__btn"
          aria-expanded={false}
          aria-label={t('상세 정보 창 열기')}
          title={t('상세 정보 창 열기')}
          data-testid="panel-rail-open"
          onClick={() => {
            pending.current = 'title';
            setOpen(true);
          }}
        >
          <span aria-hidden="true">‹</span>
          <span className="detail-panel-rail__label" aria-hidden="true">
            {t('상세')}
          </span>
        </button>
      </div>
    );
  }
  return (
    <aside className="detail-panel detail-panel--empty detail-panel--side" aria-labelledby={PANEL_TITLE_ID} data-testid="detail-panel-empty">
      <div className="dp-head">
        <h2 id={PANEL_TITLE_ID} className="dp-empty-title" tabIndex={-1}>
          {t('상세 정보')}
        </h2>
        <button
          type="button"
          className="dp-close"
          aria-label={t('상세 정보 창 접기')}
          title={t('접기')}
          aria-expanded
          data-testid="panel-rail-close"
          onClick={() => {
            pending.current = 'rail';
            setOpen(false);
          }}
        >
          ›
        </button>
      </div>
      <p>{t('계통도에서 기기를 누르면 역할·자사 제품·데이터시트가 여기에 표시됩니다.')}</p>
      <p className="dp-muted">{t('키보드: Tab 으로 기기 이동, Enter 로 선택, Esc 로 닫기')}</p>
    </aside>
  );
}

/**
 * 우측 상세 패널 (모바일 ≤900px 에서는 하단 시트). 선택은 URL `?node=` 가 원본.
 * Esc·닫기 → 선택 해제 + 포커스를 그 노드로 복귀.
 */
export default function DetailPanel() {
  const selectedId = useSelectedNodeId();
  const selectNode = useSelectNode();
  const mode = useViewMode();
  // 고객 보기 (2026-12-03): 공백 판정·Gap 섹션·시장 동향(입찰) 숨김, 머리글은 고객용 문구
  const cv = useCustomerView();
  const isMobile = useMediaQuery(MOBILE_QUERY);
  const location = useLocation();
  const navigate = useNavigate();
  const navType = useNavigationType();
  // 모바일 시트 펼침 = 기록 항목의 state → 뒤로가기로 돌아오면 그때 펼침 상태 그대로, 새 기기를 열면 접힘
  // 압축 화면(창 높이 ≤600·넓게 보기)의 모바일 폭 = 하단 시트 대신 오른쪽 사이드 패널(AppLayout.css) →
  // 항상 펼친 상태, 시트 핸들·펼치기 버튼·접힌 머리글 없음. 휴대폰 세로는 넓게 보기여도 하단 시트(리뷰 M2)
  const { compact: compactDensity } = useCompactState();
  const sideSheet = isMobile && compactDensity;
  const savedSheet = (location.state as SheetHistoryState | null)?.sheet;
  const sheetSize: SheetSize = sideSheet ? 'full' : savedSheet === 'expanded' ? 'full' : savedSheet === 'half' ? 'half' : 'peek';
  const expanded = sideSheet || (isMobile && sheetSize !== 'peek');
  const setSheetSize = (v: SheetSize) => {
    const prev = (location.state ?? {}) as Record<string, unknown>;
    const sheet: SheetHistoryState['sheet'] = v === 'full' ? 'expanded' : v === 'half' ? 'half' : undefined;
    navigate({ pathname: location.pathname, search: location.search }, { replace: true, state: { ...prev, sheet } satisfies SheetHistoryState });
    announce(t('시트 크기: {size}', { size: SHEET_SIZE_NAME[v] }));
  };
  const setEmptyPanelOpen = useUiStore((s) => s.setEmptyPanelOpen);
  const panelRef = useRef<HTMLElement>(null);
  const keyRef = useRef(location.key);
  keyRef.current = location.key;
  /** 이번 선택에서 패널 제목으로 포커스를 옮겼는가 (안내 중복 방지) */
  const titleFocusedRef = useRef(false);
  const node = selectedId ? getDiagramModel().nodeById.get(selectedId) : undefined;

  /** 닫기(Esc·×) → 포커스를 원래 타일로 돌려주고, 그 타일이 화면(보이는 영역) 안에 들어오도록 팬 (B4) */
  const close = () => {
    const id = selectedId;
    setEmptyPanelOpen(false); // 닫으면 레일로 (빈 안내를 펼쳐 둔 채 기기를 골랐어도)
    selectNode(null);
    if (id)
      requestAnimationFrame(() => {
        focusNode(id);
        getDiagramController()?.revealNode(id);
      });
  };

  /** 패널 안 칩·버튼으로 선택을 바꿈 → 누른 칩은 새 목록에서 사라지므로 포커스를 새 기기의 패널 제목으로 */
  const selectFromPanel = (id: string) => {
    if (id === selectedId) {
      focusPanelTitle();
      return;
    }
    requestPanelFocus();
    selectNode(id);
  };
  const closeRef = useRef(close);
  closeRef.current = close;

  // Esc 수신은 패널이 DOM 에 붙는 커밋과 같은 시점에 등록 (useLayoutEffect) — useEffect 는 화면에 그린 뒤로 밀릴 수 있어
  // 패널이 보이자마자 누른 Esc 를 놓치는 경쟁이 있었다 (E2E 간헐 실패, docs/reviews/flaky-tests.md)
  useLayoutEffect(() => {
    if (!selectedId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      closeRef.current();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [selectedId]);

  // 새 기기 → 맨 위로, 뒤로가기로 돌아온 항목 → 그때 스크롤 위치. 선택(클릭·Enter)으로 열렸으면 제목으로 포커스
  useLayoutEffect(() => {
    const el = panelRef.current;
    const saved = navType === 'POP' && location.key !== 'default' ? panelScroll.get(location.key) : undefined;
    if (el) {
      if (el.scrollTo) el.scrollTo({ top: saved ?? 0 });
      else el.scrollTop = saved ?? 0;
    }
    titleFocusedRef.current = !!selectedId && takePanelFocusRequest() && focusPanelTitle();
    // location.key 는 선택과 함께 바뀌므로 선택 기준으로만 실행 (시트 펼침 replace 때 스크롤을 지우지 않게)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  // 레일에서 패널이 열리면 계통도 폭이 줄어든다 → 고른 타일이 가려지지 않게 다시 맞춘다 (P0-8, 이미 보이면 그대로). 열기 애니메이션은 CSS — 움직임 줄이기면 없음
  const hadNodeRef = useRef(false);
  const hasNode = !!node;
  useEffect(() => {
    const was = hadNodeRef.current;
    hadNodeRef.current = hasNode;
    if (!hasNode || was || isMobile || !selectedId) return;
    const id = selectedId;
    const raf = requestAnimationFrame(() => getDiagramController()?.revealNode(id));
    return () => cancelAnimationFrame(raf);
  }, [hasNode, selectedId, isMobile]);

  // 스크린리더 안내 (앱 공용 live region)
  const openedName = node ? (node.eq.abbr ?? node.eq.name) : null;
  // 제목으로 포커스를 옮겼으면 제목 낭독과 겹치므로 생략 (리뷰 S3)
  useEffect(() => {
    if (!openedName) return;
    if (titleFocusedRef.current) {
      titleFocusedRef.current = false;
      return;
    }
    announce(t('{name} 상세 열림', { name: openedName }));
  }, [selectedId, openedName]);

  // 접힌 하단 시트(요약)일 때만 실측 — 펼치면 비교 바는 숨고, 사이드 패널은 바와 겹치지 않음
  useSheetHeightVar(panelRef, !!node && isMobile && !sideSheet && !expanded);

  const onScroll = (e: React.UIEvent<HTMLElement>) => {
    savePanelScroll(keyRef.current, e.currentTarget.scrollTop);
  };

  if (!node) {
    if (isMobile) return null;
    return <EmptyPanel />;
  }

  const { eq } = node;
  const model = getDiagramModel();
  const mainNodeId = node.ref ? model.nodes.find((n) => n.eq.id === eq.id)?.id : undefined;
  // 참조 타일: 머리글 계층·전압 = 타일이 놓인 자리(밴드)·참조 라벨, 원래 기기 계층은 참조 안내에 "원래 위치"로 (T2 M5)
  const layerVoltage = model.layers.find((l) => l.id === node.layer)?.voltage;
  // 미국(UL) 계통: 기기 전압(국내 값 380/220V 등) 대신 놓인 계층 전압 (480Y/277V 등)
  const placeVoltage = node.ref ? (node.refLabel ?? layerVoltage) : getActiveGrid() === 'us' ? layerVoltage : eq.voltage;
  // 미국(UL) 계통: 노드 기기 정보가 미국 시장 제품 기준 사본 → 그 제품만 (market.ts)
  const products = getActiveGrid() === 'us' ? resolveProducts(eq) : productsForEquipment(eq.id);
  const family = useData().familyByEquipmentId.get(eq.id);
  const relatedCount = family?.products.length ?? 0;
  const anyPhoto = products.slice(0, MAX_PRODUCTS).some((p) => hasProductPhoto(p.id));
  const rep = representative(products);
  const gapView = !cv && mode === 'gap' && isGapCoverage(eq.coverage);
  const neutral = cv && isCustomerNeutral(eq.coverage);
  const variant = isMobile ? 'sheet' : 'side';
  const compact = isMobile && !expanded;

  const bottomSheet = isMobile && !sideSheet;

  return (
    <aside
      ref={panelRef}
      className={`detail-panel detail-panel--${variant}${expanded ? ' is-expanded' : ''}${bottomSheet ? ` is-${sheetSize}` : ''}`}
      data-testid="detail-panel"
      data-variant={variant}
      data-sheet={isMobile ? (sideSheet ? 'side' : 'bottom') : undefined}
      data-sheet-size={bottomSheet ? sheetSize : undefined}
      role={isMobile ? 'dialog' : 'complementary'}
      aria-modal={isMobile ? false : undefined}
      aria-labelledby={PANEL_TITLE_ID}
      onScroll={onScroll}
    >
      {bottomSheet && (
        // 손잡이 = 시트 크기 단계 버튼 (요약 → 반 → 전체 → 요약). 보이는 막대는 4px, 누르는 영역은 44px
        <button
          type="button"
          className="dp-handle"
          aria-label={t('시트 크기 바꾸기 (지금: {size})', { size: SHEET_SIZE_NAME[sheetSize] })}
          title={t('시트 크기 바꾸기')}
          data-testid="detail-sheet-handle"
          onClick={() => setSheetSize(SHEET_NEXT[sheetSize])}
        />
      )}
      {/* ① 머리: 썸네일 · 계층/전압 · 이름 · 상태 */}
      <div className={`dp-head${compact ? ' dp-head--compact' : ''}`}>
        <div className={`dp-head__thumb${compact ? '' : ' dp-head__thumb--side'}`}>
          <PanelHero eq={eq} compact={compact} />
        </div>
        <div className="dp-titlebox">
          <span className="dp-meta" data-testid="detail-meta">
            {layerTitle(node.layer)}
            {placeVoltage ? ` · ${placeVoltage}` : ''} · {node.ref ? t('중복 표시') : CATEGORY_LABELS[eq.category]}
          </span>
          <h2 id={PANEL_TITLE_ID} className="dp-title" data-testid="detail-title" tabIndex={-1}>
            {eq.name}
            {abbrShown(eq) && <span className="dp-abbr"> {eq.abbr}</span>}
          </h2>
          {neutral ? (
            <span className="dp-cv-pill" data-testid="detail-coverage-badge" data-cv="neutral">
              {customerPillText(eq.coverage, products.length, relatedCount)}
            </span>
          ) : (
            <CoverageBadge
              coverage={eq.coverage}
              variant="pill"
              label={cv ? customerPillText(eq.coverage, products.length, relatedCount) : pillText(eq.coverage, products.length, gapConfidence(eq) === 'confirmed', relatedCount)}
              testId="detail-coverage-badge"
            />
          )}
        </div>
        <button type="button" className="dp-close" aria-label={t('상세 정보 닫기')} title={t('닫기 (Esc)')} data-testid="detail-panel-close" onClick={close}>
          ×
        </button>
      </div>
      {/* 일부 보유·미보유 이유 (2026-12-07 사용자) — 접힌 시트에도 보이게 머리글 바로 아래. 고객 보기에서는 뺌 */}
      <CoverageReason eq={eq} testId="detail-reason" />

      {compact ? (
        // 접힌 시트 = 요약만: 머리글 + 설명 1~2줄 + 펼치기. 나머지 섹션은 렌더하지 않아 반쯤 잘린 채 누를 수 있는 요소가 없다
        <p className="dp-desc dp-desc--clamp" data-testid="detail-desc">
          {eq.description}
        </p>
      ) : (
        <>
          {/* ② 고정 버튼 줄 — 스크롤해도 패널 위에 붙어 있음 */}
          <div className="dp-actions" data-testid="detail-actions">
            <PanelCompareButton id={eq.id} name={eq.name} />
            {/* 2026-11-19 사용자: 너무 작음 → 주 버튼(CI 네이비 채움, 40px·터치 44px) */}
            <ButtonLink to={`/equipment/${eq.id}`} variant="primary" size="md" className="dp-eq-link" testId="detail-eq-link">
              {t('기기 상세 페이지 →')}
            </ButtonLink>
          </div>

          {node.ref && (
            <div className="dp-refnote" data-testid="detail-ref-note" role="note">
              <span>
                <b>{t('중복 표시')}</b>
                {node.refLabel ? ` · ${node.refLabel}` : ''} — {t('같은 기기가 계통에 한 번 더 나오는 자리라 개수에서는 뺍니다.')}
                <br />
                <span data-testid="detail-ref-origin">
                  {t('원래 위치:')} {layerTitle(eq.layer)}
                  {eq.voltage ? ` · ${eq.voltage}` : ''} · {CATEGORY_LABELS[eq.category]}
                </span>
              </span>
              {mainNodeId && (
                <button type="button" className="dp-refnote__go" data-testid="detail-ref-go" onClick={() => selectFromPanel(mainNodeId)}>
                  {t('원래 위치로 이동 →')}
                </button>
              )}
            </div>
          )}

          {/* ③ 자사 제품 목록 */}
          {/* 담당·일정 (사내 정보) — 제품별로 보므로 기기 전체에서는 자사 제품이 없는 기기(개발 중 등)만, 제품이 있어도 기기 단위 일정이 입력돼 있으면 표시 (2026-12-04·12-07 사용자) */}
          <MgmtSection equipmentId={eq.id} select={`equipment:${eq.id}`} onlyWithEntry={products.length > 0} />
          <section className="dp-section" aria-labelledby="dp-products-title">
            <h3 id="dp-products-title" className="dp-label">
              {products.length > 0 ? t('자사 제품 · {n}개', { n: products.length }) : relatedCount > 0 ? t('관련 제품 · {n}개', { n: relatedCount }) : t('자사 제품')}
            </h3>
            {products.length > 0 ? (
              <>
                <ul className="dp-products" data-testid="detail-product-list">
                  {products.slice(0, MAX_PRODUCTS).map((p) => {
                    const n = docsByProductId(p.id)?.docs.length ?? 0;
                    return (
                      <li key={p.id} className="dp-product-row">
                        <Link to={`/product/${p.id}`} className="dp-product" data-testid={`product-card-${p.id}`}>
                          {anyPhoto && (
                            <span className="dp-product__img" aria-hidden="true">
                              {hasProductPhoto(p.id) && <ProductVisual product={p} thumb size={36} />}
                            </span>
                          )}
                          <strong className="dp-product__name">{p.name}</strong>
                          <span className={n > 0 ? 'dp-product__docs' : 'dp-muted'}>{n > 0 ? t('자료 {n} →', { n }) : '→'}</span>
                        </Link>
                        <CompareToggle kind="product" id={p.id} name={p.name} variant="icon" />
                      </li>
                    );
                  })}
                </ul>
                {products.length > MAX_PRODUCTS && (
                  <Link to={`/equipment/${eq.id}`} className="dp-more">
                    {t('외 {n}개 — 기기 상세 페이지에서 모두 보기 →', { n: products.length - MAX_PRODUCTS })}
                  </Link>
                )}
              </>
            ) : neutral && eq.coverage !== 'partial' ? (
              <div className="dp-empty" data-testid="detail-empty-cv">
                <p>{t('별도 공급 기기입니다 — 다른 공급사 제품과 함께 구성합니다.')}</p>
              </div>
            ) : (
              <EmptyProducts eq={eq} testIdPrefix="detail" className="dp-empty" listClassName="dp-links" />
            )}
            {/* 시스템 기기: 제품(카테고리형)이 있어도 공식 제품군 설명·구성 모델은 함께 보여 줌 (2026-11-27) */}
            {products.length > 0 && family && <FamilyInfo family={family} prefix="detail" />}
          </section>

          {/* ④ 설명 — 1줄 요약, 펼치기 (기기가 바뀌면 다시 접힘) */}
          <PanelDescription key={eq.id} eq={eq} />

          {eq.affiliateName && (
            <p className="dp-affiliate">
              {t('계열사:')} <strong data-testid="detail-affiliate-name">{eq.affiliateName}</strong>
            </p>
          )}

          {/* 메모·판정 기록(판정 확정/후보·근거·공급 방식·확인·재확인 기한·근거 링크)은 화면에 표시하지 않음 — 2026-11-19 사용자: 전수 삭제 */}

          {gapView && <GapSections node={node} onSelect={selectFromPanel} />}

          {rep && (
            <section className="dp-section" aria-labelledby="dp-docs-title">
              <h3 id="dp-docs-title" className="dp-label">
                {t('데이터시트·매뉴얼')} <span className="dp-label__sub">· {rep.name}</span>
              </h3>
              <DocsList product={rep} max={5} testIdPrefix="detail-doc" />
            </section>
          )}

          <MarketCard equipmentId={eq.id} />

          <NeighborChips node={node} onSelect={selectFromPanel} />
        </>
      )}

      {bottomSheet && (
        // 시트 아래 버튼 줄 (고정). 요약: 비교 담기 + 더 보기(→반) / 반: 줄이기 + 전체 보기 / 전체: 시트 줄이기(→요약)
        <div className="dp-sheet-actions">
          {compact && <PanelCompareButton id={eq.id} name={eq.name} />}
          {compact && (
            // 접힌 시트에서도 기기 상세로 바로 (2026-11-19 사용자: 기기 상세 페이지가 안 들어가짐 — 펼쳐야만 보였음)
            <ButtonLink to={`/equipment/${eq.id}`} variant="primary" size="md" className="dp-sheet-eqlink" testId="detail-eq-link-sheet">
              {t('기기 상세 →')}
            </ButtonLink>
          )}
          {sheetSize === 'half' && (
            <button type="button" className="dp-shrink" data-testid="detail-sheet-shrink" onClick={() => setSheetSize('peek')}>
              {t('줄이기')}
            </button>
          )}
          <button
            type="button"
            className="dp-expand"
            aria-expanded={expanded}
            data-testid="detail-sheet-toggle"
            onClick={() => setSheetSize(SHEET_NEXT[sheetSize])}
          >
            {SHEET_TOGGLE_TEXT[sheetSize]}
          </button>
        </div>
      )}
    </aside>
  );
}
