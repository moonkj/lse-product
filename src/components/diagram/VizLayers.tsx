/**
 * 계통도 비주얼라이제이션 보강 (2026-12-01 UX/UI 토론)
 *  - OverviewSummary: 크게 축소(개요 단계)하면 계층마다 이름·보유율을 큰 글씨로
 *  - MarketBadges: '시장 신호' 켜면 최근 입찰·뉴스가 걸린 기기 타일에 건수 배지
 *  - HoverPreview: 마우스를 기기 타일에 잠시 올리면 자사 제품 사진·보유 상태 미리보기 (클릭 없이 훑기)
 */
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { create } from 'zustand';
import { productImageUrl, resolveProducts } from '../../data/load';
import type { DiagramModel } from '../../lib/diagram/model';
import { useView } from '../../lib/diagram/view';
import { TILE_H, TILE_W } from '../../lib/diagram/geometry';
import { COVERAGE_LABELS } from '../../lib/labels';
import { marketForEquipment } from '../../lib/market/feed';
import './viz.css';

// ── 시장 신호 켜기/끄기 (이 브라우저에 기억) ──
const MKEY = 'lse-market-overlay';
const readOn = () => {
  try {
    return localStorage.getItem(MKEY) === '1';
  } catch {
    return false;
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

// ── 개요 단계 계층 요약 ──
export const OverviewSummary = memo(function OverviewSummary({ model }: { model: DiagramModel }) {
  return (
    <div className="doverview" aria-hidden="true">
      {model.layers.map((l) => {
        const r = model.layerRect.get(l.id);
        const s = model.layerStats.get(l.id);
        if (!r || !s) return null;
        const pct = s.total ? Math.round((s.owned / s.total) * 100) : 0;
        return (
          <div key={l.id} className="doverview__card" style={{ left: r.x, top: r.y, width: r.w, height: r.h, ['--band-accent' as string]: `var(--band-accent-${l.id.toLowerCase()})` }}>
            <span className="doverview__name">
              {l.id.startsWith('L') ? `${l.id} ` : ''}
              {l.label}
            </span>
            <span className="doverview__pct">
              보유 {s.owned}/{s.total} · {pct}%{s.gaps ? ` · 보완 ${s.gaps}` : ''}
            </span>
          </div>
        );
      })}
    </div>
  );
});

// ── 시장 신호 배지 ──
export const MarketBadges = memo(function MarketBadges({ model }: { model: DiagramModel }) {
  const on = useMarketOverlay((s) => s.on);
  const counts = useMemo(() => {
    if (!on) return [];
    const now = new Date();
    return model.nodes
      .map((n) => {
        const m = marketForEquipment(n.eq.id, now);
        return { n, bids: m.openBids.length, news: m.news.length };
      })
      .filter((x) => x.bids + x.news > 0);
  }, [on, model]);
  if (!on) return null;
  return (
    <div className="dmarket" data-testid="market-badges">
      {counts.map(({ n, bids, news }) => (
        <span
          key={n.id}
          className="dmarket__badge"
          style={{ left: n.x + TILE_W / 2 - 8, top: n.y - TILE_H / 2 - 12 }}
          title={`${n.title}: 진행 중 입찰 ${bids}건 · 최근 뉴스 ${news}건`}
          data-testid={`market-badge-${n.id}`}
        >
          {bids > 0 && <b>입찰 {bids}</b>}
          {news > 0 && <i>뉴스 {news}</i>}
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
  const vw = window.innerWidth;
  const left = Math.min(hover.x, vw - 290);
  const top = Math.min(Math.max(8, hover.y), window.innerHeight - 220);
  return (
    <div className="dhover" style={{ left, top }} role="tooltip" data-testid="hover-preview">
      <div className="dhover__head">
        <b>{n.eq.abbr ? `${n.eq.abbr} ${n.eq.name}` : n.eq.name}</b>
        <span className={`dhover__cov dhover__cov--${n.coverage}`}>{COVERAGE_LABELS[n.coverage]}</span>
      </div>
      {products.length > 0 ? (
        <ul className="dhover__products">
          {products.map((p) => {
            const img = productImageUrl(p.id, true);
            return (
              <li key={p.id}>
                <span className="dhover__pic">{img ? <img src={img} alt="" /> : <i>사진 없음</i>}</span>
                <span className="dhover__name">{p.name}</span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="dhover__none">자사 개별 제품 없음</p>
      )}
      <p className="dhover__hint">눌러서 상세 보기</p>
    </div>
  );
}
