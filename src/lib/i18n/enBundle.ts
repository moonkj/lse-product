/**
 * 영어 사전·데이터 덮어쓰기를 한 조각(청크)으로 (성능 2026-12-03: 조각 24개를 늦게 찾아 모바일 영어 첫 화면 11 s).
 * load.ts 가 import('./enBundle') 한 번으로 받는다. index.html 이 영어 사용자면 이 조각을 미리 받도록(modulepreload) 넣는다
 * (vite.config.ts 의 enBundlePreload 플러그인이 빌드된 파일 이름을 채움).
 */
export const dicts = import.meta.glob<Record<string, string>>('./en/*.json', { import: 'default', eager: true });
export const data = import.meta.glob<unknown>('../../data/en/*.json', { import: 'default', eager: true });
