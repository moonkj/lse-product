import { Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import Header from './Header';
import LayerNav from './LayerNav';
import DetailPanel from '../panel/DetailPanel';
import PageErrorBoundary from '../common/PageErrorBoundary';
import CompareTray, { useCompareTrayVisible } from '../compare/CompareTray';
import { useData } from '../../data/load';
import { MOBILE_QUERY, useHomeView, useMediaQuery } from '../../lib/diagram/url';
import LiveRegion from './LiveRegion';
import PanelResizer from './PanelResizer';
import { shellGrid, useCompactDensity, usePanelRail } from './shellLayout';
import { useRouteFocus } from './useRouteFocus';
import './AppLayout.css';
import { setActiveGrid, useGrid } from '../../lib/diagram/grid';
import FirstGuide from '../guide/FirstGuide';
import { useUiStore } from '../../store/useUiStore';
import { t } from '../../lib/i18n';
import { useCustomerView } from '../../lib/audience';

/** 지연 로딩되는 페이지 청크를 받는 동안 */
function PageLoading() {
  return (
    <p className="app-main__loading" role="status">
      {t('화면을 불러오는 중…')}
    </p>
  );
}

const ADMIN_KEY = 'lse-admin-visible';
const ADMIN_UNLOCK_KEY = 'lse-admin-unlocked';
const INTRO_KEY = 'lse-mobile-intro-dismissed';

/**
 * 관리자 버튼을 보일지 (2026-12-03 전문가 검토: 고객·일반 사용자에게 '관리자'가 늘 보여 혼란) —
 * 이 탭에서 주소에 ?admin=1 을 쓴 적이 있거나, 관리자 화면에 들어갔거나(잠금 해제 포함) 할 때만. 탭을 닫으면 다시 숨김.
 */
export function adminButtonVisible(pathname: string): boolean {
  try {
    const qs = new URLSearchParams(window.location.search).get('admin');
    const hs = new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('admin');
    if (qs === '1' || hs === '1' || pathname.startsWith('/admin')) sessionStorage.setItem(ADMIN_KEY, '1');
    return sessionStorage.getItem(ADMIN_KEY) === '1' || !!sessionStorage.getItem(ADMIN_UNLOCK_KEY);
  } catch {
    return pathname.startsWith('/admin');
  }
}

function readFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

/**
 * 휴대폰 첫 방문 한 줄 소개 (2026-12-03) — 데스크톱 말풍선 길잡이는 계통맵 사이드바가 있을 때만 떠서
 * 휴대폰(카드 보기가 기본)에서는 아무 안내가 없었다. 닫으면 이 브라우저에 기억.
 */
function MobileIntro({ onClose }: { onClose: () => void }) {
  return (
    <div className="mintro" role="note" data-testid="mobile-intro">
      <p className="mintro__text">{t('LS ELECTRIC 전력기기를 전압 계층별로 찾아보는 도구입니다. 카드를 눌러 자사 제품을 보세요.')}</p>
      <button type="button" className="mintro__close" onClick={onClose} aria-label={t('소개 닫기')} data-testid="mobile-intro-close">
        ×
      </button>
    </div>
  );
}

export default function AppLayout() {
  useData(); // 데이터 검증을 렌더 중에 실행 → 실패 시 RootErrorBoundary 가 표시
  const { pathname } = useLocation();
  const trayVisible = useCompareTrayVisible();
  const isMobile = useMediaQuery(MOBILE_QUERY);
  const { compact } = useCompactDensity();
  const panelState = usePanelRail();
  useRouteFocus();

  // 화면을 옮기면 본문 스크롤을 맨 위로 (스크롤 컨테이너 .app-main 이 라우트 사이에 유지되므로)
  // 화면 전환은 본문만 짧게 페이드 (2026-12-01: View Transitions 는 화면 전체를 캡처해 무거운 계통도에서 멈춘 듯 보여 교체).
  // opacity 만 — transform 은 안쪽 fixed 요소의 기준을 바꾸므로 쓰지 않는다
  const firstRoute = useRef(true);
  useLayoutEffect(() => {
    const main = document.getElementById('main');
    main?.scrollTo?.({ top: 0, left: 0 });
    if (firstRoute.current) {
      firstRoute.current = false;
      return;
    }
    if (!main?.animate || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    main.animate([{ opacity: 0.35 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' });
  }, [pathname]);

  // 상세 패널은 계통도(/)에서만 — 선택은 ?node= 로 표현
  const onHome = pathname === '/';
  const showPanel = onHome;
  // 사이드바(계층 바로가기·범례)는 계통도(제품·Gap 모드)에서만 (C1). 제품·기기·비교·공백 표 화면은 본문을 넓게
  // 단계별 보기(?view=stage)는 열 자체가 계층 묶음이라 사이드바를 숨긴다
  const homeView = useHomeView();
  // 계통 종류(?grid=) — 자식(계통도·사이드바·상세 패널)이 getDiagramModel 로 읽기 전에 맞춘다
  setActiveGrid(useGrid());
  const showNav = onHome && homeView === 'map';
  const navRow = showNav && (isMobile || compact);
  // 모바일은 패널이 고정 위치(시트/사이드)라 열 없음
  // 넓은 화면: 패널 열은 늘 있다 — 빈 패널은 약 28px 레일(P0-8), 기기를 고르면 마지막에 끌어 둔 폭. 밀도(압축)와 무관
  const panelCol = showPanel && !isMobile;
  const panelRail = panelCol && panelState === 'rail';
  const navSide = showNav && !navRow;
  const grid = shellGrid({ navSide, navRow, panelCol, notice: false }); // 시작 카드 띠 제거(디자이너 토론 P0-6) — notice 줄 없음

  // 헤더 실제 높이 → --app-header-h (모바일 가로 사이드 패널의 top 기준)
  useLayoutEffect(() => {
    const el = document.querySelector<HTMLElement>('.app-header');
    if (!el) return;
    const apply = () => document.documentElement.style.setProperty('--app-header-h', `${Math.round(el.getBoundingClientRect().height)}px`);
    apply();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // 첫 화면 길잡이: 처음 주소(파라미터 없음)로 처음 온 사람에게만, 계통맵이 그려진 뒤 자동으로 (공유 링크로 온 사람은 방해하지 않음)
  const guideSeen = useUiStore((s) => s.startCardDismissed);
  const entryClean = useUiStore((s) => s.entryClean);
  const openGuide = useUiStore((s) => s.openGuide);
  useEffect(() => {
    if (!showNav || guideSeen || !entryClean) return;
    const t = window.setTimeout(openGuide, 800);
    return () => window.clearTimeout(t);
  }, [showNav, guideSeen, entryClean, openGuide]);

  // 휴대폰 첫 방문 소개 — 계통도(카드·도면 보기)에서만. 길잡이를 이미 닫은(본) 사람에게는 띄우지 않음
  const [introDismissed, setIntroDismissed] = useState(() => readFlag(INTRO_KEY));
  const showIntro = isMobile && onHome && !introDismissed && !guideSeen;
  const dismissIntro = () => {
    try {
      localStorage.setItem(INTRO_KEY, '1');
    } catch {
      /* 저장 불가 — 이번만 닫힘 */
    }
    setIntroDismissed(true);
  };

  const customer = useCustomerView();
  const showAdmin = !customer && adminButtonVisible(pathname);

  const skipToMain = (e: React.MouseEvent) => {
    // HashRouter 에서 href="#main" 은 라우트로 해석되므로 기본 동작을 막고 포커스만 이동
    e.preventDefault();
    const target = document.getElementById('diagram-viewport') ?? document.getElementById('main');
    target?.focus();
  };

  return (
    <div
      className={`app-shell${showPanel ? '' : ' app-shell--no-panel'}${onHome ? ' app-shell--home' : ''}${trayVisible ? ' app-shell--tray' : ''}${compact ? ' app-shell--compact' : ''}${navRow ? ' app-shell--navrow' : ''}${showNav ? '' : ' app-shell--no-nav'}${navSide ? '' : ' app-shell--no-navside'}${panelCol ? '' : ' app-shell--no-panelcol'}${panelRail ? ' app-shell--panel-rail' : ''}`}
      style={{ '--shell-cols': grid.cols, '--shell-rows': grid.rows, '--shell-areas': grid.areas } as React.CSSProperties}
      data-testid="app-shell"
      data-density={compact ? 'compact' : 'default'}
    >
      <a href="#main" className="skip-link" data-testid="skip-to-diagram" onClick={skipToMain}>
        {pathname === '/' ? t('계통도로 건너뛰기') : t('본문으로 건너뛰기')}
      </a>
      <Header />
      {showNav && <LayerNav />}
      <main className={`app-main${showIntro ? ' app-main--intro' : ''}`} id="main" tabIndex={-1}>
        {showIntro && <MobileIntro onClose={dismissIntro} />}
        <PageErrorBoundary resetKey={pathname}>
          <Suspense fallback={<PageLoading />}>
            <Outlet />
          </Suspense>
        </PageErrorBoundary>
      </main>
      {showPanel && <DetailPanel />}
      {panelCol && !panelRail && <PanelResizer />}
      <CompareTray />
      {/* 길잡이는 모든 화면 — 헤더 '사용법'이 지금 화면의 단계를 연다. 자동으로 여는 것은 첫 계통맵만(위 효과) */}
      <FirstGuide />
      {/* 관리자 = 화면 오른쪽 맨 아래 작은 버튼 (2026-11-23 사용자: 헤더 메뉴에서 이동).
          2026-12-03: ?admin=1 로 연 탭·관리자 화면을 다녀온 탭에서만 보임, 고객 보기에서는 숨김. 휴대폰은 ☰ 메뉴 맨 아래 */}
      {showAdmin && (
        <Link to="/admin" className="admin-corner" data-testid="admin-link" title={t('관리자 — 제품맵 편집')}>
          <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-4-4L4 16v4z" />
            <path d="M13.5 6.5l4 4" />
          </svg>
          {t('관리자')}
        </Link>
      )}
      <LiveRegion />
    </div>
  );
}
