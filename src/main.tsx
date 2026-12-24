import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import './styles/tokens.css';
import './styles/global.css';
import App, { prefetchPages } from './App';
// 2026-12-24 애플 스타일 리디자인 — 토큰·헤더를 덮으므로 다른 스타일보다 뒤에
import './styles/redesign.css';
import { currentLang, useLang } from './lib/i18n';
import { loadEnglish } from './lib/i18n/load';
import RootErrorBoundary from './components/common/RootErrorBoundary';
import { useAuth } from './lib/auth';
// 배포 직후 페이지 조각 로드 실패는 PageErrorBoundary 가 새 버전으로 자동 새로고침 (사양·색인처럼 앱이 스스로 안내하는 실패는 그대로)

// 로그인한 사람·레벨 (2026-12-08) — 그리기와 함께 묻는다 (기다리지 않음)
void useAuth.getState().load();

const root = document.getElementById('root');
if (!root) throw new Error('#root 요소가 없습니다');

// 영어로 열면 영어 사전·데이터를 먼저 받고 그림 (실패하면 한국어로)
const ready = currentLang() === 'en' ? loadEnglish().catch(() => useLang.setState({ lang: 'ko' })) : Promise.resolve();
void ready.then(() => createRoot(root).render(
  <StrictMode>
    <RootErrorBoundary>
      <HashRouter>
        <App />
      </HashRouter>
    </RootErrorBoundary>
  </StrictMode>,
));

// 첫 화면을 그린 뒤 한가할 때 다른 페이지 조각을 미리 받아 둔다 (자동 배포 뒤 이동 실패 방지)
const idle = (cb: () => void) => {
  if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(cb, { timeout: 5000 });
  else setTimeout(cb, 2000);
};
// 영어로 열었으면 영어 사전·데이터를 받은 뒤에 미리 받기 (먼저 불린 화면 모듈이 영어 캐시를 한국어로 채우지 않게)
window.addEventListener('load', () => void ready.then(() => idle(prefetchPages)), { once: true });
