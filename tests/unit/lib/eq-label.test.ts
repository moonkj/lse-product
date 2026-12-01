/** 기기 이름 표기 — 이름에 약어가 들어 있으면 약어를 또 붙이지 않음 (2026-12-02 'DC-DC DC-DC 컨버터') */
import { describe, expect, it } from 'vitest';
import { getData } from '../../../src/data/load';
import { abbrShown, eqLabel } from '../../../src/lib/labels';

describe('eqLabel · abbrShown', () => {
  it('DC-DC 컨버터·PLC·SST: 약어 중복 없음, ACB: 약어 붙임', () => {
    const d = getData().equipmentTypeById;
    expect(eqLabel(d.get('dc-dc')!)).toBe('DC-DC 컨버터');
    expect(abbrShown(d.get('dc-dc')!)).toBeUndefined();
    expect(eqLabel(d.get('plc')!)).toBe('PLC');
    expect(eqLabel(d.get('sst')!)).toBe('반도체 변압기 (SST)');
    expect(eqLabel(d.get('acb')!)).toBe('ACB 기중차단기');
    expect(abbrShown(d.get('acb')!)).toBe('ACB');
  });
  it('모든 기기: 표기에 같은 약어가 두 번 나오지 않음', () => {
    for (const e of getData().equipmentTypes) {
      if (!e.abbr) continue;
      const n = eqLabel(e).toLowerCase().split(e.abbr.toLowerCase()).length - 1;
      expect(n, e.id).toBe(1);
    }
  });
});
