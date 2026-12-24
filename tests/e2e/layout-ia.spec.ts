/**
 * 정보 구조 정리 (2026-12-03 전문가 5명 검토, 사용자 승인) — 메뉴 이름, 사용법(화면별), 관리자 숨김, 고객 보기 메뉴,
 * QR(지금 화면), 비교 화면 이름·빈 화면, 404 메뉴, 휴대폰 첫 소개, 도구줄 글자 우선순위
 */
import { test, expect, type Page } from '@playwright/test';

const tid = (page: Page, id: string) => page.getByTestId(id);
const SHOT = 'C:/Users/kjmoon/AppData/Local/Temp/claude/692784dc4ab60723/d18e3653-3fd9-4f20-94d1-21c5c8f01a5e/scratchpad/fix5/ia/';
const EMPTY = { cookies: [], origins: [] };

test.describe('정보 구조 (2026-12-03)', () => {
  test('메뉴 이름 = 화면 제목, 기기·전력시장 지표는 계통도, 비교는 제품 조회가 현재 메뉴', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./#/builder');
    await expect(tid(page, 'builder-link')).toHaveText('단선도 그리기');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('단선도 그리기');
    await expect(page).toHaveTitle(/^단선도 그리기 · /);
    await page.goto('./#/equipment/acb');
    await expect(page.locator('.app-nav__link[aria-current="page"]')).toHaveText('계통도');
    await page.goto('./#/market');
    await expect(page.locator('.app-nav__link[aria-current="page"]')).toHaveText('계통도');
    await page.goto('./#/compare');
    await expect(page.locator('.app-nav__link[aria-current="page"]')).toHaveText('제품 조회');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('제품·기기 비교');
    await expect(tid(page, 'compare-empty-products')).toHaveAttribute('href', /#\/products$/);
  });

  test('사용법: 화면을 옮기지 않고 그 화면 길잡이 (제품 조회 2단계, 라인업 3단계)', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./#/products');
    await tid(page, 'mobile-menu-toggle').click(); // 2026-12-24 리디자인: 사용법은 ☰ 메뉴 안
    await tid(page, 'help-toggle').click();
    const g = tid(page, 'first-guide');
    await expect(g).toBeVisible();
    await expect(page).toHaveURL(/#\/products/);
    await expect(g).toHaveAttribute('data-route', 'products');
    await expect(g).toContainText('1/2');
    await page.keyboard.press('Escape');
    await expect(g).toHaveCount(0);
    await page.goto('./#/gap');
    await expect(tid(page, 'gap-page')).toBeVisible();
    await tid(page, 'mobile-menu-toggle').click();
    await tid(page, 'help-toggle').click();
    await expect(g).toHaveAttribute('data-route', 'gap');
    await expect(g).toContainText('1/3');
    await page.screenshot({ path: SHOT + 'guide-gap.png' });
  });

  test.describe('관리자·고객 보기', () => {
    test.use({ storageState: EMPTY });
    test('관리자 버튼은 왼쪽 아래 구석에 늘 보이고, 누르면 비밀번호 입력 (2026-12-03 사용자)', async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto('./#/products');
      await expect(tid(page, 'products-title')).toBeVisible();
      const b = (await tid(page, 'admin-link').boundingBox())!;
      expect(b.x).toBeLessThan(40);
      expect(b.y + b.height).toBeGreaterThan(900 - 40);
      await tid(page, 'admin-link').click();
      await expect(page.getByTestId('admin-gate')).toBeVisible();
    });

    test('고객 보기: 라인업 현황·경쟁 대응 메뉴와 관리자 숨김', async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto('./?admin=1#/products?cv=1');
      await expect(tid(page, 'products-link')).toBeVisible();
      await expect(tid(page, 'gap-table-link')).toHaveCount(0);
      await expect(tid(page, 'counter-link')).toHaveCount(0);
      await expect(tid(page, 'admin-link')).toHaveCount(0);
    });
  });

  test('QR: 지금 화면 주소(언어 포함)를 담음', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./#/gap');
    await tid(page, 'mobile-menu-toggle').click(); // QR 은 ☰ 메뉴 안
    await tid(page, 'qr').locator('summary').click();
    const live = tid(page, 'qr-live');
    await expect(live).toBeVisible();
    await expect(live).toHaveAttribute('data-url', 'https://lse-grid-map.pages.dev/#/gap');
  });

  test('404: 설명 한 줄 + 메뉴 바로가기 + 검색 안내', async ({ page }) => {
    await page.goto('./#/no-such-screen');
    await expect(tid(page, 'not-found')).toBeVisible();
    await expect(tid(page, 'not-found-menu').getByRole('link')).toHaveCount(5);
  });

  test.describe('휴대폰 첫 방문', () => {
    test.use({ storageState: EMPTY });
    test('한 줄 소개 카드 → 닫으면 기억, ☰ 메뉴에 설명 줄·전력시장 지표, 관리자는 맨 아래 작은 링크', async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto('./');
      const intro = tid(page, 'mobile-intro');
      await expect(intro).toBeVisible();
      await expect(intro).toContainText('카드를 눌러 자사 제품을 보세요');
      await page.screenshot({ path: SHOT + 'mobile-intro.png' });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
      await tid(page, 'mobile-intro-close').click();
      await expect(intro).toHaveCount(0);
      await page.reload();
      await expect(tid(page, 'stage-view')).toBeVisible();
      await expect(intro).toHaveCount(0);

      await tid(page, 'mobile-menu-toggle').click();
      const m = tid(page, 'mobile-menu');
      await expect(m.getByTestId('mmenu-builder')).toContainText('단선도 그리기');
      await expect(m.getByTestId('mmenu-builder').locator('.mmenu__desc')).toBeVisible();
      await expect(m.getByTestId('mmenu-market')).toContainText('전력시장 지표');
      await expect(m.getByTestId('mmenu-admin')).toBeVisible();
      await page.screenshot({ path: SHOT + 'mobile-menu-ko.png' });
    });
  });

  test('계통도 도구줄: 사고 시뮬레이션·보기 전환 글자는 데스크톱 폭에서 늘 보임, 한 줄', async ({ page }) => {
    for (const w of [1024, 1280, 1440]) {
      await page.setViewportSize({ width: w, height: 900 });
      await page.goto('./#/?view=map');
      await expect(tid(page, 'diagram')).toBeVisible();
      const r = await page.evaluate(() => {
        const vis = (sel: string) => {
          const el = document.querySelector<HTMLElement>(sel);
          if (!el) return 'none';
          const b = el.getBoundingClientRect();
          return b.width > 2 && b.height > 2 ? 'shown' : 'hidden';
        };
        const main = document.querySelector<HTMLElement>('.dtool__main')!;
        return {
          sim: vis('.dsim-toggle__label'),
          view: vis('.vswitch__label'),
          oneLine: main.getBoundingClientRect().height < 60,
          over: main.scrollWidth - main.clientWidth <= 1,
        };
      });
      expect(r, `w=${w}`).toEqual({ sim: 'shown', view: 'shown', oneLine: true, over: true });
    }
  });
});
