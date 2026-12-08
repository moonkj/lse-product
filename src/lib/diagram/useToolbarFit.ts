/**
 * 계통도 도구줄이 한 줄에 다 들어가게 단계별로 줄이기 (2026-12-08 사용자: 아이패드·좁은 데스크톱에서 수급 알약이 오른쪽 '상세' 버튼 밑으로 밀려남).
 * 화면 폭 규칙(@container)만으로는 실시간 수급 알약이 있을 때·영문일 때를 다 맞출 수 없어, 실제로 넘치는지 재서 단계를 올린다.
 * 단계는 .dtool[data-fit] 에 "1 2 3"처럼 누적으로 단다 (CSS 는 [data-fit~='2'] 로 고름). 휴대폰(≤900px)은 '도구' 접기 배치라 쓰지 않음.
 */
import { useLayoutEffect, type RefObject } from 'react';

export const FIT_MAX = 5;

const overflows = (main: HTMLElement): boolean => {
  const r = main.getBoundingClientRect();
  const pad = parseFloat(getComputedStyle(main).paddingRight) || 0;
  const limit = r.right - pad + 0.5;
  if (main.scrollWidth > main.clientWidth + 1) return true;
  for (const c of Array.from(main.children)) {
    const cr = (c as HTMLElement).getBoundingClientRect();
    if (cr.width > 0 && cr.right > limit) return true;
  }
  return false;
};

export function useToolbarFit(root: RefObject<HTMLElement | null>, enabled: boolean) {
  useLayoutEffect(() => {
    const el = root.current;
    const main = el?.querySelector<HTMLElement>('.dtool__main');
    if (!el || !main || typeof ResizeObserver === 'undefined') return;
    let raf = 0;
    const set = (n: number) => {
      if (n <= 0) el.removeAttribute('data-fit');
      else el.setAttribute('data-fit', Array.from({ length: n }, (_, i) => String(i + 1)).join(' '));
    };
    const fit = () => {
      raf = 0;
      if (!enabled || window.innerWidth <= 900) {
        set(0);
        return;
      }
      let n = 0;
      set(0);
      while (n < FIT_MAX && overflows(main)) set(++n);
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(fit);
    };
    fit();
    const ro = new ResizeObserver(schedule);
    const watch = () => {
      ro.disconnect();
      ro.observe(main);
      for (const c of Array.from(main.querySelectorAll(':scope > *, :scope > * > *'))) ro.observe(c);
    };
    watch();
    // 수급 알약이 늦게 나타나거나 언어·선택 칩이 바뀌면 다시 잼
    const mo = new MutationObserver(() => {
      watch();
      schedule();
    });
    mo.observe(main, { childList: true, subtree: true, characterData: true });
    window.addEventListener('resize', schedule);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
      mo.disconnect();
      window.removeEventListener('resize', schedule);
    };
  }, [root, enabled]);
}
