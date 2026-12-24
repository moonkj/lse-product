/** 경쟁 대응 — 사양으로 자사 대응 제품 찾기 (2026-12-01) */
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const SHOT = 'C:/Users/kjmoon/AppData/Local/Temp/claude/692784dc4ab60723/d18e3653-3fd9-4f20-94d1-21c5c8f01a5e/scratchpad/ux/';

// 2026-12-24 리디자인: 경쟁 대응은 '뉴스·경쟁사 제품명 / 사양·견적 파일' 탭 — 이 파일은 사양 탭을 연 상태로 검사
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('lse-counter-mode')) sessionStorage.setItem('lse-counter-mode', 'spec');
  });
});

test('입력 방식 탭: 뉴스 ↔ 사양 전환, 고른 탭만 보임', async ({ page }) => {
  await page.goto('./#/counter');
  await page.getByTestId('counter-mode-news').click();
  await expect(page.getByTestId('counter-mode-news')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('counter-input')).toBeVisible();
  await expect(page.getByTestId('spec-finder')).toHaveCount(0);
  await page.getByTestId('counter-mode-spec').click();
  await expect(page.getByTestId('spec-finder')).toBeVisible();
  await expect(page.getByTestId('counter-input')).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId('spec-finder')).toBeVisible(); // 이 탭에서 고른 값 유지
});

test.describe('사양으로 자사 대응 제품 찾기', () => {
  test('ACB 4000A 100kA → 대응 가능 제품·충족 옵션, 제품 링크', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto('./#/counter');
    await page.getByTestId('spec-input').fill('ACB 4000A 100kA');
    await page.getByTestId('spec-go').click();
    await expect(page.getByTestId('spec-ok')).toBeVisible();
    const row = page.getByTestId('spec-group-ok').locator('li').first();
    await expect(row).toContainText('충족');
    await expect(row.locator('a')).toHaveAttribute('href', /#\/product\//);
    const axe = await new AxeBuilder({ page }).include('[data-testid="spec-finder"]').analyze();
    expect(axe.violations.map((v) => `${v.id}: ${v.nodes[0]?.target}`)).toEqual([]);
    await page.getByTestId('spec-finder').screenshot({ path: SHOT + 'spec-ok.png' });
  });

  test('ACB 8000A → 대응 불가: "개발이 필요합니다" + 가장 가까운 제품', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto('./#/counter');
    await page.getByTestId('spec-sample').filter({ hasText: 'ACB 8000A' }).click();
    const dev = page.getByTestId('spec-dev-needed');
    await expect(dev).toBeVisible();
    await expect(dev).toContainText('개발이 필요합니다');
    await expect(dev).toContainText('가장 가까운 제품');
    await page.getByTestId('spec-finder').screenshot({ path: SHOT + 'spec-dev.png' });
  });

  test('견적 목록(여러 줄) → 항목별 판정 표, 행을 누르면 그 항목 상세', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto('./#/counter');
    await page.getByTestId('spec-sample-list').click();
    await expect(page.getByTestId('spec-summary')).toContainText('5개 항목');
    await expect(page.getByTestId('spec-table').locator('tbody tr')).toHaveCount(5);
    await expect(page.getByTestId('spec-summary')).toContainText('개발 필요');
    await page.getByTestId('spec-item-4').click();
    await expect(page.getByTestId('spec-dev-needed')).toBeVisible();
    await page.getByTestId('spec-finder').screenshot({ path: SHOT + 'spec-list.png' });
  });

  for (const [file, n] of [['spec-list.csv', 3], ['spec-list.xlsx', 2], ['spec.docx', 2], ['spec.pdf', 2]] as const) {
    test(`파일 ${file} → 읽어서 ${n}개 항목 분석`, async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto('./#/counter');
      await page.getByTestId('spec-file').setInputFiles(`tests/fixtures/spec/${file}`);
      await expect(page.getByTestId('spec-file-state')).toContainText('읽었습니다');
      await expect(page.getByTestId('spec-mode')).toContainText('목록으로 판단');
      await expect(page.getByTestId('spec-summary')).toContainText(`${n}개 항목`);
    });
  }

  test('파일을 끌어다 놓기 → 읽어서 분석 (화면이 멈추지 않고 분석 중 표시 후 결과)', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto('./#/counter');
    const box = page.getByTestId('spec-finder');
    await box.evaluate((el) => {
      const dt = new DataTransfer();
      dt.items.add(new File([['품목,사양', 'ACB,4P 4000A 100kA', 'MCCB,3P 250A 50kA', ''].join(String.fromCharCode(10))], 'drop.csv', { type: 'text/csv' }));
      for (const type of ['dragenter', 'dragover', 'drop']) el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }));
    });
    await expect(page.getByTestId('spec-file-state')).toContainText('drop.csv');
    await expect(page.getByTestId('spec-summary')).toContainText('2개 항목');
    await expect(page.getByTestId('spec-input')).toHaveValue('');
  });

  // 2026-12-02 사용자: 자사 카탈로그를 넣었는데 대응 제품 없다고 나옴 · PDF를 넣으면 상세 분석 없이 바로 판단하는 것 같음
  test('자사 카탈로그 PDF → 분석 과정(읽은 범위·후보 순위·사양과 읽은 줄·자사 자료 근거) + 자사 대응 제품', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto('./#/counter');
    await page.getByTestId('spec-file').setInputFiles('tests/fixtures/spec/[Susol_ACB]_Catalog_EN_2026.pdf');
    await expect(page.getByTestId('spec-file-state')).toContainText('1쪽 중 1쪽');
    const trace = page.getByTestId('spec-trace');
    await expect(trace).toBeVisible();
    await expect(trace).toContainText('읽은 범위');
    await expect(page.getByTestId('spec-trace-cands').locator('tbody tr').first()).toContainText('기중차단기');
    await expect(page.getByTestId('spec-trace-cands')).toContainText('파일명 자사 제품명');
    await expect(page.getByTestId('spec-trace-specs')).toContainText('정격전류 6300A');
    await expect(page.getByTestId('spec-trace-specs')).toContainText('Rated current In 6300A');
    await expect(trace).toContainText('정격이 아닌 숫자가 있는 1줄');
    await expect(trace).toContainText('ls-electric.com');
    const own = page.getByTestId('spec-own');
    await expect(own).toContainText('자사 대응 제품');
    await expect(own.getByTestId('spec-own-product').first()).toBeVisible();
    const axe = await new AxeBuilder({ page }).include('[data-testid="spec-finder"]').analyze();
    expect(axe.violations.map((v) => `${v.id}: ${v.nodes[0]?.target}`)).toEqual([]);
    await page.getByTestId('spec-finder').screenshot({ path: SHOT + 'spec-trace.png' });
  });

  test('글자 없는 PDF(스캔·그림) → 파일명의 자사 제품명(GIMAC-B)으로 대응 제품 표시', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto('./#/counter');
    await page.getByTestId('spec-file').setInputFiles('tests/fixtures/spec/[GIMAC-B MAIN]_Manual_EN_202206.pdf');
    await expect(page.getByTestId('spec-file-state')).toContainText('파일명으로 판단');
    const own = page.getByTestId('spec-title-own');
    await expect(own).toContainText('GIMAC-B');
    await expect(own).toContainText('사양 숫자는 비교하지 못했습니다');
  });

  test('분석 방법 안내와 읽은 내용(제품 종류·찾은 말·사양)이 보임', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto('./#/counter');
    await expect(page.getByTestId('spec-how')).toContainText('제품 종류');
    await page.getByTestId('spec-sample').filter({ hasText: 'MCCB 3P 250A 50kA' }).click();
    const read = page.getByTestId('spec-read');
    await expect(read).toContainText('MCCB');
    await expect(read).toContainText("찾은 말");
    await expect(read).toContainText('정격전류 250A');
  });
});


test('관리자 기능 설정에서 사양·파일로 찾기를 끄면 경쟁 대응 화면에서 사라짐 (2026-12-08)', async ({ page }) => {
  await page.goto('./#/counter');
  await expect(page.getByTestId('spec-finder')).toBeVisible();
  await page.evaluate(() => localStorage.setItem('lse-features-preview', JSON.stringify({ specFinder: false })));
  await page.reload();
  await expect(page.getByTestId('counter-input')).toBeVisible();
  await expect(page.getByTestId('spec-finder')).toHaveCount(0);
  await expect(page.getByTestId('counter-mode-spec')).toHaveCount(0);
});
