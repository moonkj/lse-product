/** 담당·일정(사내 정보) — 암호화 왕복, 비밀번호 오류, 마일스톤 상태·다음 단계·진행률 (2026-12-03) */
import { describe, expect, it } from 'vitest';
import { decryptJson, encryptJson, MIN_PASSWORD_LEN } from '../../../src/lib/mgmt/crypto';
import { MgmtFileSchema, emptyMgmt, entryFor, nextMilestone, progressOf, shownStatus, type MgmtFile } from '../../../src/lib/mgmt/model';

const sample: MgmtFile = {
  v: 1,
  equipment: {
    sst: {
      strategy: { name: '홍길동', team: '전력상품전략팀' },
      productTeam: { team: 'SST 개발팀' },
      stage: 'development',
      milestones: [
        { id: 'a', label: '개발 착수', status: 'done', doneAt: '2026-03' },
        { id: 'b', label: '시제품', date: '2026-10', status: 'doing' },
        { id: 'c', label: '인증·시험', date: '2027-06', status: 'planned' },
      ],
    },
  },
  products: {},
};

describe('암호화', () => {
  it('같은 비밀번호로 풀면 원본, 다른 비밀번호는 오류, 파일엔 평문 없음', async () => {
    const pw = 'correct-horse-battery';
    const enc = await encryptJson(sample, pw);
    expect(JSON.stringify(enc)).not.toContain('홍길동');
    expect(MgmtFileSchema.parse(await decryptJson(enc, pw))).toEqual(MgmtFileSchema.parse(sample));
    await expect(decryptJson(enc, 'wrong-password-123')).rejects.toThrow('비밀번호가 맞지 않습니다');
  });
  it(`열람 비밀번호는 ${MIN_PASSWORD_LEN}자 이상`, async () => {
    await expect(encryptJson(emptyMgmt(), 'short')).rejects.toThrow();
  });
});

describe('마일스톤', () => {
  const now = new Date('2026-12-03');
  const e = sample.equipment.sst;
  it('날짜가 지났는데 끝나지 않으면 지연, 완료·보류는 그대로', () => {
    expect(shownStatus(e.milestones[1], now)).toBe('delayed');
    expect(shownStatus(e.milestones[2], now)).toBe('planned');
    expect(shownStatus(e.milestones[0], now)).toBe('done');
  });
  it('다음 단계·진행률', () => {
    expect(nextMilestone(e)?.label).toBe('시제품');
    expect(progressOf(e)).toBeCloseTo(1 / 3);
  });
  it('제품 정보 없으면 기기 정보로', () => {
    expect(entryFor(sample, { productId: 'P1', equipmentId: 'sst' }).from).toBe('equipment');
    expect(entryFor(sample, { equipmentId: 'acb' }).entry).toBeUndefined();
  });
});
