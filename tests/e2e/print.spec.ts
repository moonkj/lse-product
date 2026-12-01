/** 계통도 인쇄 — 기기를 골라 상세 패널이 열려 있어도 한 장 (2026-12-01 '같은 화면이 2장 인쇄') */
import { test, expect } from '@playwright/test';

for (const [w, h, q] of [[1600, 1000, './#/?view=map'], [1600, 1000, './#/?view=map&node=n-acb'], [1280, 800, './#/?view=map&node=n-acb']] as const)
  test(`인쇄 PDF 1쪽 — ${w}×${h} ${q.includes('node') ? '상세 패널 열림' : '선택 없음'}`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await page.goto(q);
    await page.getByTestId('diagram-node-n-acb').waitFor();
    await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
    const pdf = await page.pdf({ format: 'A4', preferCSSPageSize: true });
    const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length;
    expect(pages).toBe(1);
  });
