/** 단선도 그리기 — 검토하기·연결 안내·완료 (2026-12-01) */
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test.use({ storageState: { cookies: [], origins: [] } });
const SHOT = 'C:/Users/kjmoon/AppData/Local/Temp/claude/692784dc4ab60723/d18e3653-3fd9-4f20-94d1-21c5c8f01a5e/scratchpad/ux/';
const start = async (page: Page) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto('./#/builder');
  await page.waitForFunction(() => !(document.querySelector('[data-testid="draw-preset"]') as HTMLSelectElement)?.disabled, null, { timeout: 30000 });
  await page.getByTestId('draw-preset').selectOption('substation');
  await expect(page.locator('.drw-node')).toHaveCount(9);
};

test.describe('단선도 검토·연결 안내', () => {
  test('예시(수전설비) 검토 → 통과, 항목 7개 모두 통과, 검토서 인쇄 창', async ({ page }) => {
    await start(page);
    await page.getByTestId('draw-review').click();
    const panel = page.getByTestId('draw-review-panel');
    await expect(panel).toBeVisible();
    await expect(page.getByTestId('draw-review-verdict')).toContainText('검토 통과');
    await expect(panel.locator('[data-status="pass"]')).toHaveCount(7);
    const axe = await new AxeBuilder({ page }).include('[data-testid="draw-review-panel"]').analyze();
    expect(axe.violations.map((v) => `${v.id}: ${v.nodes[0]?.target}`)).toEqual([]);
    await page.getByTestId('draw-review-print').click();
    await expect(page.getByTestId('draw-review-print-frame')).toBeAttached();
    await panel.screenshot({ path: SHOT + 'review-pass.png' });
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
  });

  test('피뢰기를 놓으면 연결 안내(이을 수 있는 곳·잇기), 검토는 "연결" 확인, 잇고 나면 통과 · 완료로 편집 끝', async ({ page }) => {
    await start(page);
    await page.locator('.drw-canvas').click({ position: { x: 5, y: 5 } });
    await page.getByTestId('draw-pal-equipment-la').click();
    await expect(page.getByTestId('draw-guide')).toContainText('이을 수 있는 곳');
    await expect(page.locator('.drw-node.is-guide-blocked').first()).toBeVisible();
    await page.getByTestId('draw-review').click();
    await expect(page.getByTestId('draw-review-panel').locator('[data-check="connect"]')).toHaveAttribute('data-status', 'warn');
    await page.getByTestId('draw-review-close').click();
    await page.locator('[data-testid^="draw-guide-link-"]').first().click();
    await expect(page.locator('.drw-joint').first()).toBeVisible();
    await page.getByTestId('draw-edit-done').click();
    await expect(page.getByTestId('draw-panel')).not.toContainText('피뢰기');
    await expect(page.locator('.drw-node.is-guide-blocked')).toHaveCount(0);
    await page.getByTestId('draw-review').click();
    await expect(page.getByTestId('draw-review-verdict')).not.toContainText('고칠 점');
  });
});
