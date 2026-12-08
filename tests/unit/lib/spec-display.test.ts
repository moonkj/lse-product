import { describe, it, expect } from 'vitest';
import { specDisplay } from '../../../src/lib/pages/compare';

const NB = ' ';
describe('specDisplay — 숫자·단위·범위가 줄바꿈으로 갈라지지 않게 (2026-12-08)', () => {
  it('범위와 단위를 줄바꿈 없는 공백으로 묶음', () => {
    expect(specDisplay('20 ~ 230 V (110V) (PT), 2.2 ~ 230 V (GPT)')).toBe(`20${NB}~${NB}230${NB}V (110V) (PT), 2.2${NB}~${NB}230${NB}V (GPT)`);
    expect(specDisplay('0.05 ~ 6 A (5A) or 0.01 ~ 1.2 A (1A)')).toBe(`0.05${NB}~${NB}6${NB}A (5A) or 0.01${NB}~${NB}1.2${NB}A (1A)`);
  });
  it('목록 구분은 그대로 (줄바꿈 가능)', () => {
    expect(specDisplay('1200 / 2000 / 4000 A')).toBe(`1200 / 2000 / 4000${NB}A`);
    expect(specDisplay('60, 50 Hz')).toBe(`60, 50${NB}Hz`);
    expect(specDisplay('25 / 31.5 kA')).toBe(`25 / 31.5${NB}kA`);
  });
  it('단위가 아닌 낱말은 묶지 않음', () => {
    expect(specDisplay('3 Pole and 4 Pole')).toBe('3 Pole and 4 Pole');
    expect(specDisplay('IEC 60255')).toBe('IEC 60255');
  });
});
