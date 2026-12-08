/**
 * 2026-12-08 사용자:
 *  - "예비율 정상일 때 전원표기(녹색 점) 느리게 점멸"
 *  - "아이패드 화면에서는 상세 버튼이 예비율 데이터를 좀 가림 → 상세 버튼 위치를 아래로"
 * 수급 값은 테스트용 가짜 응답(정상 단계, 지금 시각)으로 넣는다.
 */
import { expect, test, type Page } from '@playwright/test';

function fakeSupply() {
  const now = new Date();
  const row = { t: now.toISOString(), demand: 78.2, supply: 102.4, reserve: 24.2, rate: 30.9 };
  return { asof: row.t, rows: [row], latest: row, source: 'test' };
}

async function mockSupply(page: Page) {
  const body = JSON.stringify(fakeSupply());
  await page.route('**/api/supply*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body }));
  await page.route('**/data/supply.json*', (r) => r.fulfill({ status: 200, contentType: 'application/json', body }));
}

const box = async (page: Page, sel: string) => {
  const b = await page.locator(sel).first().boundingBox();
  if (!b) throw new Error(`no box: ${sel}`);
  return b;
};
const overlap = (a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

test.describe('수급 알약 — 정상 점 깜빡임 · 아이패드 상세 버튼', () => {
  test('정상이면 점이 초록으로 천천히 깜빡임', async ({ page }) => {
    await mockSupply(page);
    await page.goto('/#/');
    const icon = page.locator('.supply__pill[data-tone="normal"] .supply__icon');
    await expect(icon).toBeVisible();
    const st = await icon.evaluate((e) => {
      const cs = getComputedStyle(e);
      return { name: cs.animationName, dur: parseFloat(cs.animationDuration), color: cs.color };
    });
    expect(st.name).toBe('supply-live');
    expect(st.dur).toBeGreaterThanOrEqual(2);
    // 초록 계열 (g 가 r·b 보다 큼)
    const [r, g, b] = st.color.match(/\d+/g)!.map(Number);
    expect(g).toBeGreaterThan(r);
    expect(g).toBeGreaterThan(b);
  });

  for (const lang of ['ko', 'en'] as const) {
    test(`태블릿·데스크톱 폭 (${lang}): 수급 알약까지 도구줄 한 줄 안, 폭 맞춤 보임, 상세 버튼과 겹치지 않음`, async ({ browser }) => {
      for (const w of [1024, 1180, 1255, 1366, 1440]) {
        const ctx = await browser.newContext({ viewport: { width: w, height: 800 }, hasTouch: true });
        const page = await ctx.newPage();
        await page.addInitScript((l) => localStorage.setItem('lse-lang', l), lang);
        await mockSupply(page);
        await page.goto('/#/');
        const pill = page.locator('.supply__pill');
        await expect(pill).toBeVisible();
        await expect(page.getByTestId('zoom-fit-width'), `w=${w}`).toBeVisible();
        // 단계 조정(다음 프레임) 뒤 잼
        await expect
          .poll(async () => page.evaluate(() => {
            const main = document.querySelector('.dtool__main')!.getBoundingClientRect();
            const p = document.querySelector('.supply__pill')!.getBoundingClientRect();
            return p.right <= main.right + 1 && main.height < 60;
          }), { message: `w=${w}`, timeout: 15_000 })
          .toBe(true);
        const p = await box(page, '.supply__pill');
        // 옆 버튼(사고 시뮬레이션)과 같은 높이 (2026-12-08 사용자)
        const sim = await box(page, '.dsim-toggle');
        expect(Math.abs(p.height - sim.height), `w=${w} pill ${p.height} vs ${sim.height}`).toBeLessThanOrEqual(1);
        const r = await box(page, '[data-testid="panel-rail-open"]');
        // 상세 버튼은 계통도 상자 위끝부터 (2026-12-08 사용자: 너무 내려오지 않게)
        const railTop = await page.evaluate(() => {
          const rail = document.querySelector<HTMLElement>('[data-testid="panel-rail"]')!;
          const vp = document.getElementById('diagram-viewport')!.getBoundingClientRect();
          return { v: rail.style.getPropertyValue('--rail-top'), want: Math.round(vp.top - rail.getBoundingClientRect().top), coarse: matchMedia('(pointer: coarse)').matches, vpTop: vp.top };
        });
        expect(railTop.v, `w=${w}`).toBe(`${railTop.want}px`);
        if (railTop.coarse) expect(Math.abs(r.y - railTop.vpTop), `w=${w}`).toBeLessThanOrEqual(2);
        expect(overlap(p, r), `w=${w}`).toBe(false);
        await pill.click();
        const pop = await box(page, '.supply__pop');
        expect(pop.x + pop.width, `w=${w}`).toBeLessThanOrEqual(w);
        expect(overlap(pop, r), `w=${w}`).toBe(false);
        await ctx.close();
      }
    });
  }
});
