import { t } from '../../lib/i18n';
import { useFlowOn, useSetFlow } from '../../lib/diagram/flow';
import { useViewMode } from '../../lib/diagram/url';
import { announce } from '../../lib/announce';
import './flow.css';

/**
 * 도구줄 토글 [⚡ 흐름] — 전기 흐름 애니메이션 켜기/끄기 (기본 켜짐 = 전체 전력선, 기기를 고르면 그 상·하류만. 끄면 주소 `?flow=0`).
 * 5초 넘게 움직이는 표현의 정지 수단을 겸한다(WCAG 2.2.2). Gap 보기에서는 흐름을 그리지 않으므로 비활성.
 */
export default function FlowToggle() {
  const on = useFlowOn();
  const setFlow = useSetFlow();
  const gap = useViewMode() === 'gap';
  const title = gap ? t('보완 필요 보기에서는 전기 흐름을 표시하지 않습니다') : on ? t('전기 흐름 끄기') : t('전기 흐름 켜기 — 기기를 고르면 그 기기의 상류·하류만');
  return (
    <button
      type="button"
      className="dflow-toggle"
      aria-pressed={on && !gap}
      aria-disabled={gap || undefined}
      title={title}
      data-testid="flow-toggle"
      onClick={() => {
        if (gap) return;
        setFlow(!on);
        announce(on ? t('전기 흐름 끔') : t('전기 흐름 켬'));
      }}
    >
      <span aria-hidden="true">⚡</span><span className="dflow-toggle__label"> {t('흐름')}</span>
    </button>
  );
}
