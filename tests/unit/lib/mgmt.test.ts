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

// 2026-12-04: 직접 추가한 기기·과제, 상세 항목, 마일스톤 진행률
import { customUnder, weightedProgress } from '../../../src/lib/mgmt/model';
describe('확장 구조', () => {
  it('예전 형식 파일(custom·참여자 없음)도 그대로 열림', () => {
    const old = { v: 1, equipment: { sst: { milestones: [{ id: 'a', label: '착수', status: 'done' }] } }, products: {} };
    const f = MgmtFileSchema.parse(old);
    expect(f.custom).toEqual({});
    expect(f.equipment.sst.members).toEqual([]);
  });
  it('기기 종류 아래 직접 추가한 기기·과제', () => {
    const f = MgmtFileSchema.parse({
      v: 1,
      equipment: {},
      products: {},
      custom: {
        c1: { name: '2세대 SSCB', equipmentId: 'sscb', kind: 'device', milestones: [], health: 'at-risk', risks: [{ id: 'r', text: '인증 지연', level: 'high' }] },
        c2: { name: 'DC 배전 실증', equipmentId: 'dc-devices', kind: 'project', milestones: [] },
      },
    });
    expect(customUnder(f, 'sscb').map(([id]) => id)).toEqual(['c1']);
    expect(f.custom.c1.risks[0].status).toBe('open');
  });
  it('마일스톤 진행률(%)이 있으면 그 평균으로', () => {
    const e = MgmtFileSchema.parse({ v: 1, equipment: { x: { milestones: [
      { id: 'a', label: 'A', status: 'done' },
      { id: 'b', label: 'B', status: 'doing', progress: 50 },
      { id: 'c', label: 'C', status: 'planned' },
    ] } }, products: {} }).equipment.x;
    expect(weightedProgress(e)).toBeCloseTo(0.5);
  });
});

describe('제품 단계·개발 진행도 (2026-12-04)', () => {
  it('예전 단계 값(시범 적용·출시)은 출시 목표·판매 중으로 읽힘', () => {
    const f = MgmtFileSchema.parse({ v: 1, equipment: { a: { stage: 'pilot' }, b: { stage: 'launched' }, c: { stage: 'discontinued' } } });
    expect(f.equipment.a.stage).toBe('launch-target');
    expect(f.equipment.b.stage).toBe('mature');
    expect(f.equipment.c.stage).toBe('discontinued');
  });
  it('직접 넣은 개발 진행도가 마일스톤 계산보다 우선', () => {
    const f = MgmtFileSchema.parse({ v: 1, equipment: { a: { progress: 35, milestones: [{ id: '1', label: 'x', status: 'done' }, { id: '2', label: 'y', status: 'planned' }] } } });
    expect(progressOf(f.equipment.a)).toBeCloseTo(0.35);
    expect(progressOf({ ...f.equipment.a, progress: undefined })).toBeCloseTo(0.5);
  });
});
