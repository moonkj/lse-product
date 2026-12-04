/** 담당자별 보기 — 이름 정규화 · 역할 모으기 · 요약(다른 화면과 같은 지연 계산) (2026-12-04) */
import { describe, expect, it } from 'vitest';
import { MgmtFileSchema } from '../../../src/lib/mgmt/model';
import { collectPeople, matchPeople, normName, sortItems, summarize } from '../../../src/lib/mgmt/people';

const now = new Date(2026, 11, 4);
const file = MgmtFileSchema.parse({
  v: 1,
  editors: [{ id: 'kim000000001', name: '김담당 (SST팀)' }],
  equipment: {
    sst: {
      strategy: { name: '홍길동', team: '전력상품전략팀' },
      productTeam: { team: 'SST 개발팀', owner: { name: '김담당M' } },
      health: 'at-risk',
      editorIds: ['kim000000001'],
      milestones: [
        { id: 'a', label: 'G1 완료', start: '2026-09', date: '2026-11', status: 'doing', owner: '김담당' },
        { id: 'b', label: 'G2 착수', date: '2026-12-15', status: 'planned', owner: '김 담당 책임' },
      ],
      members: [{ name: '이참여', role: '설계' }],
      risks: [
        { id: 'r1', text: '인증 지연', level: 'high', owner: '김담당' },
        { id: 'r2', text: '닫힌 것', level: 'high', status: 'closed', owner: '김담당' },
      ],
    },
    vcb: { strategy: { name: '홍길동 (전략팀)' }, milestones: [], members: [{ name: '김담당', role: '검토' }] },
  },
  products: {},
  custom: { 'c-r': { name: 'AIDC 정류기', equipmentId: 'dc-devices', kind: 'project', milestones: [], members: [{ name: '이참여' }] } },
});

describe('담당자별 보기', () => {
  it('이름 정규화: 괄호 속 팀·직급·공백 무시', () => {
    expect(normName('홍길동 (SST팀)')).toBe('홍길동');
    expect(normName('김담당M')).toBe('김담당');
    expect(normName('김 담당 책임')).toBe('김담당');
    expect(normName('Kim')).toBe('kim'); // 영문 이름 끝 m 은 그대로
    expect(normName('홍길동PM')).toBe('홍길동');
    expect(normName('홍길동 PL')).toBe('홍길동');
    expect(normName('홍길동 / SST팀')).toBe('홍길동');
  });

  it('같은 사람으로 묶고 항목마다 역할을 모음, 수정 권한 표시', () => {
    const people = collectPeople(file, now);
    expect(people.map((p) => p.name)).toEqual(['김담당', '이참여', '홍길동']);
    const kim = people[0];
    expect(kim.canEdit).toBe(true);
    expect(kim.teams).toContain('SST팀');
    const sst = kim.items.find((i) => i.ref.id === 'sst')!;
    expect(new Set(sst.roles.map((r) => r.kind))).toEqual(new Set(['product', 'milestone', 'risk', 'editor']));
    expect(sst.primary).toBe(true);
    expect(kim.items.find((i) => i.ref.id === 'vcb')!.primary).toBe(false); // 참여만
    expect(people[2].items.map((i) => i.ref.id).sort()).toEqual(['sst', 'vcb']);
  });

  it('요약: 완료 대기 지연 · 2주 안 마감 · 열린 리스크 (지연은 shownStatus 와 같음)', () => {
    const kim = collectPeople(file, now)[0];
    const s = summarize(kim, now);
    expect(s.primary).toBe(1);
    expect(s.memberOnly).toBe(1);
    expect(s.myDelayed.map((x) => x.m.label)).toEqual(['G1 완료']); // 11월 목표 지났는데 완료 안 누름
    expect(s.dueSoon.map((x) => [x.m.label, x.days])).toEqual([['G2 착수', 11]]);
    expect(s.openRisks.map((x) => x.r.text)).toEqual(['인증 지연']);
    expect(s.highRisks).toBe(1);
    expect(s.delayedItems).toBe(1);
    expect(s.atRisk).toBe(1);
  });

  it('찾기: 일부만 · 팀으로도, 정렬: 지연 먼저', () => {
    const people = collectPeople(file, now);
    expect(matchPeople(people, '담당').map((p) => p.name)).toEqual(['김담당']);
    expect(matchPeople(people, 'sst').map((p) => p.name)).toEqual(['김담당']);
    expect(matchPeople(people, '').length).toBe(3);
    const hong = people[2];
    expect(sortItems(hong.items, now)[0].ref.id).toBe('sst');
  });
});

describe('리뷰 반영 (2026-12-04)', () => {
  const f2 = MgmtFileSchema.parse({
    v: 1,
    equipment: {
      x: {
        productTeam: { team: 'T', owner: { name: '박담당' } },
        milestones: [
          { id: 'a', label: '지난 단계', date: '2026-10', status: 'doing' }, // 담당 미지정 · 지연
          { id: 'h', label: '보류 단계', date: '2026-12-10', status: 'hold' },
          { id: 'b', label: '다음 단계', date: '2026-12-12', status: 'planned' },
        ],
      },
    },
  });
  it('담당 미지정 지연은 제품 담당의 할 일로, 지연 뒤 단계도 2주 안 마감에, 보류는 빼고', () => {
    const p = collectPeople(f2, now)[0];
    const s = summarize(p, now);
    expect(s.myDelayed.map((x) => [x.m.label, x.unassigned])).toEqual([['지난 단계', true]]);
    expect(s.dueSoon.map((x) => x.m.label)).toEqual(['다음 단계']);
  });
});
