/**
 * 2026-12-08 페르소나(모바일): 첫 계통맵 화면에 온전히 보이는 타일이 적고 옆 열이 반쯤 잘림
 * → 휴대폰 첫 화면은 두 열(국내: LA·WHM·CT/PT + LBS/ASS·MOF·VCB)이 화면 폭에 다 들어오게.
 */
import { expect, test } from '@playwright/test';

async function tiles(page: import('@playwright/test').Page) {
  return page.evaluate(() => {
    const vp = document.getElementById('diagram-viewport')!.getBoundingClientRect();
    const full: string[] = [];
    const cutSide: string[] = [];
    document.querySelectorAll('#diagram-viewport [role=button][aria-label], #diagram-viewport button[aria-label]').forEach((b) => {
      const r = b.getBoundingClientRect();
      if (r.width < 60 || r.height < 60) return;
      if (!(r.bottom > vp.top && r.top < vp.bottom && r.right > vp.left && r.left < vp.right)) return;
      const name = (b.getAttribute('aria-label') ?? '').split(' ')[0];
      const inX = r.left >= vp.left && r.right <= vp.right;
      if (inX && r.top >= vp.top && r.bottom <= vp.bottom) full.push(name);
      // 아래(비교 바 근처)로 걸친 타일은 괜찮고, 옆으로 잘린 타일은 1px 넘게 보이면 안 됨
      else if (!inX && r.top < vp.bottom - 120 && Math.min(r.right, vp.right) - Math.max(r.left, vp.left) > 12) cutSide.push(name);
    });
    return { full, cutSide };
  });
}

for (const vp of [{ width: 390, height: 844 }, { width: 360, height: 740 }]) {
  test(`휴대폰 ${vp.width}px 첫 계통맵: 두 열 6개 타일이 온전히 보이고 옆으로 잘린 타일 없음`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: vp, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    await page.goto('/#/?view=map');
    await expect(page.locator('#diagram-viewport [aria-label^="VCB 진공차단기"]')).toBeVisible();
    await expect.poll(async () => (await tiles(page)).full.length).toBeGreaterThanOrEqual(6);
    const t = await tiles(page);
    for (const n of ['LA', 'WHM', 'CT/PT', 'LBS/ASS', 'MOF', 'VCB']) expect(t.full, n).toContain(n);
    expect(t.cutSide).toEqual([]);
    await ctx.close();
  });
}

test('휴대폰 미국(UL) 첫 계통맵: ACB·MCCB·ATS 온전히, 옆으로 잘린 타일 없음', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  await page.goto('/#/?view=map&grid=us');
  await expect(page.locator('#diagram-viewport [aria-label^="ACB"]')).toBeVisible();
  await expect.poll(async () => (await tiles(page)).full.length).toBeGreaterThanOrEqual(3);
  const t = await tiles(page);
  for (const n of ['ACB', 'MCCB', 'ATS']) expect(t.full, n).toContain(n);
  expect(t.cutSide).toEqual([]);
  await ctx.close();
});
