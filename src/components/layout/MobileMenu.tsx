import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useUiStore } from '../../store/useUiStore';
import { applyTheme, currentTheme, type Theme } from '../../lib/theme';
import LangToggle from './LangToggle';
import QrButton from './QrButton';
import { UserMenuItems, UserSummary } from './UserMenu';
import { useAuth } from '../../lib/auth';
import { t } from '../../lib/i18n';
import { useCustomerView } from '../../lib/audience';
import { NAV, navSection } from './Header';
import { useNavHref } from '../../lib/diagram/grid';

/**
 * 휴대폰 헤더 ☰ 메뉴 (2026-11-23 UX 토론 P0) — 900px 이하에서는 헤더 화면 메뉴가 숨겨져 제품 조회·라인업 현황으로 갈 길이 없었다.
 * 모달 대화상자(<dialog>)라 열려 있는 동안 포커스가 메뉴 안에 머물고 Esc 로 닫힌다. 화면을 옮기면 자동으로 닫힌다.
 * 2026-12-03 정보 구조 검토: 항목마다 한 줄 설명(헤더 메뉴 툴팁과 같은 글), 전력시장 지표 추가, 관리자는 목록 맨 아래 작은 링크로.
 * 고객 보기에서는 내부 메뉴(라인업 현황·경쟁 대응)와 관리자를 숨긴다.
 */
const TEST_IDS: Record<string, string> = {
  '/': 'mmenu-home',
  '/products': 'mmenu-products',
  '/gap': 'mmenu-gap',
  '/builder': 'mmenu-builder',
  '/counter': 'mmenu-counter',
};

/** 메뉴 설명 '이름 — 설명' 에서 설명만 (영어도 같은 ' — ' 구분) */
const descOnly = (s: string) => {
  const i = s.indexOf(' — ');
  const d = i >= 0 ? s.slice(i + 3) : s;
  return d.charAt(0).toUpperCase() + d.slice(1); // 영어 설명은 문장 첫 글자 대문자

};

export default function MobileMenu() {
  const { pathname } = useLocation();
  const navHref = useNavHref();
  const customer = useCustomerView();
  const authOn = useAuth((s) => s.status === 'on' && !!s.user);
  const lowLevel = useAuth((s) => s.status === 'on' && (s.user?.level ?? 0) < 3);
  const section = navSection(pathname);
  const items = customer ? NAV.filter((m) => !m.internal) : NAV;
  const openGuide = useUiStore((s) => s.openGuide);
  const present = useUiStore((s) => s.present);
  const togglePresent = useUiStore((s) => s.togglePresent);
  const ref = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [theme, setTheme] = useState<Theme>(currentTheme);
  const nextTheme: Theme = theme === 'dark' ? 'light' : 'dark';

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal?.();
    if (!open && d.open) d.close();
  }, [open]);

  // 화면을 옮기면 닫기
  useEffect(() => setOpen(false), [pathname]);

  return (
    <>
      <button
        type="button"
        className="theme-toggle mmenu-toggle"
        aria-haspopup="dialog"
        aria-expanded={open}
        data-testid="mobile-menu-toggle"
        onClick={() => setOpen(true)}
      >
        <svg className="theme-toggle__icon" width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 7h16M4 12h16M4 17h16" />
        </svg>
        <span className="theme-toggle__label">{t('메뉴')}</span>
      </button>
      <dialog
        ref={ref}
        className="mmenu"
        aria-label={t('화면 메뉴')}
        data-testid="mobile-menu"
        onClose={() => setOpen(false)}
        onClick={(e) => {
          if (e.target === e.currentTarget) setOpen(false); // 바깥(배경) 누르면 닫기
        }}
      >
        <nav className="mmenu__panel" aria-label={t('화면')}>
          <div className="mmenu__head">
            <strong>{t('메뉴')}</strong>
            <button type="button" className="mmenu__close" onClick={() => setOpen(false)} aria-label={t('메뉴 닫기')} data-testid="mobile-menu-close">
              ×
            </button>
          </div>
          <ul className="mmenu__list">
            {items.map((l) => (
              <li key={l.to}>
                <Link to={navHref(l.to)} className="mmenu__link mmenu__link--2" aria-current={section === l.to ? 'page' : undefined} data-testid={TEST_IDS[l.to]} onClick={() => setOpen(false)}>
                  <span className="mmenu__name">{t(`${l.label}@@nav`)}</span>
                  <span className="mmenu__desc">{descOnly(t(l.desc))}</span>
                </Link>
              </li>
            ))}
            <li>
              <Link
                to="/market"
                className="mmenu__link mmenu__link--2"
                aria-current={pathname.startsWith('/market') ? 'page' : undefined}
                data-testid="mmenu-market"
                onClick={() => setOpen(false)}
              >
                <span className="mmenu__name">{t('전력시장 지표')}</span>
                <span className="mmenu__desc">{t('연간 전력 수요·설비·전원 구성 추이')}</span>
              </Link>
            </li>
            <li className="mmenu__sep" aria-hidden="true" />
            <li className="mmenu__present">
              {/* 넓게 보기 (C1) — 2026-12-24 리디자인으로 헤더에서 메뉴 안으로. 휴대폰 세로에서는 숨김(M2) */}
              <button
                type="button"
                className="mmenu__link mmenu__link--btn mmenu__toggle"
                aria-pressed={present}
                data-testid="present-toggle"
                title={present ? t('넓게 보기 끄기 — 사이드바·상세 패널 다시 펼치기') : t('넓게 보기 — 사이드바·빈 상세 패널을 접어 계통도를 넓게')}
                onClick={togglePresent}
              >
                <span>{t('넓게 보기')}</span>
                <span className="mmenu__state">{present ? t('켜짐') : t('꺼짐')}</span>
              </button>
            </li>
            <li>
              <button
                type="button"
                className="mmenu__link mmenu__link--btn"
                data-testid="help-toggle"
                onClick={() => {
                  setOpen(false);
                  window.setTimeout(openGuide, 120);
                }}
              >
                {t('이 화면 사용법 보기')}
              </button>
            </li>
            <li className="mmenu__qr">
              <span className="mmenu__langlabel">{t('휴대폰으로 열기')}</span>
              <QrButton />
            </li>
            <li>
              {/* 다크 모드 전환 — 버튼 글자 = 누르면 바뀔 모드 (WCAG 2.5.3) */}
              <button
                type="button"
                className="mmenu__link mmenu__link--btn"
                data-testid="theme-toggle"
                onClick={() => {
                  applyTheme(nextTheme);
                  setTheme(nextTheme);
                }}
              >
                {nextTheme === 'dark' ? t('다크 모드') : t('라이트 모드')}
              </button>
            </li>
            <li className="mmenu__lang">
              {/* 휴대폰 헤더에서 뺀 언어 선택 */}
              <span className="mmenu__langlabel">
                <span lang="ko">언어</span> · <span lang="en">Language</span>
              </span>
              <LangToggle className="lang-toggle--menu" where="menu" />
            </li>
            {authOn && (
              <li className="mmenu__user" data-testid="mmenu-user">
                <UserSummary />
                <UserMenuItems className="mmenu__link mmenu__link--btn" />
              </li>
            )}
          </ul>
          {/* 관리자 — 주 목록에서 빼고 맨 아래 작은 링크 (운영 담당 전용, 고객 보기에서는 숨김) */}
          {!customer && !lowLevel && (
            <p className="mmenu__foot">
              <Link to="/admin" className="mmenu__admin" data-testid="mmenu-admin" onClick={() => setOpen(false)}>
                {t('관리자')}
              </Link>
            </p>
          )}
        </nav>
      </dialog>
    </>
  );
}
