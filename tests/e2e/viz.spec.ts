/**
 * UX/UI 비주얼라이제이션 고도화 (2026-12-01) — 호버 미리보기 · 발표 투어 · 보유율 히트맵 · 시장 신호 · 휴대폰 세로 기본 보기 · 성능 예산
 */
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import feedJson from '../../src/data/market-feed.json' with { type: 'json' };

const tid = (page: Page, id: string) => page.getByTestId(id);
const SHOT = 'C:/Users/kjmoon/AppData/Local/Temp/claude/692784dc4ab60723/d18e3653-3fd9-4f20-94d1-21c5c8f01a5e/scratchpad/ux/';
const frames = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<number[]>((res) => {
        const ts: number[] = [];
        let last = performance.now();
        const f = (t: number) => {
          ts.push(t - last);
          last = t;
          if (ts.length < 90) requestAnimationFrame(f);
          else res(ts);
        };
        requestAnimationFrame(f);
      }),
  );

test.describe('비주얼라이제이션', () => {
  test('호버 미리보기: 기기 타일에 마우스를 올리면 자사 제품 사진·보유 상태', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.goto('./#/?node=n-acb');
    await page.goto('./#/');
    const tile = tid(page, 'diagram-node-n-acb');
    await tile.scrollIntoViewIfNeeded();
    await tile.hover();
    await expect(tid(page, 'hover-preview')).toBeVisible();
    await expect(tid(page, 'hover-preview')).toContainText('ACB');
    await expect(tid(page, 'hover-reason')).toHaveCount(0); // 보유 기기는 이유 줄 없음
    await page.mouse.move(5, 5);
    await expect(tid(page, 'hover-preview')).toHaveCount(0);
    // 일부 보유(ATS): 왜 일부인지 한 줄 (2026-12-07)
    const ats = tid(page, 'diagram-node-n-ats');
    await ats.scrollIntoViewIfNeeded();
    await ats.hover();
    await expect(tid(page, 'hover-reason')).toContainText('630A');
    await expect(tid(page, 'hover-reason')).toContainText('일부 보유 이유');
    // 상세 패널에도 같은 이유 (2026-12-07)
    await page.goto('./#/?node=n-ats');
    await expect(tid(page, 'detail-reason')).toContainText('630A');
    // 기기 페이지 — 메모 없는 미보유는 판정 근거로
    await page.goto('./#/equipment/la-ehv');
    await expect(tid(page, 'equipment-reason')).toContainText('미보유 이유');
  });

  test('발표 모드·계층 투어: 보기 옵션 → 시작, 다음, 끝내기', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.goto('./#/');
    await tid(page, 'view-options').click();
    await tid(page, 'tour-start').click();
    await expect(tid(page, 'tour-bar')).toBeVisible();
    await expect(tid(page, 'tour-name')).toContainText('L1');
    await expect(page.locator('html')).toHaveClass(/is-presenting/);
    await expect(page.locator('.app-header')).toBeHidden();
    await tid(page, 'tour-next').click();
    await expect(tid(page, 'tour-name')).toContainText('L2');
    await expect(tid(page, 'layer-focus')).toHaveAttribute('data-layer', 'L2');
    await page.keyboard.press('ArrowRight');
    await expect(tid(page, 'tour-name')).toContainText('L3');
    await tid(page, 'tour-stop').click();
    await expect(tid(page, 'tour-bar')).toHaveCount(0);
    await expect(page.locator('.app-header')).toBeVisible();
  });

  test('보유율 히트맵: 계층 × 범주, 칸을 누르면 그 계층만 목록에', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto('./#/gap');
    const heat = tid(page, 'gap-heatmap');
    await expect(heat).toBeVisible();
    // 보유율이 100% 미만인 L4 칸 (예: 계측 33%) → 칸 표시 + 바로 아래에 보유 제품·보유가 필요한 기기
    const cell = heat.locator('[data-testid^="gap-heat-L4-"]').filter({ hasNotText: '100%' }).first();
    await cell.click();
    await expect(cell).toHaveAttribute('aria-pressed', 'true');
    await expect(cell).toHaveClass(/is-picked/);
    await expect(tid(page, 'gap-layer-L4')).toHaveAttribute('aria-pressed', 'true');
    const detail = tid(page, 'gap-heat-detail');
    await expect(detail).toBeVisible();
    await expect(detail).toContainText('보유 제품');
    await expect(tid(page, 'gap-heat-need').locator('li').first()).toBeVisible();
    await expect(detail).toBeInViewport();
    await detail.screenshot({ path: SHOT + 'heat-detail.png' });
    const axe = await new AxeBuilder({ page }).include('[data-testid="gap-heatmap"]').analyze();
    expect(axe.violations.map((v) => `${v.id}: ${v.nodes[0]?.target}`)).toEqual([]);
    await heat.screenshot({ path: SHOT + 'heatmap.png' });
  });

  test('보유율 히트맵: 경쟁사 대비 미대응 표시 (2026-12-02) — 칸에 "경쟁 n", 누르면 경쟁사 제품', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto('./#/gap');
    const heat = tid(page, 'gap-heatmap');
    await expect(heat).toContainText('경쟁 n');
    const cell = tid(page, 'gap-heat-L6-system');
    await expect(tid(page, 'gap-heat-rival-L6-system')).toHaveText(/경쟁 [1-9]/);
    await expect(cell).toHaveAttribute('aria-label', /경쟁사 대비 미대응/);
    await cell.click();
    const detail = tid(page, 'gap-heat-detail');
    await expect(detail).toContainText('경쟁사 대비 미대응');
    await expect(tid(page, 'gap-heat-rivals').first()).toContainText('Schneider Electric(Galaxy)');
    await expect(detail).toContainText('사업부 확인 필요');
    // 계열사 공급(선로·케이블)은 자사 취급 범위 밖 → 히트맵 칸 없음 (2026-12-02)
    await expect(tid(page, 'gap-heat-L3-conductor')).toHaveCount(0);
    await expect(tid(page, 'gap-heat-L1-conductor')).toHaveCount(0);
    const axe = await new AxeBuilder({ page }).include('[data-testid="gap-heatmap"]').analyze();
    expect(axe.violations.map((v) => `${v.id}: ${v.nodes[0]?.target}`)).toEqual([]);
    await heat.screenshot({ path: SHOT + 'heatmap-rival.png' });
  });

  test('시장 신호: 처음엔 켜져 있음, 끄면 사라지고 새로 고쳐도 꺼진 채(사용자가 끈 것만 기억), 다시 켜면 즉시', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.goto('./#/');
    await expect(tid(page, 'market-badges')).toBeAttached();
    await tid(page, 'view-options').click();
    await tid(page, 'market-overlay-toggle').click();
    await expect(tid(page, 'market-badges')).toHaveCount(0);
    await page.reload();
    await expect(tid(page, 'diagram-node-n-acb')).toBeAttached();
    await expect(tid(page, 'market-badges')).toHaveCount(0);
    await tid(page, 'view-options').click();
    const t0 = Date.now();
    await tid(page, 'market-overlay-toggle').click();
    await expect(tid(page, 'market-badges')).toBeAttached();
    expect(Date.now() - t0, '켜기 반응 (화면 멈춤 없음)').toBeLessThan(1000);
  });

  test('상세 패널 관련 뉴스: 제목에 전체 건수, 3건 넘으면 "나머지 N건 더 보기"로 모두 펼침 (배지 건수와 같음)', async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    // 뉴스는 7일 이내만 보이므로 시계를 커밋된 스냅샷 수집 시각에 맞춤
    await page.clock.setFixedTime(new Date(feedJson.fetchedAt));
    await page.goto('./#/?view=map&node=n-tline');
    const list = tid(page, 'market-news');
    await expect(list).toBeVisible();
    const head = page.locator('.mkt__sub', { hasText: '관련 뉴스' });
    const total = Number((await head.innerText()).match(/(\d+)건/)![1]);
    test.skip(total <= 3, '뉴스 3건 이하');
    await expect(list.locator('li')).toHaveCount(3);
    await tid(page, 'market-news-more').click();
    await expect(list.locator('li')).toHaveCount(total);
    await expect(tid(page, 'market-news-more')).toHaveAttribute('aria-expanded', 'true');
  });

  test('휴대폰 세로: 첫 화면은 단계별(계층 카드), 계통맵을 고르면 ?view=map 으로 유지', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('./#/');
    await expect(tid(page, 'view-switch-stage')).toHaveAttribute('aria-pressed', 'true');
    await tid(page, 'view-switch-map').click();
    await expect(page).toHaveURL(/view=map/);
    await expect(tid(page, 'view-switch-map')).toHaveAttribute('aria-pressed', 'true');
  });

  test('페이지가 화면보다 길어지지 않음: 기기 선택(상세 패널)해도 아래로 스크롤해 빈 화면이 나오지 않음', async ({ page }) => {
    for (const [w, h] of [[2000, 580], [1440, 900]]) {
      await page.setViewportSize({ width: w, height: h });
      await page.goto('./#/?view=map&node=n-acb');
      await expect(tid(page, 'detail-panel')).toBeVisible();
      await page.waitForTimeout(500);
      const over = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
      expect(over, `${w}×${h} 넘침`).toBeLessThanOrEqual(1);
    }
  });

  test('성능 예산: 첫 계통도 표시 5초 안, 평소·기기 선택 후 프레임 하위 5% 50ms 이하', async ({ page }) => {
    test.slow();
    await page.setViewportSize({ width: 1600, height: 1000 });
    const t0 = Date.now();
    await page.goto('./#/');
    await expect(tid(page, 'diagram-node-n-acb')).toBeAttached();
    expect(Date.now() - t0, '첫 계통도 표시').toBeLessThan(5000);
    await page.waitForTimeout(2500);
    let f = (await frames(page)).sort((a, b) => a - b);
    expect(f[Math.floor(f.length * 0.95)], '평소 프레임 p95').toBeLessThan(50);
    await tid(page, 'diagram-node-n-acb').click({ force: true });
    await page.waitForTimeout(2500);
    f = (await frames(page)).sort((a, b) => a - b);
    expect(f[Math.floor(f.length * 0.95)], '기기 선택 후 프레임 p95').toBeLessThan(50);
  });
});
