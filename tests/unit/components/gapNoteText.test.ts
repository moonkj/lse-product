// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { splitGapNote } from '../../../src/components/common/GapNoteText';

const miss = (s: string) => splitGapNote(s).filter((p) => p.miss).map((p) => p.text);

describe('공백 메모 미대응 구절 강조', () => {
  it('한국어: 미대응 구절만', () => {
    expect(miss('345kV 대응 (유입변압기 최대 550kV·3상 800MVA), 765kV 미대응')).toEqual(['765kV 미대응']);
    expect(splitGapNote('345kV 대응 (GIS 25.8~420kV), 765kV 미대응').map((p) => p.text).join('')).toBe('345kV 대응 (GIS 25.8~420kV), 765kV 미대응');
  });
  it('영문: not covered 구절', () => {
    expect(miss('Covers 345 kV (GIS 25.8–420 kV); 765 kV not covered')).toEqual(['765 kV not covered']);
  });
  it('미대응 없으면 강조 없음', () => {
    expect(miss('자사 디지털 보호계전기(GIPAM 등)는 배전·수전급 중심 — 송전급 라인업 확인 필요')).toEqual([]);
  });
});
