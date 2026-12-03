import { create } from 'zustand';
import type { ScenarioId } from './presets';

/**
 * 수요처 프리셋 선택 상태 (계통도 강조). 메모리 + 주소(?preset=…&scenario=…) — 다른 화면에 다녀와도 유지.
 * 2026-12-03 전문가 검토(영업): 수요처 보기를 링크로 보내거나 북마크할 수 있게 주소에도 싣는다.
 *  - 처음 열 때 주소의 preset·scenario 를 읽는다 (해시 라우터 주소 #/?preset=datacenter&scenario=self)
 *  - 고른 값을 주소에 쓰는 일은 PresetPicker 의 PresetUrlSync(라우터 안)가 맡는다 — 라우터 위치와 어긋나지 않게
 * 영역 선택(view store focus)·공백만 보기(?mode=gap)와 독립 — 함께 켤 수 있다.
 */
export interface PresetState {
  presetId: string | null;
  scenarioId: ScenarioId | null;
  setPreset: (id: string | null) => void;
  setScenario: (id: ScenarioId | null) => void;
  clear: () => void;
}

const SCENARIOS: readonly string[] = ['kepco', 'ppa', 'zone', 'self'];
const ID_RE = /^[a-z0-9-]{1,40}$/;

/** 주소 질의 → 프리셋·시나리오 (형식만 검사, 없는 id 는 presetById 가 무시) */
export function presetFromQuery(query: string | URLSearchParams): { presetId: string | null; scenarioId: ScenarioId | null } {
  const p = typeof query === 'string' ? new URLSearchParams(query) : query;
  const preset = p.get('preset');
  const scenario = p.get('scenario');
  return {
    presetId: preset && ID_RE.test(preset) ? preset : null,
    scenarioId: scenario && SCENARIOS.includes(scenario) ? (scenario as ScenarioId) : null,
  };
}

function initial() {
  if (typeof window === 'undefined') return { presetId: null, scenarioId: null };
  try {
    return presetFromQuery(window.location.hash.split('?')[1] ?? '');
  } catch {
    return { presetId: null, scenarioId: null };
  }
}

export const usePresetStore = create<PresetState>((set) => ({
  ...initial(),
  setPreset: (presetId) => set({ presetId }),
  setScenario: (scenarioId) => set({ scenarioId }),
  clear: () => set({ presetId: null, scenarioId: null }),
}));
