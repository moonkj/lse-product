import { describe, it, expect } from 'vitest';
import { guideSteps } from '../../../src/components/guide/FirstGuide';

describe('경쟁 대응 길잡이 — 사양·파일로 찾기 스위치 (2026-12-08)', () => {
  it('켜면 사양·파일 안내 포함, 끄면 뺌', () => {
    const on = guideSteps('counter', false, true).map((s) => s.target);
    const off = guideSteps('counter', false, false).map((s) => s.target);
    expect(on).toContain('[data-testid="counter-mode-spec"]');
    expect(off).not.toContain('[data-testid="counter-mode-spec"]');
    expect(off.length).toBe(on.length - 1);
  });
});
