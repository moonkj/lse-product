import { useEffect, useRef } from 'react';
import { t, useLang, type Lang } from '../../lib/i18n';
import { announce } from '../../lib/announce';

/**
 * 언어 선택 KO / EN (2026-12-02 사용자: "KO/EN 이렇게 버튼 만들어줘")
 * 두 버튼 중 지금 언어가 눌린 상태(aria-pressed). 누르면 화면 전체가 그 언어로 다시 그려짐.
 * 다시 그린 뒤에도 키보드 초점은 같은 자리(헤더 또는 ☰ 메뉴)의 새 언어 버튼에 두고, 바뀐 언어를 알림 (페르소나 검토: 초점이 body 로 빠짐)
 */
const OPTIONS: { lang: Lang; label: string; name: string }[] = [
  { lang: 'ko', label: 'KO', name: '한국어' },
  { lang: 'en', label: 'EN', name: 'English' },
];
const FOCUS_KEY = 'lse-lang-focus';

export default function LangToggle({ className = '', where = 'hdr' }: { className?: string; where?: 'hdr' | 'menu' }) {
  const lang = useLang((s) => s.lang);
  const setLang = useLang((s) => s.setLang);
  const ref = useRef<HTMLDivElement>(null);

  // 언어를 바꿔 다시 그려진 직후: 같은 자리의 지금 언어 버튼에 초점
  useEffect(() => {
    let want: string | null = null;
    try {
      want = sessionStorage.getItem(FOCUS_KEY);
    } catch {
      /* 무시 */
    }
    if (want !== where) return;
    try {
      sessionStorage.removeItem(FOCUS_KEY);
    } catch {
      /* 무시 */
    }
    // ☰ 메뉴는 다시 그리면 닫히므로 메뉴 버튼에 초점
    const id = requestAnimationFrame(() =>
      (where === 'menu'
        ? document.querySelector<HTMLButtonElement>('[data-testid="mobile-menu-toggle"]')
        : ref.current?.querySelector<HTMLButtonElement>(`[data-testid="lang-${lang}"]`)
      )?.focus(),
    );
    announce(lang === 'en' ? 'Switched to English' : '한국어로 바뀜');
    return () => cancelAnimationFrame(id);
  }, [lang, where]);

  return (
    <div ref={ref} className={`lang-toggle ${className}`} role="group" aria-label={t('언어')} data-testid="lang-toggle">
      {OPTIONS.map((o) => (
        <button
          key={o.lang}
          type="button"
          className="lang-toggle__btn"
          aria-pressed={lang === o.lang}
          lang={o.lang}
          title={o.name}
          onClick={() => {
            if (o.lang === lang) return;
            try {
              sessionStorage.setItem(FOCUS_KEY, where);
            } catch {
              /* 무시 */
            }
            void setLang(o.lang);
          }}
          data-testid={`lang-${o.lang}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
