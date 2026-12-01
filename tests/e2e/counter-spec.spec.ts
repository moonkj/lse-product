/** 경쟁 대응 — 사양으로 자사 대응 제품 찾기 (2026-12-01) */
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const SHOT = 'C:/Users/kjmoon/AppData/Local/Temp/claude/692784dc4ab60723/d18e3653-3fd9-4f20-94d1-21c5c8f01a5e/scratchpad/ux/';

test.describe('사양으로 자사 대응 제품 찾기', () => {
  test('ACB 4000A 100kA → 대응 가능 제품·충족 옵션, 제품 링크', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto('./#/counter');
    await page.getByTestId('spec-input').fill('ACB 4000A 100kA');
    await page.getByTestId('spec-go').click();
    await expect(page.getByTestId('spec-ok')).toBeVisible();
    const row = page.getByTestId('spec-group-ok').locator('li').first();
    await expect(row).toContainText('충족');
    await expect(row.locator('a')).toHaveAttribute('href', /#\/product\//);
    const axe = await new AxeBuilder({ page }).include('[data-testid="spec-finder"]').analyze();
    expect(axe.violations.map((v) => `${v.id}: ${v.nodes[0]?.target}`)).toEqual([]);
    await page.getByTestId('spec-finder').screenshot({ path: SHOT + 'spec-ok.png' });
  });

  test('ACB 8000A → 대응 불가: "개발이 필요합니다" + 가장 가까운 제품', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto('./#/counter');
    await page.getByTestId('spec-sample').filter({ hasText: 'ACB 8000A' }).click();
    const dev = page.getByTestId('spec-dev-needed');
    await expect(dev).toBeVisible();
    await expect(dev).toContainText('개발이 필요합니다');
    await expect(dev).toContainText('가장 가까운 제품');
    await page.getByTestId('spec-finder').screenshot({ path: SHOT + 'spec-dev.png' });
  });

  test('견적 목록(여러 줄) → 항목별 판정 표, 행을 누르면 그 항목 상세', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto('./#/counter');
    await page.getByTestId('spec-sample-list').click();
    await expect(page.getByTestId('spec-summary')).toContainText('5개 항목');
    await expect(page.getByTestId('spec-table').locator('tbody tr')).toHaveCount(5);
    await expect(page.getByTestId('spec-summary')).toContainText('개발 필요');
    await page.getByTestId('spec-item-4').click();
    await expect(page.getByTestId('spec-dev-needed')).toBeVisible();
    await page.getByTestId('spec-finder').screenshot({ path: SHOT + 'spec-list.png' });
  });

  for (const [file, n] of [['spec-list.csv', 3], ['spec-list.xlsx', 2], ['spec.docx', 2], ['spec.pdf', 2]] as const) {
    test(`파일 ${file} → 읽어서 ${n}개 항목 분석`, async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto('./#/counter');
      await page.getByTestId('spec-file').setInputFiles(`tests/fixtures/spec/${file}`);
      await expect(page.getByTestId('spec-file-state')).toContainText('분석했습니다');
      await expect(page.getByTestId('spec-summary')).toContainText(`${n}개 항목`);
    });
  }
});
