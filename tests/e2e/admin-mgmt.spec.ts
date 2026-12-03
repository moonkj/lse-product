/**
 * 관리자 '담당·일정' (2026-12-04 개편) — 새로 만들기 → 항목 상세 입력(단계별 카드) → 신규 기기 추가 → 미리 보기 → 반영 대화상자
 * (실제 반영은 서버 비밀번호가 필요해 하지 않음)
 */
import { test, expect } from '@playwright/test';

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
