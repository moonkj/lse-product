import { t } from '../../lib/i18n';
import { useAudience } from '../../lib/audience';
// 인쇄 범위(계통도 / 다른 화면)와 다른 화면 인쇄 모양 — 헤더에 늘 마운트되는 이 파일에서 한 번 불러온다 (2026-12-03)
import '../../lib/printScope';
import '../../styles/print.css';

/**
 * 고객 보기 스위치 (2026-12-03) — 켜면 라인업 공백·'개발 필요'·입찰 배지·경쟁 비교·내부 담당자/일정을 숨김.
 * 켜져 있는 동안 버튼이 강조되어 지금 고객 보기임을 알 수 있음.
 */
export default function CustomerToggle({ className = '' }: { className?: string }) {
  const on = useAudience((s) => s.customer);
  const setOn = useAudience((s) => s.setCustomer);
  return (
    <button
      type="button"
      className={`theme-toggle cust-toggle ${on ? 'is-on' : ''} ${className}`}
      aria-pressed={on}
      title={on ? t('심플 보기 끄기 — 라인업 공백·경쟁 비교 등 내부 정보 다시 보기') : t('심플 보기 — 라인업 공백·개발 필요·입찰·경쟁 비교 같은 내부 정보를 숨김')}
      onClick={() => setOn(!on)}
      data-testid="customer-toggle"
    >
      {/* 내부 정보 숨김 = 빗금 친 눈 (2026-12-09 사용자: 사람 모양은 기능과 맞지 않음) */}
      <svg className="theme-toggle__icon" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" data-icon="eye-off">
        <path d="M10.6 5.1A9.8 9.8 0 0 1 12 5c5 0 9 4.5 10 7a13.4 13.4 0 0 1-2.6 3.6" />
        <path d="M6.6 6.6C4.3 8 2.7 10.2 2 12c1 2.5 5 7 10 7a9.6 9.6 0 0 0 5.4-1.6" />
        <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
        <path d="M3 3l18 18" />
      </svg>
      <span className="theme-toggle__label">{t('심플 보기')}</span>
    </button>
  );
}
