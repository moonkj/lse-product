import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * 영어 사전 조각 미리 받기 (성능 2026-12-03) — index.html 머리 스크립트의 자리표시 __EN_BUNDLE__ 을
 * 빌드된 영어 묶음 조각 경로로 바꾼다. 영어 사용자는 첫 그리기 전에 <link rel="modulepreload"> 로 그 조각을 함께 받는다.
 * 개발 서버에서는 자리표시가 그대로 남고 스크립트가 건너뛴다.
 */
function enBundlePreload(): Plugin {
  return {
    name: 'lse-en-bundle-preload',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        const chunk = Object.values(ctx.bundle ?? {}).find(
          (c) => c.type === 'chunk' && !!c.facadeModuleId && c.facadeModuleId.split('\\').join('/').endsWith('/src/lib/i18n/enBundle.ts'),
        );
        if (!chunk) return html;
        return html.replace('__EN_BUNDLE__', `./${chunk.fileName}`);
      },
    },
  };
}

// GitHub Pages: 상대 경로 base + HashRouter 로 하위 경로/새로고침 404 회피
export default defineConfig({
  base: './',
  plugins: [react(), enBundlePreload()],
});
