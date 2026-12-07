import { describe, expect, it } from 'vitest';
import { coverageReason, coverageReasonLabel } from '../../../src/lib/labels';

describe('coverageReason — 일부 보유·미보유 이유 한 줄 (2026-12-07)', () => {
  it('메모가 있으면 메모, 미보유인데 메모가 없으면 판정 근거, 보유·계열사 등은 없음', () => {
    expect(coverageReason({ coverage: 'partial', gapNote: '630A 미만 미보유' })).toBe('630A 미만 미보유');
    expect(coverageReason({ coverage: 'missing' })).toContain('공식 홈페이지 제품 목록');
    expect(coverageReason({ coverage: 'partial' })).toBeUndefined();
    expect(coverageReason({ coverage: 'owned', gapNote: 'x' })).toBeUndefined();
    expect(coverageReason({ coverage: 'affiliate' })).toBeUndefined();
  });
  it('머리말로 무엇의 이유인지 구분', () => {
    expect(coverageReasonLabel('missing')).toBe('미보유 이유');
    expect(coverageReasonLabel('partial')).toBe('일부 보유 이유');
  });
});
