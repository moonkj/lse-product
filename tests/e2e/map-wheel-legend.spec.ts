/**
 * 2026-12-08 사용자: "마우스 스크롤이 확대 축소인데 -> 스크롤을 상하 이동으로 하고 확대 축소는 상단 메뉴에 %조정", "% 숫자 입력해서 변경",
 * "하단 플로팅 탭은 마우스로 끌어서 이동할 수 있게"
 */
import { expect, test } from '@playwright/test';


test('휠 = 상하 이동(배율 그대로), 배율은 % 칸에 숫자를 넣어 바꿈', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/#/?view=map');
  const pct = page.getByTestId('zoom-pct');
  await expect(pct).toBeVisible();
  const before = await pct.getAttribute('data-pct');
  const vp = page.locator('#diagram-viewport');
  const box = (await vp.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  const top0 = await vp.evaluate((el) => el.scrollTop);
  await page.mouse.wheel(0, 400);
  await expect.poll(() => vp.evaluate((el) => el.scrollTop)).toBeGreaterThan(top0);
  await expect(pct).toHaveAttribute('data-pct', before!);

  const input = page.getByTestId('zoom-pct-input');
  await input.fill('60');
  await input.press('Enter');
  await expect(pct).toHaveAttribute('data-pct', '60');
  await input.fill('120');
  await input.press('Enter');
  await expect(pct).toHaveAttribute('data-pct', '120');
});

test('범례(하단 떠 있는 상자)는 끌어서 옮기고, 새로고침해도 그 자리, 손잡이 두 번 누르면 처음 자리', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/#/?view=map');
  const card = page.getByTestId('legend-card');
  const grip = page.getByTestId('legend-grip');
  await expect(grip).toBeVisible();
  const b0 = (await card.boundingBox())!;
  const g = (await grip.boundingBox())!;
  await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
  await page.mouse.down();
  await page.mouse.move(g.x + 150, g.y - 200, { steps: 10 });
  await page.mouse.up();
  const b1 = (await card.boundingBox())!;
  expect(b1.y).toBeLessThan(b0.y - 150);
  await page.reload();
  await expect.poll(async () => (await card.boundingBox())!.y).toBeLessThan(b0.y - 150);
  await grip.dblclick();
  await expect.poll(async () => Math.round((await card.boundingBox())!.y)).toBe(Math.round(b0.y));
});

test('PC: 범례 항목(버튼) 위에서 눌러 끌어도 옮겨지고, 그 항목은 눌리지 않음 · 그냥 누르면 원래대로 강조', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/#/?view=map');
  const card = page.getByTestId('legend-card');
  const item = card.locator('.dlegend__btn').first();
  await expect(item).toBeVisible();
  const b0 = (await card.boundingBox())!;
  const i = (await item.boundingBox())!;
  await page.mouse.move(i.x + i.width / 2, i.y + i.height / 2);
  await page.mouse.down();
  await page.mouse.move(i.x + 100, i.y - 180, { steps: 10 });
  await page.mouse.up();
  const b1 = (await card.boundingBox())!;
  expect(b1.y).toBeLessThan(b0.y - 150);
  await expect(card).not.toHaveAttribute('data-focus', /.+/);
  await item.click();
  await expect(card).toHaveAttribute('data-focus', /.+/);
});

test('휴대폰: 범례는 "범례" 버튼으로 접혀 있고 누르면 펼쳐짐', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/?view=map');
  const toggle = page.getByTestId('legend-toggle');
  await expect(toggle).toBeVisible();
  await toggle.click();
  await expect(page.getByTestId('legend')).toBeVisible();
});
