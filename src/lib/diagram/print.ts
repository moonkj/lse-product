/**
 * 전체 계통도 한 장 인쇄.
 *  - 인쇄 직전(beforeprint)에 계통도 전체(model.width × height)가 용지 한 장에 들어가는 배율을 --print-scale 로 넣는다.
 *    배율은 종이 폭(210mm, 여백 8mm)에 딱 맞추고, 세로가 길면 용지를 그만큼 길게 한 장으로 (2026-12-08).
 *  - 툴바 "인쇄" 버튼은 아직 받지 않은 타일 사진(data-src)을 모두 받은 뒤 인쇄 대화상자를 연다.
 *    Ctrl/Cmd+P 로 바로 인쇄하면 화면 밖 사진이 빠질 수 있다.
 *  - 실제 숨김·배치는 DiagramCanvas.css 의 @media print.
 */

/** 인쇄 폭 (A4 폭 210mm − 여백 8mm×2) — CSS px(96dpi) */
const PAGE_W = 733;
/** 맨 위 제목·범례 줄 높이 */
export const PRINT_HEADER_H = 40;

/**
 * 2026-12-08 사용자: "인쇄시 계통도가 종이 폭에 안맞게 인쇄되는데 폭에 딱 맞게" — 배율은 종이 폭에 맞춘다.
 * 계통도가 세로로 길어 A4 한 장 높이를 넘으면 쪽을 나누지 않고 그 길이만큼 긴 한 장(폭 210mm)으로 만든다 (printPageMm).
 */
export function printScale(width: number, _height?: number): number {
  void _height;
  return PAGE_W / width;
}
const PX_PER_MM = 96 / 25.4;
const MARGIN_MM = 8;
/** 인쇄 용지 높이(mm) — A4(297mm) 이상, 계통도 전체가 한 장에 들어가는 길이 */
export function printPageMm(width: number, height: number): number {
  const contentPx = PRINT_HEADER_H + height * printScale(width, height);
  return Math.max(297, Math.ceil(contentPx / PX_PER_MM + 2 * MARGIN_MM + 1));
}

/** 인쇄 배율·용지 크기를 문서에 반영 (beforeprint 에서 호출) */
export function applyPrintScale(width: number, height: number): void {
  const s = printScale(width, height);
  const root = document.documentElement.style;
  root.setProperty('--print-scale', String(s));
  root.setProperty('--print-w', `${Math.ceil(width * s)}px`);
  root.setProperty('--print-h', `${Math.ceil(height * s)}px`);
  let st = document.getElementById('print-page-size') as HTMLStyleElement | null;
  if (!st) {
    st = document.createElement('style');
    st.id = 'print-page-size';
    document.head.appendChild(st);
  }
  st.textContent = `@media print { @page { size: 210mm ${printPageMm(width, height)}mm; margin: ${MARGIN_MM}mm; } }`;
}

function waitImage(img: HTMLImageElement): Promise<void> {
  if (img.complete && img.naturalWidth > 0) return Promise.resolve();
  return new Promise((resolve) => {
    img.addEventListener('load', () => resolve(), { once: true });
    img.addEventListener('error', () => resolve(), { once: true });
  });
}

/** 계통도 사진을 모두 받은 뒤(최대 timeoutMs) 인쇄 대화상자를 연다 */
export async function printDiagram(root: ParentNode = document, timeoutMs = 4000): Promise<void> {
  const imgs = [...root.querySelectorAll<HTMLImageElement>('.diagram__inner img')];
  for (const img of imgs) {
    if (img.dataset.src && !img.getAttribute('src')) img.src = img.dataset.src;
  }
  await Promise.race([
    Promise.all(imgs.map(waitImage)),
    new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
  ]);
  window.print();
}
