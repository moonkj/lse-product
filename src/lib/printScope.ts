/**
 * 인쇄 범위 (2026-12-03 전문가 검토 P0 — 계통도 밖 화면을 인쇄하면 빈 종이).
 *  - 계통도 한 장 인쇄 규칙(DiagramCanvas.css)은 html[data-print='map'] 일 때만 걸린다.
 *    인쇄 직전(beforeprint)에 화면에 계통도(.diagram__inner)가 있고 수요처 체크리스트 인쇄(data-print-preset)가 아니면 'map',
 *    그 밖은 'page' — 끝나면(afterprint) 지운다.
 *  - 다른 화면 인쇄 머리글(styles/print.css 의 body::before): body[data-print-head] = 제품맵 이름 · 화면 제목 · 날짜 · 언어.
 *    인쇄 대화상자 없이 PDF 로 저장하는 경우(beforeprint 없음)도 있어 제목이 바뀔 때마다 미리 채워 둔다.
 *  - CustomerToggle(헤더, 늘 마운트)이 이 모듈을 불러온다.
 */
import { currentLang, t } from './i18n';

function printHead(): string {
  const lang = currentLang();
  const date = new Date().toLocaleDateString(lang === 'en' ? 'en-US' : 'ko-KR', { year: 'numeric', month: 'short', day: 'numeric' });
  const app = t('LS ELECTRIC 전력계통 제품맵');
  // 문서 제목 = '화면 이름 · 앱 이름' (labels.pageTitle) → 화면 이름만
  const title = document.title.split(' · ')[0].trim();
  return [app, title && title !== app ? title : '', date, lang.toUpperCase()].filter(Boolean).join('  ·  ');
}

export function updatePrintHead(): void {
  if (typeof document === 'undefined' || !document.body) return;
  document.body.dataset.printHead = printHead();
}

export function beforePrint(): void {
  const html = document.documentElement;
  const map = !html.dataset.printPreset && !!document.querySelector('.app-shell .diagram__inner');
  html.dataset.print = map ? 'map' : 'page';
  updatePrintHead();
}

export function afterPrint(): void {
  delete document.documentElement.dataset.print;
}

let installed = false;
export function installPrintScope(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('beforeprint', beforePrint);
  window.addEventListener('afterprint', afterPrint);
  // 인쇄 미디어로 바뀔 때도 (일부 브라우저는 beforeprint 를 늦게 보냄)
  window.matchMedia?.('print').addEventListener?.('change', (e) => {
    if (e.matches) beforePrint();
    else afterPrint();
  });
  const watch = () => {
    updatePrintHead();
    const title = document.querySelector('title');
    if (title && typeof MutationObserver !== 'undefined') new MutationObserver(updatePrintHead).observe(title, { childList: true, characterData: true, subtree: true });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch, { once: true });
  else watch();
  window.addEventListener('hashchange', () => setTimeout(updatePrintHead, 0));
}

installPrintScope();
