/**
 * 계통도 비주얼라이제이션 보강 (2026-12-01 UX/UI 토론)
 *  - MarketBadges: '시장 신호' 켜면 최근 입찰·뉴스가 걸린 기기 타일에 건수 배지
 *  - HoverPreview: 마우스를 기기 타일에 잠시 올리면 자사 제품 사진·보유 상태 미리보기 (클릭 없이 훑기)
 */
import { t } from '../../lib/i18n';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { create } from 'zustand';
import { productImageUrl, resolveProducts } from '../../data/load';
import type { DiagramModel } from '../../lib/diagram/model';
import { useView } from '../../lib/diagram/view';
import { TILE_H, TILE_W } from '../../lib/diagram/geometry';
import { COVERAGE_LABELS, coverageReason, coverageReasonLabel, eqLabel } from '../../lib/labels';
import { marketCounts } from '../../lib/market/feed';
import './viz.css';

// ── 시장 신호 켜기/끄기 (이 브라우저에 기억) ──
const MKEY = 'lse-market-overlay';
const readOn = () => {
  try {
    // 기본은 켬 — 사용자가 끈 경우('0')에만 끔 (2026-12-01 사용자)
    return localStorage.getItem(MKEY) !== '0';
  } catch {
    return true;
  }
};
export const useMarketOverlay = create<{ on: boolean; setOn: (v: boolean) => void }>((set) => ({
  on: readOn(),
  setOn: (v) => {
    try {
      localStorage.setItem(MKEY, v ? '1' : '0');
    } catch {
      /* 메모리로만 */
    }
    set({ on: v });
  },
}));

// ── 시장 신호 배지 ──
export const MarketBadges = memo(function MarketBadges({ model }: { model: DiagramModel }) {
  const on = useMarketOverlay((s) => s.on);
  const counts = useMemo(() => {
    if (!on) return [];
    const counts = marketCounts(new Date());
    return model.nodes
      .map((n) => ({ n, bids: counts.get(n.eq.id)?.bids ?? 0, news: counts.get(n.eq.id)?.news ?? 0 }))
      .filter((x) => x.bids + x.news > 0);
  }, [on, model]);
  if (!on) return null;
  return (
    <div className="dmarket" data-testid="market-badges">
      {counts.map(({ n, bids, news }) => (
        <span
          key={n.id}
          className="dmarket__badge"
          style={{ left: n.x + TILE_W / 2, top: n.y - TILE_H / 2 - 3 }}
          title={t('{name}: 진행 중 입찰 {bids}건 · 최근 뉴스 {news}건', { name: n.title, bids, news })}
          data-testid={`market-badge-${n.id}`}
        >
          {/* 타일 위 테두리 바로 위·오른쪽 끝에 붙고, 확대·축소와 상관없이 화면에서 같은 크기 (타일의 보유 표시와 겹치지 않게) */}
          <span className="dmarket__chips">
            {bids > 0 && <b>{t('입찰 {n}', { n: bids })}</b>}
            {news > 0 && <i>{t('뉴스 {n}', { n: news })}</i>}
          </span>
        </span>
      ))}
    </div>
  );
});

// ── 호버 미리보기 ──
export function HoverPreview({ model, hostRef }: { model: DiagramModel; hostRef: React.RefObject<HTMLElement | null> }) {
  const [hover, setHover] = useState<{ id: string; x: number; y: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const scale = useView((s) => Math.round(s.scale * 100));
  useEffect(() => {
    const host = hostRef.current;
    if (!host || !window.matchMedia?.('(hover: hover) and (pointer: fine)').matches) return;
    const over = (e: PointerEvent) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>('.dnode[data-node-id]');
      clearTimeout(timer.current);
      if (!el) return setHover(null);
      const id = el.dataset.nodeId!;
      timer.current = setTimeout(() => {
        const r = el.getBoundingClientRect();
        setHover({ id, x: r.right + 8, y: r.top });
      }, 450);
    };
    const leave = () => {
      clearTimeout(timer.current);
      setHover(null);
    };
    host.addEventListener('pointerover', over);
    host.addEventListener('pointerleave', leave);
    host.addEventListener('pointerdown', leave);
    host.addEventListener('wheel', leave, { passive: true });
    return () => {
      clearTimeout(timer.current);
      host.removeEventListener('pointerover', over);
      host.removeEventListener('pointerleave', leave);
      host.removeEventListener('pointerdown', leave);
      host.removeEventListener('wheel', leave);
    };
  }, [hostRef]);
  useEffect(() => setHover(null), [scale]);
  if (!hover) return null;
  const n = model.nodeById.get(hover.id);
  if (!n) return null;
  const products = resolveProducts(n.eq).slice(0, 3);
  const reason = coverageReason(n.eq);
  const vw = window.innerWidth;
  const left = Math.min(hover.x, vw - 290);
  const top = Math.min(Math.max(8, hover.y), window.innerHeight - (reason ? 320 : 240));
  return (
    <div className="dhover" style={{ left, top }} role="tooltip" data-testid="hover-preview">
      <div className="dhover__head">
        <b>{eqLabel(n.eq)}</b>
        <span className={`dhover__cov dhover__cov--${n.coverage}`}>{COVERAGE_LABELS[n.coverage]}</span>
      </div>
      {products.length > 0 ? (
        <ul className="dhover__products">
          {products.map((p) => {
            const img = productImageUrl(p.id, true);
            return (
              <li key={p.id}>
                <span className="dhover__pic">{img ? <img src={img} alt="" /> : <i>{t('사진 없음')}</i>}</span>
                <span className="dhover__name">{p.name}</span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="dhover__none">{t('자사 개별 제품 없음')}</p>
      )}
      {/* 일부 보유·미보유는 왜 그런지 한 줄 (2026-12-07 사용자: 배지는 '일부 보유'인데 이유가 안 보임). 고객 보기에서는 CSS 로 숨김 */}
      {reason && (
        <p className="dhover__reason" data-testid="hover-reason">
          <b className="dhover__reason-label">{coverageReasonLabel(n.coverage)}</b>
          {reason}
        </p>
      )}
      <p className="dhover__hint">{t('눌러서 상세 보기')}</p>
    </div>
  );
}
