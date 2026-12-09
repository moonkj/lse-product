/**
 * 넓은 터치 화면(아이패드)의 '상세' 레일을 계통도 상자 위쪽 높이에 맞추는 값(--rail-top) 계산 (2026-12-09 사용자).
 * DOM 변경·창 크기 변경이 여러 번 와도 한 프레임에 한 번만 잰다 (코드 리뷰 2026-12-09 — 지도 이동 중 매번 레이아웃 강제).
 * 계통도 영역(#diagram-viewport)이 나중에 생기거나 없어지는 경우를 잡으려고 #main 아래 변경은 계속 지켜본다.
 * 반환값: 감시를 멈추는 함수.
 */
export function watchRailTop(rail: HTMLElement): () => void {
  let raf = 0;
  let stopped = false;
  const update = () => {
    raf = 0;
    if (stopped) return;
    const vp = document.getElementById('diagram-viewport');
    if (!vp) {
      rail.style.removeProperty('--rail-top');
      return;
    }
    const d = Math.round(vp.getBoundingClientRect().top - rail.getBoundingClientRect().top);
    if (d > 0) rail.style.setProperty('--rail-top', `${d}px`);
    else rail.style.removeProperty('--rail-top');
  };
  const schedule = () => {
    if (!stopped && !raf) raf = requestAnimationFrame(update);
  };
  update();
  window.addEventListener('resize', schedule);
  const vp = document.getElementById('diagram-viewport');
  const ro = typeof ResizeObserver !== 'undefined' && vp?.parentElement ? new ResizeObserver(schedule) : null;
  if (ro && vp?.parentElement) ro.observe(vp.parentElement);
  const mo = new MutationObserver(schedule);
  mo.observe(document.getElementById('main') ?? document.body, { childList: true, subtree: true });
  return () => {
    stopped = true;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    window.removeEventListener('resize', schedule);
    ro?.disconnect();
    mo.disconnect();
  };
}
