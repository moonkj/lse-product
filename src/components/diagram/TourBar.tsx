/**
 * 발표 모드 · 계층 투어 (2026-12-01) — 고객 미팅에서 L1 → L7·연계를 차례로 넘기며 설명.
 * 시작하면 전체화면(가능할 때) + 첫 계층으로 이동·강조. ◀ ▶ 또는 키보드 ←/→·Space, Esc 로 끝.
 */
import { t } from '../../lib/i18n';
import { useEffect } from 'react';
import { create } from 'zustand';
import type { DiagramModel } from '../../lib/diagram/model';
import { getDiagramController } from '../../lib/diagram/view';
import { announce } from '../../lib/announce';
import { isCustomerView, useCustomerView } from '../../lib/audience';

export const useTour = create<{ step: number | null; start: () => void; stop: () => void; go: (n: number) => void }>((set) => ({
  step: null,
  start: () => set({ step: 0 }),
  stop: () => set({ step: null }),
  go: (n) => set({ step: n }),
}));

export default function TourBar({ model }: { model: DiagramModel }) {
  const { step, stop, go } = useTour();
  const cv = useCustomerView();
  const layers = model.layers;
  const total = layers.length;
  useEffect(() => {
    if (step === null) return;
    const l = layers[step];
    if (!l) return;
    const c = getDiagramController();
    c?.jumpToLayer(l.id);
    setTimeout(() => c?.focusLayer(l.id), 350);
    const s = model.layerStats.get(l.id);
    // 고객 보기에서는 보유 비율을 읽지 않음 (2026-12-03)
    announce(`${step + 1}/${total} ${l.label}${s && !isCustomerView() ? ` — ${t('보유 {owned}/{total}', { owned: s.owned, total: s.total })}` : ''}`);
  }, [step, layers, model, total]);
  useEffect(() => {
    if (step === null) return;
    document.documentElement.classList.add('is-presenting');
    const el = document.documentElement;
    if (!document.fullscreenElement && el.requestFullscreen) el.requestFullscreen().catch(() => {});
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') {
        e.preventDefault();
        useTour.getState().go(Math.min(total - 1, (useTour.getState().step ?? 0) + 1));
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        useTour.getState().go(Math.max(0, (useTour.getState().step ?? 0) - 1));
      } else if (e.key === 'Escape') {
        useTour.getState().stop();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [step === null, total]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (step !== null) return;
    document.documentElement.classList.remove('is-presenting');
    if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
  }, [step]);
  if (step === null) return null;
  const l = layers[step];
  const s = model.layerStats.get(l.id);
  const pct = s && s.total ? Math.round((s.owned / s.total) * 100) : 0;
  return (
    <div className="dtour" role="region" aria-label={t('계층 투어')} data-testid="tour-bar">
      <button type="button" className="dtour__btn" onClick={() => go(Math.max(0, step - 1))} disabled={step === 0} aria-label={t('이전 계층')}>
        ◀
      </button>
      <div className="dtour__info">
        <span className="dtour__step">
          {step + 1} / {total}
        </span>
        <b className="dtour__name" data-testid="tour-name">
          {l.id.startsWith('L') ? `${l.id} ` : ''}
          {l.label}
        </b>
        {s && !cv && (
          <span className="dtour__stat" data-testid="tour-stat">
            {t('보유 {owned}/{total}', { owned: s.owned, total: s.total })} ({pct}%){s.gaps ? ` · ${t('보완 필요 {n}', { n: s.gaps })}` : ''}
          </span>
        )}
      </div>
      <button type="button" className="dtour__btn" onClick={() => go(Math.min(total - 1, step + 1))} disabled={step === total - 1} aria-label={t('다음 계층')} data-testid="tour-next">
        ▶
      </button>
      <button type="button" className="dtour__close" onClick={stop} data-testid="tour-stop">
        {t('끝내기')}
      </button>
    </div>
  );
}
