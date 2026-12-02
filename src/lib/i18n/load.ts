/**
 * 영어 사전·데이터 덮어쓰기를 필요할 때만 받기 (2026-12-02 페르소나 검토: 한국어 사용자도 영어 파일을 함께 받아 첫 화면 용량 +34%)
 * main.tsx 가 첫 화면 전에(영어로 열 때), setLang('en') 이 바꾸기 전에 부른다.
 */
import { setEnglishDict } from './index';
import { setOverlayFiles } from './overlay';

let loading: Promise<void> | undefined;

export function loadEnglish(): Promise<void> {
  loading ??= (async () => {
    const dictMods = import.meta.glob<Record<string, string>>('./en/*.json', { import: 'default' });
    const dataMods = import.meta.glob<unknown>('../../data/en/*.json', { import: 'default' });
    const dicts = await Promise.all(Object.entries(dictMods).map(async ([p, load]) => [p, await load()] as const));
    const data = await Promise.all(Object.entries(dataMods).map(async ([p, load]) => [p, await load()] as const));
    // 묶음 사전 이름순 → _overrides.json(묶음 사이 표현 통일) 마지막
    const ordered = dicts
      .filter(([p]) => !p.endsWith('/_overrides.json'))
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, v]) => v);
    const overrides = dicts.find(([p]) => p.endsWith('/_overrides.json'))?.[1] ?? {};
    setEnglishDict(Object.assign({}, ...ordered, overrides));
    setOverlayFiles(Object.fromEntries(data));
  })().catch((e: unknown) => {
    loading = undefined;
    throw e;
  });
  return loading;
}
