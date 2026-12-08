/**
 * 떠 있는 상자를 마우스로 끌어 옮기기 (2026-12-08 사용자: "하단 플로팅 탭은 마우스로 끌어서 이동할 수 있게").
 * 상자 바탕이나 손잡이를 끌면 옮겨지고 (버튼·링크·입력칸 위에서는 원래 동작), 부모 영역 밖으로는 나가지 않는다.
 * 옮긴 자리는 이 브라우저에 기억 (storageKey). 손잡이를 두 번 누르면 처음 자리로.
 * 2026-12-08 사용자: "PC에서는 마우스로 꾹 눌러서 이동, 모바일은 범례로 묶음" — 마우스만, 버튼 위에서 눌러 끌어도 옮겨지고 그 클릭은 막는다.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';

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
  const eatClick = useRef(false);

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

  // 상자 크기가 바뀌면(접힌 '범례' 버튼 ↔ 펼친 범례) 밖으로 나가지 않게 다시 맞춤 — 끄는 중에는 건너뜀
  useLayoutEffect(() => {
    if (drag.current || (pos.x === 0 && pos.y === 0)) return;
    const c = clamp(pos);
    if (c.x !== pos.x || c.y !== pos.y) setPos(c);
  });

  // 화면 크기가 바뀌어 밖으로 나가면 다시 안으로
  useEffect(() => {
    const fix = () => setPos((p) => clamp(p));
    window.addEventListener('resize', fix);
    return () => window.removeEventListener('resize', fix);
  }, [clamp]);

  const onPointerDown = (e: ReactPointerEvent<T>) => {
    // 휴대폰(터치)은 옮기지 않음 — 범례는 '범례' 버튼으로 접혀 있음 (2026-12-08 사용자)
    if (e.pointerType === 'touch') return;
    if (e.button !== 0) return;
    // 새로 누르면 지난 끌기의 '클릭 먹기'는 끝 (끌기 뒤 클릭이 안 생긴 경우 다음 클릭을 먹지 않게)
    eatClick.current = false;
    // 버튼 위에서 눌러도 끌면 옮겨짐 (4px 넘게 움직이면 옮기기, 그대로 떼면 원래 클릭) — 입력칸·링크만 제외
    if ((e.target as HTMLElement).closest('a, input, select, textarea')) return;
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
    // 누르는 순간 잡아 둔다 — 안 그러면 상자 밖으로 나간 움직임을 받지 못함.
    // 단 버튼 위에서 누르면 잡지 않는다: 잡으면 클릭이 버튼이 아닌 상자로 가서 그냥 누르기가 먹통 → 움직이기 시작할 때 잡음
    if (!(e.target as HTMLElement).closest('button:not([data-drag-handle])')) capture(e.pointerId);
  };
  const capture = (id: number) => {
    try {
      if (!ref.current?.hasPointerCapture(id)) ref.current?.setPointerCapture(id);
    } catch {
      /* 잡을 수 없는 포인터 */
    }
  };
  const onPointerMove = (e: ReactPointerEvent<T>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.sx;
    const dy = e.clientY - d.sy;
    if (dx || dy) capture(e.pointerId);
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
    // 끌어서 옮겼으면 뗄 때 생기는 클릭(버튼 누름)을 먹음
    if (d.moved) {
      eatClick.current = true;
      window.setTimeout(() => (eatClick.current = false), 500);
    }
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
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: end,
      onPointerCancel: end,
      onClickCapture: (e: ReactMouseEvent<T>) => {
        if (eatClick.current) {
          eatClick.current = false;
          e.preventDefault();
          e.stopPropagation();
        }
      },
    },
  };
}
