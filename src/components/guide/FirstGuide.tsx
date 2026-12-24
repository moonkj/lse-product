import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useUiStore } from '../../store/useUiStore';
import { t } from '../../lib/i18n';
import { useLocation } from 'react-router-dom';
import { useHomeView } from '../../lib/diagram/url';
import { useCustomerView } from '../../lib/audience';
import { useFeature } from '../../lib/features';
import './guide.css';


/**
 * 화면 길잡이 — 말풍선 2~4단계 (2026-11-23 첫 화면, 2026-12-03 화면별로 확장).
 * 계통도: 자사 보유 기기 → 수요처(선택 사항) → 보기 전환 → 다른 메뉴 소개. 다른 화면은 그 화면의 핵심 2~3단계.
 * 배치를 밀지 않는 떠 있는 말풍선으로 해당 요소를 가리킨다. 화면을 어둡게 덮지 않고 대상만 테두리로 강조.
 * 처음 주소로 처음 온 사람에게만 계통도에서 자동으로 열리고, 닫으면 다시 안 뜬다.
 * 헤더 '사용법' 버튼은 화면을 옮기지 않고 지금 화면의 길잡이를 연다 (2026-12-03 전문가 검토 — 다른 화면에서 누르면 계통도로 튕겨 나감).
 */
interface Step {
  /** 가리킬 요소 (여럿이면 처음 보이는 것, 쉼표로 후보 나열). 못 찾으면 화면 아래 가운데 */
  target: string;
  title: string;
  body: string;
  /** 휴대폰·좁은 화면(≤900px)용 본문 — 상세가 오른쪽이 아니라 아래 시트로 열릴 때 */
  bodyNarrow?: string;
}

export type GuideRoute = 'home' | 'products' | 'gap' | 'builder' | 'counter' | 'other';

/** 계통도(계통맵·카드 보기) 3단계 — 마지막 '다른 메뉴' 단계는 guideSteps 가 붙인다 */
export const GUIDE_STEPS: Step[] = [
  {
    // 자사 보유 기기(초록 ✓)를 가리킨다 — 안내는 우리가 갖춘 제품 중심 (2026-11-23 사용자). 카드 보기면 첫 카드
    target: '.dnode[data-coverage="owned"]:not([data-ref="true"]), .scard',
    title: '기기를 눌러 자사 제품을 확인하세요',
    body: '초록 ✓ 표시가 LS ELECTRIC 보유 기기입니다. 누르면 오른쪽에 자사 제품과 카탈로그·선정 포인트가 나옵니다. 아래 범례의 "보유"를 누르면 보유 기기만 또렷하게 보입니다.',
    bodyNarrow: '초록 ✓ 표시가 LS ELECTRIC 보유 기기입니다. 누르면 아래에 자사 제품과 카탈로그·선정 포인트가 나옵니다.',
  },
  {
    target: '[data-testid="preset-trigger"]',
    title: '필요하면 수요처를 골라 보세요',
    body: '꼭 고르지 않아도 됩니다. 데이터센터·반도체·병원 같은 수요처를 고르면 그 현장에 필요한 기기가 필수·이중화·선택으로 표시됩니다.',
  },
  {
    target: '[data-testid="view-switch"]',
    title: '보는 방식을 바꿔 보세요',
    body: '도면·카드로 바꿔 보거나, 옆의 계통 예시에서 국내 표준·데이터센터(국내)·미국(UL)을 고를 수 있습니다. 모델명은 위 검색창에서 바로 찾습니다.',
  },
];

const MENU_STEP: Step = {
  target: '.app-nav, [data-testid="mobile-menu-toggle"]',
  title: '다른 메뉴도 둘러보세요',
  body: '제품 조회: 이름·형식명으로 자사 제품 찾기 · 라인업 현황: 보유·미보유를 한 표로 · 단선도 그리기: 단선도를 그리고 자사 제품으로 구성 · 경쟁 대응: 경쟁사 기사에 맞설 자사 제품 찾기',
};
/** 고객 보기 — 내부 메뉴(라인업 현황·경쟁 대응)는 빼고 소개 */
const MENU_STEP_CUSTOMER: Step = {
  ...MENU_STEP,
  body: '제품 조회: 이름·형식명으로 자사 제품 찾기 · 단선도 그리기: 단선도를 그리고 자사 제품으로 구성',
};

const ROUTE_STEPS: Record<Exclude<GuideRoute, 'home' | 'other'>, Step[]> = {
  products: [
    {
      target: '#pfil, [data-testid="pfil-toggle"]',
      title: '필터로 좁혀 보세요',
      body: '사업·단계·전압 등급으로 좁히고, 위 검색창에 제품명·형식명·옵션명을 넣어 찾습니다.',
    },
    {
      target: '[data-testid="compare-tray"], [data-testid^="compare-toggle-"]',
      title: '비교에 담아 나란히 보세요',
      body: '제품 카드의 "제품 비교에 담기"로 최대 4개까지 담으면 아래 비교 바에서 바로 나란히 비교합니다.',
    },
  ],
  gap: [
    {
      target: '.gx-kpis',
      title: '한눈에 보는 라인업',
      body: '보유율과 보완 필요·다른 방식으로 공급·개발 중 기기 수를 먼저 봅니다.',
    },
    {
      target: '[data-testid="gap-heatmap"]',
      title: '히트맵에서 칸을 눌러 보세요',
      body: '계층 × 기기 범주별 보유율입니다. 칸을 누르면 그 칸의 보유 제품과 보유가 필요한 기기가 바로 아래에 나옵니다.',
    },
    {
      target: '[data-testid="gap-list"]',
      title: '목록에서 기기별로 확인하세요',
      body: '보유하지 않았거나 일부만 보유한 기기를 우선 검토·검토·다른 방식으로 공급·개발 중으로 나눠 보여 줍니다. CSV로 내려받을 수도 있습니다.',
    },
  ],
  builder: [
    {
      target: '[data-testid="draw-preset"]',
      title: '예시 단선도에서 시작하세요',
      body: '예시를 불러오면 전원·모선·반이 놓인 단선도가 열립니다. 빈 캔버스에서 상자를 놓고 선으로 이어 직접 그려도 됩니다.',
    },
    {
      target: '[data-testid="draw-panel-open"], [data-testid="draw-canvas"]',
      title: '반을 눌러 안을 구성하세요',
      body: '반을 고르면 그 안에 들어갈 차단기·계측기 등을 자사 제품으로 넣을 수 있습니다.',
    },
    {
      target: '[data-testid="draw-review"]',
      title: '검토하고 내보내세요',
      body: '"검토"로 잘못 이은 곳과 고칠 방법을 확인하고, 제품 목록을 본 뒤 그림·CSV·공유 링크로 내보냅니다.',
    },
  ],
  counter: [
    {
      target: '[data-testid="counter-input"]',
      title: '경쟁사 기사를 붙여 넣으세요',
      body: '기사 제목·본문이나 주소를 넣으면 기사에 나온 경쟁사 제품과 기기를 읽어 냅니다.',
    },
    {
      target: '[data-testid="counter-results"], [data-testid="counter-sample"]',
      title: '대응할 자사 제품을 확인하세요',
      body: '읽은 기기마다 맞설 수 있는 자사 제품과 대응 가능 여부가 나옵니다. 예시 기사를 눌러 먼저 살펴봐도 됩니다.',
    },
    {
      target: '[data-testid="counter-mode-spec"]',
      title: '사양·파일로도 찾아보세요',
      body: '경쟁사 형식명이나 사양(정격 전류·차단 용량 등), 사양서 파일로 비슷한 자사 제품을 찾습니다.',
    },
  ],
};

/** 지금 주소 → 길잡이 종류 */
export function guideRouteOf(pathname: string): GuideRoute {
  if (pathname === '/' || pathname === '') return 'home';
  if (pathname.startsWith('/products') || pathname.startsWith('/compare')) return 'products';
  if (pathname.startsWith('/gap')) return 'gap';
  if (pathname.startsWith('/builder')) return 'builder';
  if (pathname.startsWith('/counter')) return 'counter';
  return 'other';
}

/** 화면별 단계 — 계통도는 3단계 + 다른 메뉴 소개, 그 밖의 화면(기기·제품 상세 등)은 다른 메뉴 소개만 */
export function guideSteps(route: GuideRoute, customer = false, specFinder = true): Step[] {
  const menu = customer ? MENU_STEP_CUSTOMER : MENU_STEP;
  if (route === 'home') return [...GUIDE_STEPS, menu];
  if (route === 'other') return [menu];
  // 관리자 기능 설정에서 사양·파일로 찾기를 끄면 그 안내도 뺌 (2026-12-08)
  if (!specFinder) return ROUTE_STEPS[route].filter((s) => s.target !== '[data-testid="counter-mode-spec"]');
  return ROUTE_STEPS[route];
}

const GAP = 12;
const POP_W = 320;

function visible(el: Element): boolean {
  const r = el.getBoundingClientRect();
  if (!(r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < window.innerHeight && r.right > 0 && r.left < window.innerWidth)) return false;
  // 계통도 안 타일은 계통도 칸(잘려 보이는 영역) 안에 온전히 있어야 함 — 휴대폰에서 칸 밖 타일을 가리켜
  // 강조 테두리가 검색창 위에 그려지던 문제 (2026-12-08 모바일 검토)
  const clip = el.closest('#diagram-viewport');
  if (clip) {
    const c = clip.getBoundingClientRect();
    return r.left >= c.left && r.right <= c.right && r.top >= c.top && r.bottom <= c.bottom;
  }
  return true;
}

function findTarget(sel: string): Element | null {
  return [...document.querySelectorAll(sel)].find(visible) ?? null;
}

type Place = { top: number; left: number; ring: DOMRect | null; above: boolean };

function placeFor(el: Element | null, popH: number): Place {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const w = Math.min(POP_W, vw - 32);
  if (!el) return { top: vh - popH - 24, left: (vw - w) / 2, ring: null, above: false };
  const r = el.getBoundingClientRect();
  const below = r.bottom + GAP + popH <= vh - 8;
  const top = below ? r.bottom + GAP : Math.max(8, r.top - GAP - popH);
  const left = Math.min(Math.max(16, r.left + r.width / 2 - w / 2), vw - w - 16);
  return { top, left, ring: r, above: !below };
}

export default function FirstGuide() {
  const open = useUiStore((s) => s.guideOpen);
  const close = useUiStore((s) => s.closeGuide);
  const { pathname } = useLocation();
  useHomeView(); // 계통맵 ↔ 카드 보기가 바뀌면 다시 재기
  const customer = useCustomerView();
  const route = guideRouteOf(pathname);
  const specFinder = useFeature('specFinder');
  const steps = useMemo(() => guideSteps(route, customer, specFinder), [route, customer, specFinder]);
  const [step, setStep] = useState(0);
  const [place, setPlace] = useState<Place | null>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);

  const measure = useCallback(() => {
    const s = steps[Math.min(step, steps.length - 1)];
    setPlace(placeFor(findTarget(s.target), popRef.current?.offsetHeight ?? 180));
  }, [step, steps]);

  useEffect(() => {
    if (open) setStep(0);
  }, [open]);

  // 화면을 옮기면 닫는다 (다른 화면 단계로 이어 보이지 않게)
  const lastPath = useRef(pathname);
  useEffect(() => {
    if (lastPath.current === pathname) return;
    lastPath.current = pathname;
    if (useUiStore.getState().guideOpen) close();
  }, [pathname, close]);

  useLayoutEffect(() => {
    if (!open) return;
    measure();
    // 계통도가 막 그려지는 중이면 대상 위치가 늦게 정해진다 → 잠시 뒤 한 번 더
    const t = window.setTimeout(measure, 300);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [open, measure]);

  useEffect(() => {
    if (!open) return;
    // 계통도가 그려지며 포커스를 옮기는 경우가 있어 한 박자 뒤에 '다음' 버튼으로
    const t = window.setTimeout(() => nextRef.current?.focus(), 60);
    return () => window.clearTimeout(t);
  }, [open, step]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, close]);

  if (!open) return null;
  const at = Math.min(step, steps.length - 1);
  const s = steps[at];
  const last = at === steps.length - 1;
  return (
    <>
      {place?.ring && (
        <div
          className="fguide__ring"
          aria-hidden="true"
          style={{ top: place.ring.top - 4, left: place.ring.left - 4, width: place.ring.width + 8, height: place.ring.height + 8 }}
        />
      )}
      <div
        ref={popRef}
        className={`fguide${place?.above ? ' fguide--above' : ''}`}
        role="dialog"
        aria-modal="false"
        aria-labelledby="fguide-title"
        aria-describedby="fguide-body"
        data-testid="first-guide"
        data-step={at + 1}
        data-route={route}
        style={place ? { top: place.top, left: place.left } : { visibility: 'hidden' }}
      >
        <p className="fguide__count">
          {t('사용법')} {at + 1}/{steps.length}
        </p>
        <h2 id="fguide-title" className="fguide__title">
          {t(s.title)}
        </h2>
        <p id="fguide-body" className="fguide__body">
          {t(s.bodyNarrow && window.innerWidth <= 900 ? s.bodyNarrow : s.body)}
        </p>
        <div className="fguide__actions">
          <button type="button" className="fguide__skip" onClick={close} data-testid="first-guide-close">
            {last ? t('닫기') : t('건너뛰기')}
          </button>
          <span className="fguide__spacer" />
          {at > 0 && (
            <button type="button" className="fguide__btn" onClick={() => setStep((v) => v - 1)} data-testid="first-guide-prev">
              {t('이전')}
            </button>
          )}
          <button
            ref={nextRef}
            type="button"
            className="fguide__btn fguide__btn--primary"
            onClick={() => (last ? close() : setStep((v) => v + 1))}
            data-testid="first-guide-next"
          >
            {last ? t('시작하기') : t('다음')}
          </button>
        </div>
      </div>
    </>
  );
}
