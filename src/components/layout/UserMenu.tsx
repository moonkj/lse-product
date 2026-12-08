/**
 * 로그인한 사람 (2026-12-08) — 헤더 아이콘 버튼 + 펼침(아이디·레벨, 비밀번호 바꾸기, 로그아웃). 로그인이 꺼져 있으면 그리지 않음.
 * 휴대폰(≤600px)에서는 헤더에서 빼고 ☰ 메뉴 안에 같은 항목(UserMenuItems)을 둔다.
 * 비밀번호 바꾸기·로그아웃은 서버 화면(/auth/*)이라 앱 밖으로 이동한다 (로그아웃은 POST — 다른 사이트가 링크로 로그아웃시키지 못하게).
 */
import { useEffect, useId, useRef, useState } from 'react';
import { useAuth } from '../../lib/auth';
import { t } from '../../lib/i18n';

export function UserMenuItems({ className = 'umenu__item' }: { className?: string }) {
  return (
    <>
      <a href="/auth/password" className={className} data-testid="user-password">
        {t('비밀번호 바꾸기')}
      </a>
      <form method="post" action="/auth/logout" className="umenu__form">
        <button type="submit" className={className} data-testid="user-logout">
          {t('로그아웃')}
        </button>
      </form>
    </>
  );
}

export function UserSummary() {
  const user = useAuth((s) => s.user);
  if (!user) return null;
  return (
    <span className="umenu__who" data-testid="user-summary">
      <b>{user.name || user.id}</b>
      <span className="umenu__meta">
        {user.id} · {t(user.levelLabel)} ({t('{n}레벨', { n: user.level })})
      </span>
    </span>
  );
}

export default function UserMenu() {
  const status = useAuth((s) => s.status);
  const user = useAuth((s) => s.user);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);
  if (status !== 'on' || !user) return null;
  return (
    <div className="umenu" ref={box}>
      <button
        type="button"
        className="theme-toggle umenu__btn"
        aria-expanded={open}
        aria-controls={id}
        title={`${user.name || user.id} · ${t(user.levelLabel)}`}
        onClick={() => setOpen((v) => !v)}
        data-testid="user-menu"
      >
        <svg className="theme-toggle__icon" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="8" r="4" />
          <path d="M4 21a8 8 0 0 1 16 0" />
        </svg>
        <span className="theme-toggle__label">{t('내 계정')}</span>
      </button>
      {open && (
        <div className="umenu__pop" id={id}>
          <UserSummary />
          <UserMenuItems />
        </div>
      )}
    </div>
  );
}
