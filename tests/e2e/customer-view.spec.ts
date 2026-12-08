/**
 * 고객 보기 · 인쇄 · 공유 (2026-12-03 전문가 5명 검토 — 영업)
 *  - 고객 보기를 켜면 계통도에 '자사 제품 없음' 캡션·보완 배지·입찰 배지가 없고, 경쟁 대응의 불가·제한 상세가 숨음
 *  - ?cv=1 링크는 고객 보기로 열림, 링크 복사에 cv=1 이 실림
 *  - 계통도 밖 화면(라인업 현황·비교·경쟁 대응)을 인쇄해도 빈 종이가 아님 (계통도 인쇄 규칙은 계통도 인쇄 때만)
 *  - 수요처 선택이 주소(?preset=)에 실림
 */
import { test, expect, type Page } from '@playwright/test';

const tid = (page: Page, id: string) => page.getByTestId(id);
const UPS_Q = 'Eaton wins hyperscale data center UPS and switchgear order';

async function turnOn(page: Page) {
  const btn = tid(page, 'customer-toggle').first();
  await btn.click();
  await expect(page.locator('html')).toHaveAttribute('data-audience', 'customer');
  await expect(btn).toHaveAttribute('aria-pressed', 'true');
}

test.describe('고객 보기', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('계통도: 공백 캡션·보완 배지·입찰 배지 숨김, 미보유 타일은 "별도 공급"', async ({ page }) => {
    await page.goto('./#/?view=map');
    await tid(page, 'diagram-node-n-acb').waitFor();
    // 내부 보기: 미보유 캡션과 보완 배지가 있음 (비교 기준)
    const missing = page.locator('.dnode[data-coverage="missing"]');
    const nMissing = await missing.count();
    await expect(page.locator('.dnode__caption', { hasText: '자사 제품 없음' })).toHaveCount(0); // 내부 보기도 기기 이름만 (2026-12-07)
    await expect(tid(page, 'layer-nav-gap').first()).toBeAttached();
    // 시장 신호(입찰 배지)를 켠 채로 고객 보기로 바꿈
    await tid(page, 'view-options').click();
    await tid(page, 'market-overlay-toggle').click();
    await page.keyboard.press('Escape');
    await turnOn(page);
    await expect(page.locator('.dnode__caption', { hasText: '자사 제품 없음' })).toHaveCount(0);
    await expect(page.locator('.dnode__caption', { hasText: '보완 필요' })).toHaveCount(0);
    await expect(tid(page, 'layer-nav-gap')).toHaveCount(0);
    await expect(tid(page, 'layer-nav-summary')).toHaveCount(0);
    // 계층 바로가기 창도 숨김 (2026-12-08 사용자)
    await expect(page.getByRole('navigation', { name: '계층 바로가기' })).toHaveCount(0);
    if (nMissing > 0) {
      await expect(missing.first()).toHaveAttribute('data-cv', 'neutral');
      await expect(missing.first().locator('.dnode__caption')).toHaveText('별도 공급');
      await expect(missing.first().locator('.dnode__badge')).toHaveCount(0);
    }
    const badges = tid(page, 'market-badges');
    if (await badges.count()) await expect(badges).toBeHidden();
    // 보기 옵션에서 시장 신호·계획 겹쳐 보기 항목이 빠짐
    await tid(page, 'view-options').click();
    await expect(tid(page, 'market-overlay-toggle')).toHaveCount(0);
    await expect(tid(page, 'plan-toggle')).toHaveCount(0);
    await page.keyboard.press('Escape');
    // 범례에 미보유·개수 없음
    await expect(tid(page, 'legend-item-missing')).toHaveCount(0);
    await expect(page.locator('.dlegend__count')).toHaveCount(0);
  });

  test('상세 패널: 미보유 기기는 "별도 공급", 시장 동향 카드 없음', async ({ page }) => {
    await page.goto('./#/?view=map');
    await tid(page, 'diagram-node-n-acb').waitFor();
    const id = await page.locator('.dnode[data-coverage="missing"]').first().getAttribute('data-node-id');
    test.skip(!id, '미보유 타일 없음');
    await turnOn(page);
    await page.goto(`./#/?view=map&node=${id}`);
    await expect(tid(page, 'detail-coverage-badge')).toHaveText('별도 공급');
    await expect(tid(page, 'detail-panel')).not.toContainText('자사 제품 미보유');
    await expect(tid(page, 'market-card')).toHaveCount(0);
  });

  test('경쟁 대응: 불가·제한 상세·판정 칩 숨김, LS 제품은 그대로', async ({ page }) => {
    await page.goto('./#/counter?q=' + encodeURIComponent(UPS_Q));
    await expect(tid(page, 'counter-gap')).toBeVisible();
    await expect(tid(page, 'counter-verdict')).toBeVisible();
    await turnOn(page);
    await expect(tid(page, 'counter-gap')).toHaveCount(0);
    await expect(tid(page, 'counter-verdict')).toHaveCount(0);
    await expect(tid(page, 'counter-gap-jump')).toHaveCount(0);
    await expect(tid(page, 'counter-product').first()).toBeVisible();
    await expect(tid(page, 'counter-results')).not.toContainText('미보유');
  });

  test('?cv=1 링크는 고객 보기로 열리고, 링크 복사에 cv=1 이 실림', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('./#/counter?cv=1&q=' + encodeURIComponent('Schneider Masterpact MTZ air circuit breaker'));
    await expect(page.locator('html')).toHaveAttribute('data-audience', 'customer');
    await expect(tid(page, 'customer-toggle').first()).toHaveAttribute('aria-pressed', 'true');
    await tid(page, 'counter-copy-link').click();
    await expect(tid(page, 'counter-share-msg')).toContainText('링크를 복사했습니다');
    const link = await page.evaluate(() => navigator.clipboard.readText());
    expect(link).toContain('#/counter?');
    expect(link).toContain('cv=1');
    expect(link).toContain('q=');
    await tid(page, 'counter-copy-summary').click();
    const summary = await page.evaluate(() => navigator.clipboard.readText());
    expect(summary).toContain('Schneider');
    expect(summary).toContain('#/equipment/');
    expect(summary).not.toContain('내부용');
  });
});

test.describe('경쟁 대응 공유', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('긴 글은 주소에 담지 않고 안내, 요약 복사는 내부 보기에서 불가·제한 포함', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('./#/counter');
    const long = `${UPS_Q}\n${'The data center campus will use switchgear and UPS systems. '.repeat(12)}`;
    await tid(page, 'counter-input').fill(long);
    await expect(tid(page, 'counter-long-note')).toBeVisible();
    await page.waitForTimeout(700);
    expect(page.url()).not.toContain('q=');
    await tid(page, 'counter-copy-summary').click();
    const summary = await page.evaluate(() => navigator.clipboard.readText());
    expect(summary).toContain('내부용');
  });

  test('글에 정격이 있으면 카드 아래 정격 충족 제품', async ({ page }) => {
    await page.goto('./#/counter?q=' + encodeURIComponent('Schneider launches new MCCB 3P 250A 50kA'));
    const fit = tid(page, 'counter-spec-fit').first();
    await expect(fit).toBeVisible();
    await expect(fit).toContainText('50 kA');
  });
});

test.describe('인쇄 (계통도 밖 화면이 빈 종이가 아님)', () => {
  test.use({ viewport: { width: 1280, height: 900 } });
  for (const [name, path, ready] of [
    ['라인업 현황', './#/gap', 'gap-page'],
    ['비교', './#/compare?type=equipment&ids=acb,vcb', ''],
    ['경쟁 대응', './#/counter?q=' + encodeURIComponent(UPS_Q), 'counter-results'],
  ] as const)
    test(`${name}: 본문이 인쇄되고 화면 틀은 숨김`, async ({ page, browserName }) => {
      test.skip(browserName !== 'chromium', 'PDF 는 Chromium 만');
      await page.goto(path);
      if (ready) await tid(page, ready).waitFor();
      else await page.locator('main h1').first().waitFor();
      await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
      await expect(page.locator('html')).toHaveAttribute('data-print', 'page');
      await page.emulateMedia({ media: 'print' });
      const r = await page.evaluate(() => {
        const vis = (el: Element | null) => {
          if (!el) return false;
          const cs = getComputedStyle(el);
          const b = el.getBoundingClientRect();
          return cs.visibility !== 'hidden' && cs.display !== 'none' && b.height > 0;
        };
        const main = document.querySelector('main');
        return {
          h1: vis(document.querySelector('main h1')),
          header: vis(document.querySelector('.app-header')),
          text: (main as HTMLElement | null)?.innerText.length ?? 0,
          head: getComputedStyle(document.body, '::before').content,
        };
      });
      expect(r.h1).toBe(true);
      expect(r.header).toBe(false);
      expect(r.text).toBeGreaterThan(200);
      expect(r.head).toContain('LS ELECTRIC');
      const pdf = await page.pdf({ format: 'A4', printBackground: true });
      // 빈 A4 한 장은 수 KB — 본문이 찍히면 훨씬 큼
      expect(pdf.length).toBeGreaterThan(30_000);
      await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
      await expect(page.locator('html')).not.toHaveAttribute('data-print', /.+/);
    });

  test('계통도 인쇄는 그대로 계통도 한 장 (data-print=map)', async ({ page }) => {
    await page.goto('./#/?view=map');
    await tid(page, 'diagram-node-n-acb').waitFor();
    await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
    await expect(page.locator('html')).toHaveAttribute('data-print', 'map');
  });
});

test('수요처 선택이 주소(?preset=)에 실리고, 그 주소로 열면 같은 수요처', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./#/?view=map');
  await tid(page, 'diagram-node-n-acb').waitFor();
  await tid(page, 'preset-trigger').click();
  await tid(page, 'preset-datacenter').click();
  await expect.poll(() => page.url()).toContain('preset=datacenter');
  await page.goto('./#/?view=map&preset=fab');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-preset', 'fab');
  await expect(tid(page, 'preset-trigger')).toHaveAttribute('aria-pressed', 'true');
});
