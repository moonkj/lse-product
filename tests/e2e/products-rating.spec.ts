/**
 * E2E (2026-12-03 검색 P0) — 정격이 든 검색어("ACB 4000A")가 0건이던 문제.
 *  - 제품 조회: '정격 조건 {spec}: 충족 제품 {n}' 줄 + 충족 제품 카드 표시, 미충족 제품은 빠짐
 *  - 헤더 검색: 정격 충족 제품·옵션이 맨 위
 * 셀렉터는 data-testid.
 */
import { test, expect, type Page } from '@playwright/test';

const tid = (page: Page, id: string) => page.getByTestId(id);

test.describe('정격 검색', () => {
  test('제품 조회 "ACB 4000A" → 정격 조건 줄과 충족 표시, 결과 0건 아님', async ({ page }) => {
    await page.goto('./#/products?q=ACB%204000A');
    await expect(tid(page, 'products-rating')).toContainText('정격 조건 4000A: 충족 제품');
    await expect(tid(page, 'products-grid')).toBeVisible();
    // 사양을 불러오면 Susol ACB(최대 6300A)에 충족 표시
    await expect(tid(page, 'pcard-rating-P00206')).toBeVisible();
    await expect(tid(page, 'products-rating')).not.toContainText('충족 제품 0');
  });

  test('제품 조회 "인버터 37kW" → 충족 인버터가 맨 앞', async ({ page }) => {
    await page.goto('./#/products?q=%EC%9D%B8%EB%B2%84%ED%84%B0%2037kW');
    await expect(tid(page, 'products-rating')).toContainText('37kW');
    const first = tid(page, 'products-grid').locator('.pcard').first();
    await expect(first.locator('[data-testid^="pcard-rating-"]')).toBeVisible();
  });

  test('헤더 검색 "VCB 25.8kV" → 맨 위가 정격 충족 제품(옵션), 결과 없음 안내가 아님', async ({ page }) => {
    await page.goto('./#/');
    const input = tid(page, 'search-input');
    await input.click();
    await input.fill('VCB 25.8kV');
    const list = tid(page, 'search-results');
    await expect(list).toBeVisible();
    await expect(list.locator('[role="option"]').first()).toContainText('25.8kV 충족');
    await expect(tid(page, 'search-empty')).toHaveCount(0);
  });
});
