/**
 * 영어 사전·데이터 덮어쓰기를 필요할 때만 받기 (2026-12-02 페르소나 검토: 한국어 사용자도 영어 파일을 함께 받아 첫 화면 용량 +34%)
 * main.tsx 가 첫 화면 전에(영어로 열 때), setLang('en') 이 바꾸기 전에 부른다.
 * 사전·덮어쓰기 전부를 한 조각(./enBundle)으로 받는다 — 조각 수십 개를 차례로 찾던 지연 제거 (성능 2026-12-03).
 */
import { setEnglishDict } from './index';
import { setOverlayFiles } from './overlay';

let loading: Promise<void> | undefined;

export function loadEnglish(): Promise<void> {
  loading ??= import('./enBundle')
    .then(({ dicts, data }) => {
      // 묶음 사전 이름순 → _overrides.json(묶음 사이 표현 통일) 마지막
      const entries = Object.entries(dicts);
      const ordered = entries
        .filter(([p]) => !p.endsWith('/_overrides.json'))
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([, v]) => v);
      const overrides = entries.find(([p]) => p.endsWith('/_overrides.json'))?.[1] ?? {};
      setEnglishDict(Object.assign({}, ...ordered, overrides));
      setOverlayFiles({ ...data });
    })
    .catch((e: unknown) => {
      loading = undefined;
      throw e;
    });
  return loading;
}
