/**
 * 기능 스위치 (2026-11-27) — 관리자 모드 '기능 설정'에서 켜고 끈다.
 *  - 사이트 값: src/data/features.json (관리자 '사이트에 반영'으로 저장소에 올라감 → 배포 후 모두에게 적용)
 *  - 미리 보기: 관리자가 이 브라우저에서만 켜 보는 값 (localStorage) — 사이트 값보다 우선
 */
import { useSyncExternalStore } from 'react';
import site from '../data/features.json';

export type FeatureKey = keyof typeof site;

export const FEATURE_INFO: Record<FeatureKey, { label: string; desc: string }> = {
  drawSim: { label: '단선도 그리기 — 사고 시뮬레이션', desc: '단선도 그리기 도구줄에 ⚠ 사고 시뮬레이션 버튼을 보여 줍니다.' },
  mgmtInfo: {
    label: '과제 진행 정보 (담당·일정)',
    desc: '기기·제품 화면의 담당·일정, 다음 마일스톤, 개발 일정, 담당자별 보기를 보여 줍니다. 끄면 사이트 어디에도 나오지 않습니다(관리자 화면의 담당·일정 탭은 그대로).',
  },
  specFinder: {
    label: '경쟁 대응 — 사양·파일로 자사 대응 제품 찾기',
    desc: '경쟁 대응 화면 아래의 사양·파일로 찾기 영역과 그 길잡이 안내를 보여 줍니다.',
  },
};

export const SITE_FEATURES: Record<FeatureKey, boolean> = { ...site };
const KEY = 'lse-features-preview';
const listeners = new Set<() => void>();

function readPreview(): Partial<Record<FeatureKey, boolean>> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {};
  } catch {
    return {};
  }
}
let preview = readPreview();

/** 이 브라우저에서만 미리 켜기/끄기 (undefined = 사이트 값 따르기) */
export function setFeaturePreview(key: FeatureKey, value: boolean | undefined) {
  const next = { ...preview };
  if (value === undefined) delete next[key];
  else next[key] = value;
  preview = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* 저장 불가 — 메모리로만 */
  }
  listeners.forEach((l) => l());
}

export function isFeatureOn(key: FeatureKey): boolean {
  return preview[key] ?? SITE_FEATURES[key];
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

export function useFeature(key: FeatureKey): boolean {
  return useSyncExternalStore(subscribe, () => isFeatureOn(key), () => SITE_FEATURES[key]);
}

export function useFeaturePreview(): Partial<Record<FeatureKey, boolean>> {
  return useSyncExternalStore(subscribe, () => preview, () => ({}));
}
