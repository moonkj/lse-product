/**
 * 관리자 '담당·일정' (2026-12-04 개편) — 새로 만들기 → 항목 상세 입력(단계별 카드) → 신규 기기 추가 → 미리 보기 → 반영 대화상자
 * (실제 반영은 서버 비밀번호가 필요해 하지 않음)
 */
import { test, expect, type BrowserContext } from '@playwright/test';
import { applyPatch, checkCode, codeFor } from '../../functions/api/mgmt/publish';

/**
 * 담당·일정 서버(/api/mgmt/*)를 흉내 — 실제 사이트·저장소를 건드리지 않음. 합치기 규칙은 실제 서버 코드(applyPatch) 그대로.
 * 처음엔 파일 없음(서버가 원본 — 사이트에 들어 있는 암호 파일보다 우선).
 */
const ADMIN_PW = 'admin-pass-e2e';
function fakeServer(context: BrowserContext) {
  const st: { file: unknown; posts: Record<string, unknown>[] } = { file: null, posts: [] };
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
  const reply = (status: number, body: unknown) => ({ status, headers: { ...cors, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  void context.route('https://lse-grid-map.pages.dev/api/mgmt/**', async (route) => {
    const r = route.request();
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (r.method() === 'GET') return route.fulfill(reply(200, { file: st.file }));
    const body = r.postDataJSON() as Record<string, unknown>;
    if (r.url().endsWith('/code')) {
      if (body.password !== ADMIN_PW) return route.fulfill(reply(401, { error: '관리자 비밀번호가 맞지 않습니다' }));
      return route.fulfill(reply(200, { code: await codeFor(ADMIN_PW, String(body.editorId)) }));
    }
    st.posts.push(body);
    const id = typeof body.code === 'string' ? await checkCode(ADMIN_PW, body.code) : null;
    const who = body.password === ADMIN_PW ? ({ admin: true } as const) : id ? { editorId: id } : null;
    if (!who) return route.fulfill(reply(401, { error: '비밀번호·코드가 맞지 않습니다' }));
    const now = new Date().toISOString();
    if (body.full) st.file = { ...(body.full as object), updatedAt: now };
    else {
      const next = applyPatch(st.file, body.patch, who, now);
      if (Array.isArray(next)) return route.fulfill(reply(next[0], { error: next[1] }));
      st.file = next;
    }
    return route.fulfill(reply(200, { ok: true, sha: 'e2e', url: 'https://github.com/moonkj/lse-product/commit/e2e' }));
  });
  return st;
}
test.beforeEach(({ context }) => {
  fakeServer(context);
});

const SHOT = 'C:/Users/kjmoon/AppData/Local/Temp/claude/692784dc4ab60723/d18e3653-3fd9-4f20-94d1-21c5c8f01a5e/scratchpad/fix5/';
const tid = (page: import('@playwright/test').Page, id: string) => page.getByTestId(id);

test('담당·일정: 상세 입력·신규 기기 추가·미리 보기', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.addInitScript(() => sessionStorage.setItem('lse-admin-unlocked', '771a6d337b353dee'));
  await page.goto('./#/admin');
  await tid(page, 'admin-tab-mgmt').click();
  // 처음: 열람 비밀번호 정해 새로 만들기 (12자 미만은 거부)
  await tid(page, 'admin-mgmt-password').fill('short');
  await tid(page, 'admin-mgmt-password2').fill('short');
  await tid(page, 'admin-mgmt-open').click();
  await expect(page.getByRole('alert')).toContainText('12자 이상');
  await tid(page, 'admin-mgmt-password').fill('viewing-pass-2026!');
  await tid(page, 'admin-mgmt-password2').fill('viewing-pass-2026!');
  await tid(page, 'admin-mgmt-open').click();

  // 개발 중 기기(SST) — 기본 정보
  await tid(page, 'admin-mgmt-item-sst').click();
  await tid(page, 'admin-mgmt-stage-development').click();
  await tid(page, 'admin-mgmt-progress-auto').uncheck();
  await tid(page, 'admin-mgmt-progress').fill('35');
  await tid(page, 'admin-mgmt-health-at-risk').click();
  await tid(page, 'admin-mgmt-summary').fill('데이터센터 800V DC 배전용 반도체 변압기');
  await page.screenshot({ path: SHOT + 'admin-mgmt-basic.png' });
  // 담당·참여자
  await tid(page, 'admin-mgmt-next').click();
  await tid(page, 'admin-mgmt-strategy').fill('담당자A');
  await tid(page, 'admin-mgmt-team').fill('SST 개발팀');
  await tid(page, 'admin-mgmt-add-member').click();
  // 일정 — 상세 틀 7단계
  await tid(page, 'admin-mgmt-sec-schedule').click();
  await tid(page, 'admin-mgmt-template-detail').click();
  await expect(tid(page, 'admin-mgmt-ms-row')).toHaveCount(7);
  await page.screenshot({ path: SHOT + 'admin-mgmt-schedule.png', fullPage: true });
  // 이슈
  await tid(page, 'admin-mgmt-sec-risks').click();
  await tid(page, 'admin-mgmt-add-risk').click();
  // 미리 보기
  await tid(page, 'admin-mgmt-sec-preview').click();
  const pv = tid(page, 'admin-mgmt-preview');
  await expect(pv).toContainText('담당자A');
  await expect(pv).toContainText('주의');
  await expect(pv).toContainText('데이터센터 800V DC');
  await expect(pv).toContainText('35%');
  await expect(pv).toContainText('개발 중');
  await expect(pv.getByTestId('mgmt-timeline').locator('li')).toHaveCount(7);
  await page.screenshot({ path: SHOT + 'admin-mgmt-preview.png', fullPage: true });

  // SSCB 아래 신규 기기 추가
  await tid(page, 'admin-mgmt-item-sscb').click();
  await tid(page, 'admin-mgmt-add-under').click();
  await tid(page, 'admin-mgmt-add-name').fill('2세대 반도체 차단기 (DC 1.5kV)');
  await tid(page, 'admin-mgmt-add-submit').click();
  await expect(page.locator('[data-testid^="admin-mgmt-custom-"]')).toHaveCount(1);
  await expect(page.locator('.admin-mgmt__head h3')).toContainText('2세대 반도체 차단기');
  await page.screenshot({ path: SHOT + 'admin-mgmt-custom.png', fullPage: true });

  // 반영 → 관리자 반영 대화상자가 열림 (암호화된 파일)
  await tid(page, 'admin-mgmt-publish').click();
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('담당·일정: 한 번 정하면 다시 묻지 않음 · 비밀번호 바꾸기 · 잊기', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.addInitScript(() => sessionStorage.setItem('lse-admin-unlocked', '771a6d337b353dee'));
  await page.goto('./#/admin');
  await tid(page, 'admin-tab-mgmt').click();
  await tid(page, 'admin-mgmt-password').fill('viewing-pass-2026!');
  await tid(page, 'admin-mgmt-password2').fill('viewing-pass-2026!');
  await expect(tid(page, 'admin-mgmt-remember')).toBeChecked();
  await tid(page, 'admin-mgmt-open').click();
  await tid(page, 'admin-mgmt-item-sst').click();
  await tid(page, 'admin-mgmt-summary').fill('이어서 편집 확인');
  await page.waitForTimeout(1500); // 자동 저장(암호화)

  // 다시 들어오면 비밀번호를 묻지 않고, 작성 중 내용이 그대로
  await page.reload();
  await tid(page, 'admin-tab-mgmt').click();
  await expect(tid(page, 'admin-mgmt-password')).toHaveCount(0);
  await tid(page, 'admin-mgmt-item-sst').click();
  await expect(tid(page, 'admin-mgmt-summary')).toHaveValue('이어서 편집 확인');
  expect(await page.evaluate(() => localStorage.getItem('lse-mgmt-draft'))).not.toContain('이어서');

  // 비밀번호 바꾸기 (짧으면 거부)
  await page.locator('[data-testid="admin-mgmt-pw"] summary').click();
  await tid(page, 'admin-mgmt-newpw').fill('short');
  await tid(page, 'admin-mgmt-newpw2').fill('short');
  await tid(page, 'admin-mgmt-changepw').click();
  await expect(tid(page, 'admin-mgmt-pw')).toContainText('12자 이상');
  await tid(page, 'admin-mgmt-newpw').fill('new-viewing-pass-27');
  await tid(page, 'admin-mgmt-newpw2').fill('new-viewing-pass-27');
  await tid(page, 'admin-mgmt-changepw').click();
  await expect(tid(page, 'admin-mgmt-pw')).toContainText('바꿨습니다');
  expect(await page.evaluate(() => localStorage.getItem('lse-mgmt-pw'))).toBe('new-viewing-pass-27');

  // 잊기 → 다시 들어오면 물음 (새 비밀번호로 열림)
  await tid(page, 'admin-mgmt-forget').click();
  await page.waitForTimeout(1200);
  await page.reload();
  await tid(page, 'admin-tab-mgmt').click();
  await tid(page, 'admin-mgmt-password').fill('new-viewing-pass-27');
  await expect(tid(page, 'admin-mgmt-password2')).toHaveCount(0);
  await tid(page, 'admin-mgmt-open').click();
  await tid(page, 'admin-mgmt-item-sst').click();
  await expect(tid(page, 'admin-mgmt-summary')).toHaveValue('이어서 편집 확인');
});

test('담당·일정: 넓은 창 전체를 쓰고, 1~6 메뉴를 바꿔도 편집 영역 크기가 그대로', async ({ page }) => {
  await page.setViewportSize({ width: 2000, height: 1240 });
  await page.addInitScript(() => sessionStorage.setItem('lse-admin-unlocked', '771a6d337b353dee'));
  await page.goto('./#/admin');
  await tid(page, 'admin-tab-mgmt').click();
  await tid(page, 'admin-mgmt-password').fill('viewing-pass-2026!');
  await tid(page, 'admin-mgmt-password2').fill('viewing-pass-2026!');
  await tid(page, 'admin-mgmt-open').click();
  const box = async () => page.locator('.admin-mgmt__form').boundingBox();
  const empty = (await box())!;
  expect(empty.width).toBeGreaterThan(1500); // 창 폭(2000) - 목록(340) - 여백
  await tid(page, 'admin-mgmt-item-sst').click();
  const sizes = [];
  for (const id of ['basic', 'people', 'schedule', 'risks', 'links', 'preview']) {
    await tid(page, `admin-mgmt-sec-${id}`).click();
    const b = (await box())!;
    sizes.push([Math.round(b.x), Math.round(b.width), Math.round(b.height)]);
  }
  expect(new Set(sizes.map((s) => s.join()))).toHaveProperty('size', 1);
  expect(sizes[0][1]).toBe(Math.round(empty.width));
  // 화면 아래로 넘치지 않음 (페이지 스크롤 없음)
  expect(await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1)).toBe(true);
  await tid(page, 'admin-mgmt-sec-schedule').click();
  await page.screenshot({ path: SHOT + 'admin-mgmt-wide.png' });
});

test('담당·일정: 과제요약서를 넣으면 항목·예정 일정을 찾아 고른 것만 넣음', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.addInitScript(() => sessionStorage.setItem('lse-admin-unlocked', '771a6d337b353dee'));
  await page.goto('./#/admin');
  await tid(page, 'admin-tab-mgmt').click();
  await tid(page, 'admin-mgmt-password').fill('viewing-pass-2026!');
  await tid(page, 'admin-mgmt-password2').fill('viewing-pass-2026!');
  await tid(page, 'admin-mgmt-open').click();
  await tid(page, 'admin-mgmt-item-sscb').click();
  await tid(page, 'admin-mgmt-import').click();
  const doc = [
    '과제명 : 데이터센터용 DC 1.5kV 반도체 차단기 개발',
    '주관 부서 : 전력기기개발팀',
    '과제 책임자 : 홍길동 책임',
    '개발 목표',
    '정격 DC 1500V / 400A',
    '차단 시간 10µs 이하',
    '대상 고객 : 하이퍼스케일 데이터센터',
    '추진 일정',
    '설계 | 2025.04 | 2025.08',
    '시제품 제작 | 2025.09 | 2026.02',
    '인증 | 2030.03 | 2030.06',
    '출시 목표 : 2030.12',
  ].join('\n');
  // 과제요약서 + 별도 일정표(CSV)를 한꺼번에 — 파일마다 분석해 합침 (같은 이름 단계는 하나로)
  const sched = ['단계,시작,종료', '인증,2030.03,2030.06', '양산 준비,2030.07,2030.10'].join('\n');
  await tid(page, 'admin-import-file').setInputFiles([
    { name: '과제요약서_SSCB.txt', mimeType: 'text/plain', buffer: Buffer.from(doc, 'utf-8') },
    { name: '일정표_SSCB.csv', mimeType: 'text/csv', buffer: Buffer.from(sched, 'utf-8') },
  ]);
  await expect(tid(page, 'admin-import-found')).toContainText('찾은 내용');
  await expect(page.locator('.admin-import__drop')).toContainText('읽은 파일 2개');
  await expect(tid(page, 'admin-import-ms')).toHaveCount(4);
  await expect(tid(page, 'admin-import-ms').first()).toContainText('완료');
  await expect(tid(page, 'admin-import-ms').last()).toContainText('예정');
  await page.screenshot({ path: SHOT + 'admin-import.png' });
  // 대상 고객은 빼고 넣기
  await tid(page, 'admin-import-pick-customers').uncheck();
  await tid(page, 'admin-import-apply').click();
  await expect(page.getByRole('status').filter({ hasText: '파일에서 넣었습니다' })).toBeVisible();
  await expect(tid(page, 'admin-mgmt-ms-row')).toHaveCount(4);
  await tid(page, 'admin-mgmt-sec-preview').click();
  const pv = tid(page, 'admin-mgmt-preview');
  await expect(pv).toContainText('전력기기개발팀');
  await expect(pv).toContainText('홍길동 책임');
  await expect(pv).toContainText('정격 DC 1500V');
  await expect(pv).not.toContainText('하이퍼스케일');
  await expect(pv).toContainText('2030-12');
});

test('담당·일정: 관리자가 담당자를 지정하면 제품 담당자가 수정 코드로 맡은 항목만 고침', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
  await ctx.unrouteAll();
  const server = fakeServer(ctx);
  const page = await ctx.newPage();
  await page.addInitScript(() => sessionStorage.setItem('lse-admin-unlocked', '771a6d337b353dee'));
  await page.goto('./#/admin');
  await tid(page, 'admin-tab-mgmt').click();
  await tid(page, 'admin-mgmt-password').fill('viewing-pass-2026!');
  await tid(page, 'admin-mgmt-password2').fill('viewing-pass-2026!');
  await tid(page, 'admin-mgmt-remember').uncheck();
  await tid(page, 'admin-mgmt-open').click();

  // 담당자 추가 → SST 에 지정, VCB 는 지정 안 함
  await page.locator('[data-testid="admin-mgmt-editors"] summary').click();
  await tid(page, 'admin-mgmt-editor-name').fill('김담당 (SST 개발팀)');
  await tid(page, 'admin-mgmt-editor-add').click();
  await page.locator('[data-testid="admin-mgmt-editors"] summary').click();
  await tid(page, 'admin-mgmt-item-sst').click();
  await tid(page, 'admin-mgmt-summary').fill('관리자가 쓴 개요');
  await tid(page, 'admin-mgmt-sec-people').click();
  await page.locator('[data-testid^="admin-mgmt-assign-"]').check();
  await tid(page, 'admin-mgmt-item-vcb').click();
  await tid(page, 'admin-mgmt-sec-basic').click();
  await tid(page, 'admin-mgmt-summary').fill('VCB 개요');

  // 수정 코드 받기 (관리자 비밀번호 필요)
  await page.locator('[data-testid="admin-mgmt-editors"] summary').click();
  await tid(page, 'admin-mgmt-codepw').fill(ADMIN_PW);
  await page.locator('[data-testid^="admin-mgmt-getcode-"]').click();
  const code = (await page.locator('[data-testid^="admin-mgmt-code-"]').textContent())!.trim();
  expect(code).toMatch(/^[a-z0-9]{12}-[A-Za-z0-9_-]{22}$/);
  await page.screenshot({ path: SHOT + 'admin-mgmt-editors.png' });
  await page.locator('[data-testid="admin-mgmt-editors"] summary').click();

  // 관리자 반영 (처음이라 통째로)
  await tid(page, 'admin-mgmt-publish').click();
  await tid(page, 'admin-publish-password').fill(ADMIN_PW);
  await tid(page, 'admin-publish-submit').click();
  await expect(tid(page, 'admin-publish-done')).toBeVisible();
  expect(server.posts[0].full).toBeTruthy();
  const stored = JSON.stringify(server.file);
  expect(stored).not.toContain('김담당');
  expect(stored).not.toContain('관리자가 쓴');
  expect((server.file as { editors: Record<string, string[]> }).editors).toEqual({ 'equipment:sst': [code.split('-')[0]] });
  await tid(page, 'admin-publish-done').getByRole('button', { name: '닫기' }).click();

  // 제품 담당자 — 다른 PC (새 브라우저 상태, 같은 서버)
  const ctx2 = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
  const st2 = server; // 같은 서버 상태 (관리자가 올린 파일)를 이어서 씀
  await ctx2.route('https://lse-grid-map.pages.dev/api/mgmt/**', async (route) => {
    const r = route.request();
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type' };
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (r.method() === 'GET') return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ file: st2.file }) });
    const body = r.postDataJSON() as Record<string, unknown>;
    st2.posts.push(body);
    const id = typeof body.code === 'string' ? await checkCode(ADMIN_PW, body.code) : null;
    if (!id) return route.fulfill({ status: 401, headers: cors, contentType: 'application/json', body: JSON.stringify({ error: '수정 코드가 맞지 않습니다' }) });
    const next = applyPatch(st2.file, body.patch, { editorId: id }, new Date().toISOString());
    if (Array.isArray(next)) return route.fulfill({ status: next[0], headers: cors, contentType: 'application/json', body: JSON.stringify({ error: next[1] }) });
    st2.file = next;
    return route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({ ok: true, sha: 'e2e2', url: 'https://github.com/x' }) });
  });
  const p2 = await ctx2.newPage();
  await p2.goto('./#/mgmt-edit');
  await tid(p2, 'admin-mgmt-password').fill('viewing-pass-2026!');
  await tid(p2, 'owner-code').fill('aaaaaaaaaaaa-wrong');
  await tid(p2, 'admin-mgmt-open').click();
  await expect(p2.getByRole('alert')).toContainText('맡은 항목이 없습니다');
  await tid(p2, 'owner-code').fill(code);
  await tid(p2, 'admin-mgmt-open').click();
  // 맡은 항목(SST)만 보이고, 추가·지우기·비밀번호 바꾸기·담당자 관리 없음
  await expect(p2.locator('[data-testid^="admin-mgmt-item-"]')).toHaveCount(1);
  await expect(tid(p2, 'admin-mgmt-item-sst')).toBeVisible();
  await expect(p2.getByText('김담당 (SST 개발팀) · 맡은 항목 1개')).toBeVisible();
  await expect(tid(p2, 'admin-mgmt-editors')).toHaveCount(0);
  await expect(tid(p2, 'admin-mgmt-add')).toHaveCount(0);
  await tid(p2, 'admin-mgmt-item-sst').click();
  await expect(tid(p2, 'admin-mgmt-summary')).toHaveValue('관리자가 쓴 개요');
  await tid(p2, 'admin-mgmt-summary').fill('담당자가 고친 개요');
  await p2.screenshot({ path: SHOT + 'owner-edit.png' });
  await tid(p2, 'admin-mgmt-publish').click();
  await expect(tid(p2, 'admin-publish-password')).toHaveValue(code); // 수정 코드가 미리 들어 있음
  await tid(p2, 'admin-publish-submit').click();
  await expect(tid(p2, 'admin-publish-done')).toBeVisible();
  const last = server.posts.at(-1) as { patch: { parts: Record<string, unknown>; editors?: unknown } };
  expect(Object.keys(last.patch.parts)).toEqual(['equipment:sst']);
  expect(last.patch.editors).toBeUndefined();

  // 관리자 화면을 다시 열면 담당자가 고친 내용 + 관리자 내용(VCB) 그대로
  await page.reload();
  await tid(page, 'admin-tab-mgmt').click();
  await tid(page, 'admin-mgmt-password').fill('viewing-pass-2026!');
  await tid(page, 'admin-mgmt-open').click();
  await tid(page, 'admin-mgmt-item-sst').click();
  await expect(tid(page, 'admin-mgmt-summary')).toHaveValue('담당자가 고친 개요');
  await tid(page, 'admin-mgmt-item-vcb').click();
  await expect(tid(page, 'admin-mgmt-summary')).toHaveValue('VCB 개요');
  await ctx2.close();
  await ctx.close();
});
