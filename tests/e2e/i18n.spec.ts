/**
 * 한국어 / 영어 (2026-12-02) — 헤더 KO / EN 버튼, 언어 기억, 화면별 남은 한국어 점검
 */
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const tid = (page: Page, id: string) => page.getByTestId(id);
const SHOT = 'C:/Users/kjmoon/AppData/Local/Temp/claude/692784dc4ab60723/d18e3653-3fd9-4f20-94d1-21c5c8f01a5e/scratchpad/ux/';

/** 화면에 보이는 글자 중 한국어가 든 것 (원문 유지 영역 [data-i18n-keep] 은 뺌) */
async function koreanLeft(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out = new Set<string>();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement;
      if (!el || el.closest('[data-i18n-keep], script, style, [aria-hidden="true"] svg')) continue;
      const s = (n.textContent ?? '').trim();
      if (!/[가-힣]/.test(s)) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      out.add(s.slice(0, 80));
    }
    for (const el of document.querySelectorAll<HTMLElement>('[title],[aria-label],[placeholder]'))
      for (const a of ['title', 'aria-label', 'placeholder']) {
        const v = el.getAttribute(a);
        if (v && /[가-힣]/.test(v) && !el.closest('[data-i18n-keep]') && !el.closest('[data-testid="lang-toggle"]')) out.add(`@${a}: ${v.slice(0, 80)}`);
      }
    return [...out];
  });
}

test.describe('한국어 / 영어', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('KO / EN 버튼: 누르면 영어, html lang=en, 새로 고쳐도 유지, KO 로 되돌림', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./#/');
    // 2026-12-24 리디자인: KO / EN 은 ☰ 메뉴 안
    const menu = tid(page, 'mobile-menu');
    await tid(page, 'mobile-menu-toggle').click();
    const ko = menu.getByTestId('lang-ko');
    const en = menu.getByTestId('lang-en');
    await expect(ko).toHaveText('KO');
    await expect(en).toHaveText('EN');
    await expect(ko).toHaveAttribute('aria-pressed', 'true');
    await en.click();
    await expect(en).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(tid(page, 'counter-link')).toContainText(/Competitive response/i);
    await page.reload();
    await expect(tid(page, 'counter-link')).toContainText(/Competitive response/i);
    const over = await page.evaluate(() => document.querySelector('header')!.scrollWidth - document.querySelector('header')!.clientWidth);
    expect(over).toBeLessThanOrEqual(0);
    const axe = await new AxeBuilder({ page }).include('header').analyze();
    expect(axe.violations.map((v) => `${v.id}: ${v.nodes[0]?.target}`)).toEqual([]);
    await page.screenshot({ path: SHOT + 'en-home.png' });
    await tid(page, 'mobile-menu-toggle').click();
    await expect(en).toHaveAttribute('aria-pressed', 'true');
    await ko.click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'ko');
    await expect(tid(page, 'counter-link')).toContainText('경쟁 대응');
  });

  test('휴대폰: ☰ 메뉴 안에서 KO / EN', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto('./#/');
    await tid(page, 'mobile-menu-toggle').click();
    await tid(page, 'mobile-menu').getByTestId('lang-en').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(over).toBeLessThanOrEqual(0);
  });

  // 2026-12-02 페르소나 검토: 헤더가 두 줄로 넘치거나(144px) 영어 메뉴가 빈칸이 되던 문제
  test('헤더: 901~1920px 두 언어 모두 한 줄(52px)·넘침 없음·메뉴 글자 보임', async ({ page }) => {
    for (const lang of ['ko', 'en'])
      for (const w of [901, 1000, 1180, 1240, 1281, 1366, 1440, 1501, 1600, 1920]) {
        await page.setViewportSize({ width: w, height: 800 });
        await page.goto('./#/counter');
        await page.evaluate((l) => localStorage.setItem('lse-lang', l), lang);
        await page.reload();
        await expect(page.locator('header .app-nav')).toBeVisible();
        const r = await page.evaluate(() => {
          const h = document.querySelector('header')!;
          return {
            over: h.scrollWidth - h.clientWidth,
            h: Math.round(h.getBoundingClientRect().height),
            empty: [...document.querySelectorAll('.app-nav__link')].filter((a) => (a as HTMLElement).innerText.trim() === '').length,
          };
        });
        expect(r, `${lang} ${w}`).toEqual({ over: 0, h: 64, empty: 0 }); // 2026-12-24 로고 2배 → 헤더 64px
      }
  });

  test('언어를 바꿔도 초점은 메뉴 버튼에(메뉴는 다시 그리면 닫힘), 경쟁 대응에 쓰던 글은 남음', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('./#/counter');
    await tid(page, 'counter-input').fill('Siemens wins GIS order for substation');
    await tid(page, 'mobile-menu-toggle').click();
    await tid(page, 'mobile-menu').getByTestId('lang-en').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(tid(page, 'counter-input')).toHaveValue('Siemens wins GIS order for substation');
    await expect(tid(page, 'mobile-menu-toggle')).toBeFocused();
    // 영어 화면 예시는 영어
    await expect(tid(page, 'counter-sample').filter({ hasText: /[가-힣]/ })).toHaveCount(0);
  });

  // 화면마다 영어일 때 남은 한국어 (데이터 원문 유지 영역 제외) — 목록을 남겨 두고 개수 상한으로 점검
  for (const [name, path] of [
    ['home', './#/'],
    ['products', './#/products'],
    ['gap', './#/gap'],
    ['builder', './#/builder'],
    ['counter', './#/counter?q=' + encodeURIComponent('Eaton wins hyperscale data center UPS and switchgear order')],
    ['equipment', './#/equipment/acb'],
    ['compare', './#/compare?type=equipment&ids=acb,vcb'],
    ['market', './#/market'],
  ] as const) {
    test(`영어 화면에 남은 한국어: ${name}`, async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto('./#/');
      await page.evaluate(() => localStorage.setItem('lse-lang', 'en'));
      await page.goto(path);
      await page.reload();
      await page.waitForTimeout(1500);
      const left = await koreanLeft(page);
      test.info().annotations.push({ type: 'korean-left', description: left.join(' | ') });
      console.log(`KOREAN-LEFT ${name} ${left.length}: ${left.slice(0, 40).join(' | ')}`);
      await page.screenshot({ path: SHOT + `en-${name}.png`, fullPage: true });
      expect(left.length, left.join('\n')).toBeLessThanOrEqual(Number(process.env.I18N_MAX_LEFT ?? 0));
    });
  }
});
