/**
 * 떠 있는 상자를 마우스로 끌어 옮기기 (2026-12-08 사용자: "하단 플로팅 탭은 마우스로 끌어서 이동할 수 있게").
 * 상자 바탕이나 손잡이를 끌면 옮겨지고 (버튼·링크·입력칸 위에서는 원래 동작), 부모 영역 밖으로는 나가지 않는다.
 * 옮긴 자리는 이 브라우저에 기억 (storageKey). 손잡이를 두 번 누르면 처음 자리로.
 */
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';

type Pos = { x: number; y: number };
const read = (key: string): Pos => {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? 'null') as Pos | null;
    return v && Number.isFinite(v.x) && Number.isFinite(v.y) ? v : { x: 0, y: 0 };
  } catch {
    return { x: 0, y: 0 };
  }
};

export function useDragMove<T extends HTMLElement>(storageKey: string) {
  const ref = useRef<T>(null);
  const [pos, setPos] = useState<Pos>(() => read(storageKey));
  const lastDown = useRef(0);
  const drag = useRef<{ sx: number; sy: number; ox: number; oy: number; id: number; moved: boolean } | null>(null);

  /** 부모 안에 머물도록 이동량 조정 */
  const clamp = useCallback((p: Pos): Pos => {
    const el = ref.current;
    const parent = el?.offsetParent as HTMLElement | null;
    if (!el || !parent) return p;
    const pr = parent.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    // 지금 이동량을 뺀 원래 자리
    const baseL = r.left - pos.x;
    const baseT = r.top - pos.y;
    const x = Math.min(pr.right - r.width - baseL, Math.max(pr.left - baseL, p.x));
    const y = Math.min(pr.bottom - r.height - baseT, Math.max(pr.top - baseT, p.y));
    return { x: Math.round(x), y: Math.round(y) };
  }, [pos.x, pos.y]);

  // 화면 크기가 바뀌어 밖으로 나가면 다시 안으로
  useEffect(() => {
    const fix = () => setPos((p) => clamp(p));
    window.addEventListener('resize', fix);
    return () => window.removeEventListener('resize', fix);
  }, [clamp]);

  const onPointerDown = (e: ReactPointerEvent<T>) => {
    if (e.button !== 0 || e.pointerType === 'touch') return;
    if ((e.target as HTMLElement).closest('button:not([data-drag-handle]), a, input, select, textarea, label')) return;
    // 손잡이 두 번 누르기 = 처음 자리 (포인터를 잡으면 dblclick 이 손잡이로 가지 않아 직접 셈)
    if ((e.target as HTMLElement).closest('[data-drag-handle]')) {
      const now = Date.now();
      if (now - lastDown.current < 400) {
        lastDown.current = 0;
        reset();
        return;
      }
      lastDown.current = now;
    }
    drag.current = { sx: e.clientX, sy: e.clientY, ox: pos.x, oy: pos.y, id: e.pointerId, moved: false };
    // 누르는 순간 잡아 둔다 — 안 그러면 상자 밖으로 나간 움직임을 받지 못함
    try {
      ref.current?.setPointerCapture(e.pointerId);
    } catch {
      /* 잡을 수 없는 포인터 */
    }
  };
  const onPointerMove = (e: ReactPointerEvent<T>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.sx;
    const dy = e.clientY - d.sy;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    if (!d.moved) {
      d.moved = true;
      ref.current?.classList.add('is-dragging');
    }
    e.preventDefault();
    setPos(clamp({ x: d.ox + dx, y: d.oy + dy }));
  };
  const end = (e: ReactPointerEvent<T>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    ref.current?.classList.remove('is-dragging');
    if (d.moved) {
      setPos((p) => {
        try {
          localStorage.setItem(storageKey, JSON.stringify(p));
        } catch {
          /* 무시 */
        }
        return p;
      });
    }
  };
  const reset = () => {
    setPos({ x: 0, y: 0 });
    try {
      localStorage.removeItem(storageKey);
    } catch {
      /* 무시 */
    }
  };

  return {
    ref,
    moved: pos.x !== 0 || pos.y !== 0,
    reset,
    style: pos.x || pos.y ? { transform: `translate(${pos.x}px, ${pos.y}px)` } : undefined,
    handlers: { onPointerDown, onPointerMove, onPointerUp: end, onPointerCancel: end },
  };
}
