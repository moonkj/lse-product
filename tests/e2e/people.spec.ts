/**
 * 담당자별 보기 (/#/people, 2026-12-04) — 잠김·고객 보기에선 이름이 안 보이고, 열면 이름 찾기(전체 표 없음) → 한 사람의 할 일·항목
 * 실제 암호 파일 대신 '이 탭에서 연 상태'(sessionStorage lse-mgmt-open)에 가짜 데이터를 넣어 확인. 이름은 URL 에 들어가지 않아야 함.
 */
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const now = new Date();
const ym = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const past = ym(new Date(now.getFullYear(), now.getMonth() - 2, 1));
const soon = new Date(now.getTime() + 5 * 86_400_000).toISOString().slice(0, 10);
const DATA = {
  v: 1,
  editors: [{ id: 'kim000000001', name: '김테스트 (SST팀)' }],
  equipment: {
    rectifier: {
      strategy: { name: '홍테스트', team: '전력상품전략팀' },
      productTeam: { team: 'SST 개발팀', owner: { name: '김테스트M' } },
      stage: 'development',
      health: 'at-risk',
      editorIds: ['kim000000001'],
      milestones: [
        { id: 'a', label: 'G1 완료', date: past, status: 'doing', owner: '김테스트' },
        { id: 'b', label: 'G2 착수', date: soon, status: 'planned', owner: '김테스트' },
      ],
      members: [{ name: '이테스트', role: '설계' }],
      risks: [{ id: 'r1', text: '인증 일정', level: 'high', status: 'open', owner: '김테스트' }],
      links: [],
    },
    vcb: { strategy: { name: '홍테스트' }, milestones: [], members: [{ name: '김테스트', role: '검토' }], risks: [], links: [] },
  },
  products: {},
  custom: {},
};
const open = (page: Page) => page.addInitScript((d) => sessionStorage.setItem('lse-mgmt-open', JSON.stringify(d)), DATA);

// 사이트 기능 설정(src/data/features.json)은 관리자가 바꾸는 값 — 2026-12-09 과제 진행 정보(mgmtInfo)를 끔.
// 이 파일은 켜진 상태의 화면을 검사하므로 '이 브라우저에서만 미리 보기'로 켠다. 테스트가 직접 값을 넣으면(끄기 검사) 그대로 둔다
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('lse-features-preview')) localStorage.setItem('lse-features-preview', JSON.stringify({ mgmtInfo: true }));
  });
});

test('잠겨 있으면 이름 없이 사내 정보 열기만', async ({ page }) => {
  await page.goto('./#/people');
  await expect(page.getByTestId('people-page')).toBeVisible();
  await expect(page.getByTestId('people-search')).toHaveCount(0);
  await expect(page.getByTestId('people-page')).not.toContainText('테스트');
});

test('이름 일부로 찾기 → 할 일·담당 항목, 전체 표 없음, 이름은 주소에 안 들어감', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await open(page);
  await page.goto('./#/people');
  // 전체 담당자 표는 없고 찾기 안내만 (2026-12-04 사용자)
  await expect(page.getByTestId('people-hint')).toBeVisible();
  await expect(page.getByTestId('people-overview')).toHaveCount(0);
  await expect(page.getByTestId('people-page')).not.toContainText('홍테스트');
  expect((await new AxeBuilder({ page }).include('[data-testid="people-page"]').analyze()).violations.map((v) => v.id)).toEqual([]);

  // 콤보박스: 일부만 → ↓ Enter
  const q = page.getByTestId('people-search');
  await q.fill('김테');
  await expect(page.getByTestId('people-option')).toHaveCount(1);
  await q.press('ArrowDown');
  await q.press('Enter');
  const one = page.getByTestId('people-person');
  await expect(page.locator('#people-one-h')).toBeFocused(); // 고른 뒤 제목으로 초점
  await expect(one.getByRole('heading', { name: /김테스트/ })).toBeVisible();
  await expect(one).toContainText('SST팀');
  const todo = page.getByTestId('people-todo');
  await expect(todo).toContainText('G1 완료');
  await expect(todo).toContainText('끝났으면 완료를 눌러 주세요');
  await expect(todo.getByRole('link', { name: '완료 누르러 가기' })).toHaveAttribute('href', /mgmt-edit/);
  await expect(todo).toContainText('D-');
  await expect(todo).toContainText('인증 일정');
  const items = one.getByTestId('people-items').first();
  await expect(items.locator('tbody tr')).toHaveCount(1); // 담당 1건 (참여만은 접어 둠)
  await expect(items).toContainText('제품 담당');
  await expect(items).toContainText('마일스톤 담당');
  await expect(one.locator('details summary')).toContainText('참여만 하는 항목 1건');
  expect(page.url()).not.toContain(encodeURIComponent('김'));
  expect(page.url()).not.toContain('김');
  expect((await new AxeBuilder({ page }).include('[data-testid="people-page"]').analyze()).violations.map((v) => v.id)).toEqual([]);
  await page.screenshot({ path: test.info().outputPath('person.png'), fullPage: true });

  // 모바일: 카드처럼 (표 의미는 role 로 유지 — axe 로 확인)
  await page.setViewportSize({ width: 390, height: 844 });
  expect((await new AxeBuilder({ page }).include('[data-testid="people-page"]').analyze()).violations.map((v) => v.id)).toEqual([]);
  await page.screenshot({ path: test.info().outputPath('person-mobile.png'), fullPage: true });
  await one.getByTestId('people-back').click();
  await expect(page.getByTestId('people-hint')).toBeVisible();
});

test('고객 보기에서는 열리지 않음', async ({ page }) => {
  await open(page);
  await page.goto('./#/people?cv=1');
  await expect(page.getByTestId('people-page')).toHaveCount(0);
});

test('담당·일정 영역·개발 일정에서 담당자별 보기로', async ({ page }) => {
  await open(page);
  await page.goto('./#/equipment/rectifier');
  await page.getByTestId('mgmt-people-link').first().click();
  await expect(page.getByTestId('people-hint')).toBeVisible();
});

test('담당·일정은 제품 정보에서 (담당자 수정 버튼), 자사 제품이 있는 기기 전체 화면에는 기기 단위 일정이 있을 때만', async ({ page }) => {
  await open(page);
  await page.goto('./#/product/P01062');
  const sec = page.getByTestId('mgmt-section');
  await expect(sec).toBeVisible();
  await expect(sec.getByTestId('mgmt-owner-edit')).toBeVisible();
  await expect(sec).not.toContainText('관리자 화면에서 입력');
  // 자사 제품이 있고 기기 단위 일정이 없는 기기는 없음
  await page.goto('./#/equipment/acb');
  await expect(page.getByTestId('equipment-role-text')).toBeVisible();
  await expect(page.getByTestId('mgmt-section')).toHaveCount(0);
  // 자사 제품이 있어도 기기 단위 일정이 입력돼 있으면 보임 (2026-12-07 SST — Smart DC Solution 연결 뒤 일정이 안 보이던 문제)
  await page.goto('./#/equipment/vcb');
  await expect(page.getByTestId('equipment-role-text')).toBeVisible();
  await expect(page.getByTestId('mgmt-section')).toBeVisible();
  await page.goto('./#/?node=n-vcb');
  await expect(page.getByTestId('detail-panel').getByTestId('mgmt-section')).toBeVisible();
  // 자사 제품이 없는 개발 중 기기(정류기)는 기기 화면에서 그대로 (SST 는 2026-12-04 Smart DC Solution 연결)
  await page.goto('./#/equipment/rectifier');
  await expect(page.getByTestId('mgmt-section')).toBeVisible();
});

test('관리자 기능 설정에서 과제 진행 정보를 끄면 담당·일정·개발 일정·담당자별 보기가 모두 숨음 (2026-12-08)', async ({ page }) => {
  await open(page);
  await page.goto('./#/equipment/rectifier');
  await expect(page.getByTestId('mgmt-section')).toBeVisible();
  // 관리자 '이 브라우저에서만 미리 보기'로 끈 상태
  await page.evaluate(() => localStorage.setItem('lse-features-preview', JSON.stringify({ mgmtInfo: false })));
  await page.reload();
  await expect(page.getByTestId('equipment-role-text')).toBeVisible();
  await expect(page.getByTestId('mgmt-section')).toHaveCount(0);
  await page.goto('./#/product/P01062');
  await expect(page.getByTestId('product-page').or(page.locator('h1')).first()).toBeVisible();
  await expect(page.getByTestId('mgmt-section')).toHaveCount(0);
  await page.goto('./#/?node=n-vcb');
  await expect(page.getByTestId('detail-panel')).toBeVisible();
  await expect(page.getByTestId('detail-panel').getByTestId('mgmt-section')).toHaveCount(0);
  await page.goto('./#/people');
  await expect(page.getByTestId('people-page')).toHaveCount(0);
  await expect(page).not.toHaveURL(/people/);
});
