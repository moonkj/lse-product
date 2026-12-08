/**
 * 색 체계 점검 (2026-12-01 UX/UI 토론 — 접근성·브랜드)
 * 보유 상태 6색·계층 7색을 색각 이상(적록 — 제1·2색각, 청황 — 제3색각) 시뮬레이션에서도 서로 구분되는지(ΔE),
 * 흰 아이콘·글자와의 대비가 충분한지 확인한다. 색 외에 모양(아이콘)도 함께 쓰므로 기준은 ΔE ≥ 8, 대비 ≥ 3 (그래픽 요소 WCAG 1.4.11).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(__dirname, '../../../src/styles/tokens.css'), 'utf8');
const light = css.slice(0, css.indexOf('[data-theme=') > 0 ? css.indexOf('[data-theme=') : css.length);
// var(--다른 토큰) 은 따라가서 색을 읽음 (2026-12-08 미보유 = 해당 없음 회색)
const tok = (name: string): string | undefined => {
  const ref = light.match(new RegExp(`--${name}:\\s*var\\(--([a-z0-9-]+)\\)`))?.[1];
  return ref ? tok(ref) : light.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`))?.[1];
};

const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const lum = (h: string) => {
  const [r, g, b] = hex(h).map(lin);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
// Machado 2009 (심도 1.0) 색각 이상 행렬 — 선형 RGB
const M: Record<string, number[][]> = {
  protan: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deutan: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  tritan: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
};
const toLab = (rgbLin: number[]) => {
  const [r, g, b] = rgbLin.map((v) => Math.min(1, Math.max(0, v)));
  const X = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047;
  const Y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const Z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))];
};
const sim = (h: string, kind?: string) => {
  const c = hex(h).map(lin);
  if (!kind) return toLab(c);
  const m = M[kind];
  return toLab(m.map((row) => row[0] * c[0] + row[1] * c[1] + row[2] * c[2]));
};
const dE = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

const COV = ['owned', 'partial', 'affiliate', 'sourced', 'missing', 'developing', 'na'];

describe('색 체계 (보유 상태·계층)', () => {
  it('보유 상태 색은 흰 아이콘과 대비 3 이상 (그래픽 요소)', () => {
    for (const c of COV) expect(contrast(tok(`cov-${c}`)!, '#ffffff'), c).toBeGreaterThanOrEqual(3);
  });
  // 2026-12-08 사용자: 미보유는 해당 없음(발전기)과 같은 회색 – → 미보유 대신 회색(na)과 보유·일부를 비교
  it('핵심 3색(보유·일부·회색 미보유/해당 없음)은 정상 시각과 적록·청황 색각 이상 모두에서 ΔE ≥ 8', () => {
    const key = ['owned', 'partial', 'missing'];
    const worst: string[] = [];
    for (const kind of [undefined, 'protan', 'deutan', 'tritan'])
      for (let i = 0; i < key.length; i++)
        for (let j = i + 1; j < key.length; j++) {
          const d = dE(sim(tok(`cov-${key[i]}`)!, kind), sim(tok(`cov-${key[j]}`)!, kind));
          if (d < 8) worst.push(`${kind ?? 'normal'} ${key[i]}-${key[j]} ΔE ${d.toFixed(1)}`);
        }
    expect(worst).toEqual([]);
  });
  it('계층 색 7개는 이웃 계층끼리 정상 시각에서 ΔE ≥ 8', () => {
    const L = [1, 2, 3, 4, 5, 6, 7].map((i) => tok(`band-accent-l${i}`)!);
    for (let i = 0; i + 1 < L.length; i++) expect(dE(sim(L[i]), sim(L[i + 1])), `L${i + 1}-L${i + 2}`).toBeGreaterThanOrEqual(8);
  });
});
