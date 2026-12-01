import { test } from '@playwright/test';
for (const [w, h, q] of [[1600, 1000, './#/?view=map'], [1600, 1000, './#/?view=map&node=n-acb'], [1280, 800, './#/?view=map&node=n-acb']] as const)
test(`print ${w}x${h} ${q}`, async ({ page }) => {
  await page.setViewportSize({ width: w, height: h });
  await page.goto(q);
  await page.getByTestId('diagram-node-n-acb').waitFor();
  await page.waitForTimeout(1500);
  await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
  const pdf = await page.pdf({ format: 'A4', preferCSSPageSize: true });
  const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length;
  console.log('PAGES', w, h, q, pages);
});
