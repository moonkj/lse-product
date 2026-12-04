/**
 * 담당자별 보기 (2026-12-04 사용자: "담당자 입력하면 담당자에 해당하는 제품들을 한눈에 볼 수 있는 페이지")
 * 페르소나 3인(전력상품전략팀장·제품 담당자·UX/보안 설계자) 요구를 합쳐:
 *  - 이름 정규화: 괄호 속 팀·직급(M, 책임, 님 …)·공백 무시 → '홍길동', '홍길동 (SST팀)', '홍길동M' 은 같은 사람
 *  - 역할: 전략 담당 · 제품 담당 · 마일스톤 담당 · 리스크 담당 · 참여자 · 수정 권한
 *  - 지연·진행률은 다른 화면과 같은 계산(liveMilestones · shownStatus · progressOf) — 화면마다 숫자가 다르면 안 됨
 *  - 점수·등수 없음 (사실만: 건수·날짜)
 * 이름은 복호화한 데이터에서만 만든다 (공개 번들·번역 파일에 이름 없음).
 */
import { liveMilestones, progressOf, shownStatus, type CustomItem, type Milestone, type MgmtEntry, type MgmtFile, type Risk } from './model';

export type RoleKind = 'strategy' | 'product' | 'milestone' | 'risk' | 'member' | 'editor';
export const ROLE_LABEL: Record<RoleKind, string> = {
  strategy: '전략 담당',
  product: '제품 담당',
  milestone: '마일스톤 담당',
  risk: '리스크 담당',
  member: '참여자@@role',
  editor: '수정 권한',
};
/** 참여자·수정 권한만이면 '참여'로 접어 둠 */
export const PRIMARY: RoleKind[] = ['strategy', 'product', 'milestone', 'risk'];

export interface ItemRef {
  kind: 'equipment' | 'products' | 'custom';
  id: string;
}
export interface PersonRole {
  kind: RoleKind;
  /** 참여자 역할명, 마일스톤 이름, 리스크 내용 */
  detail?: string;
}
export interface PersonItem {
  ref: ItemRef;
  entry: MgmtEntry;
  roles: PersonRole[];
  primary: boolean;
  /** 이 사람이 담당인 마일스톤 (자동 진행률 반영본) */
  milestones: Milestone[];
  risks: Risk[];
}
export interface Person {
  key: string;
  /** 대표 표기 (가장 많이 쓰인 이름, 괄호 뺀 것) */
  name: string;
  teams: string[];
  items: PersonItem[];
  /** 수정 권한(제품 담당자 명단)에 있는지 */
  canEdit: boolean;
}

const TITLES = /(님|씨|매니저|책임|선임|수석|사원|대리|과장|차장|부장|팀장|파트장|프로|연구원|pm|pl|tl|m)$/i;
/** 비교용 이름: 괄호 뺌 · 공백 뺌 · 끝의 직급 뺌 · 소문자 */
export function normName(s: string): string {
  let n = s
    .replace(/[(（[].*?[)）\]]/g, '')
    .replace(/\s*[/·,].*$/, '') // '홍길동 / SST팀', '홍길동·설계' 의 덧붙임
    .replace(/\s+/g, '')
    .toLowerCase();
  // 한글 이름 뒤 직급만 뗌 (영문 이름 'Kim' 의 m 같은 오인 방지: 앞이 한글일 때만)
  for (let i = 0; i < 2; i++) {
    const m = n.match(TITLES);
    if (!m || m.index === undefined || m.index === 0 || !/[가-힣]$/.test(n.slice(0, m.index))) break;
    n = n.slice(0, m.index);
  }
  return n;
}
/** 표기용: 괄호 뺀 이름 */
const plainName = (s: string) => s.replace(/[(（[].*?[)）\]]/g, '').trim();
/** 괄호 속 팀 */
const teamIn = (s: string) => s.match(/[(（]([^)）]+)[)）]/)?.[1]?.trim();

const KINDS: ItemRef['kind'][] = ['equipment', 'products', 'custom'];

export function collectPeople(file: MgmtFile | null, now = new Date()): Person[] {
  if (!file) return [];
  const map = new Map<string, { names: Map<string, number>; teams: Set<string>; items: Map<string, PersonItem>; canEdit: boolean }>();
  const person = (raw: string | undefined) => {
    const key = raw ? normName(raw) : '';
    if (!key) return null;
    let p = map.get(key);
    if (!p) map.set(key, (p = { names: new Map(), teams: new Set(), items: new Map(), canEdit: false }));
    const pn = plainName(raw!);
    p.names.set(pn, (p.names.get(pn) ?? 0) + 1);
    return p;
  };
  const add = (raw: string | undefined, team: string | undefined, ref: ItemRef, entry: MgmtEntry, role: PersonRole, extra?: { m?: Milestone; r?: Risk }) => {
    const p = person(raw);
    if (!p) return;
    const t = team?.trim() || (raw ? teamIn(raw) : undefined);
    if (t) p.teams.add(t);
    const k = `${ref.kind}:${ref.id}`;
    let it = p.items.get(k);
    if (!it) p.items.set(k, (it = { ref, entry, roles: [], primary: false, milestones: [], risks: [] }));
    if (!it.roles.some((x) => x.kind === role.kind && x.detail === role.detail)) it.roles.push(role);
    if (PRIMARY.includes(role.kind)) it.primary = true;
    if (extra?.m && !it.milestones.includes(extra.m)) it.milestones.push(extra.m);
    if (extra?.r && !it.risks.includes(extra.r)) it.risks.push(extra.r);
  };

  const editorName = new Map(file.editors.map((e) => [e.id, e.name]));
  for (const e of file.editors) {
    const p = person(e.name);
    if (p) {
      p.canEdit = true;
      const t = teamIn(e.name);
      if (t) p.teams.add(t);
    }
  }
  for (const kind of KINDS) {
    for (const [id, entry] of Object.entries(file[kind] as Record<string, MgmtEntry | CustomItem>)) {
      const ref = { kind, id };
      add(entry.strategy?.name, entry.strategy?.team, ref, entry, { kind: 'strategy' });
      add(entry.productTeam?.owner?.name, entry.productTeam?.owner?.team ?? entry.productTeam?.team, ref, entry, { kind: 'product' });
      for (const m of entry.members) add(m.name, m.team, ref, entry, { kind: 'member', detail: m.role });
      for (const m of liveMilestones(entry.milestones, now)) if (m.owner) add(m.owner, undefined, ref, entry, { kind: 'milestone', detail: m.label }, { m });
      for (const r of entry.risks) if (r.owner) add(r.owner, undefined, ref, entry, { kind: 'risk', detail: r.text }, { r });
      for (const eid of entry.editorIds ?? []) {
        const n = editorName.get(eid);
        if (n) add(n, undefined, ref, entry, { kind: 'editor' });
      }
    }
  }
  return [...map.entries()]
    .map(([key, p]) => ({
      key,
      name: [...p.names.entries()].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0][0],
      teams: [...p.teams].sort((a, b) => a.localeCompare(b, 'ko')),
      items: [...p.items.values()],
      canEdit: p.canEdit,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'ko'));
}

// ── 요약 (사실만) ──
const DAY = 86_400_000;
const endOf = (d: string) =>
  (d.length > 7 ? new Date(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)) + 1) : new Date(Number(d.slice(0, 4)), Number(d.slice(5, 7)), 1)).getTime() - 1;
/** 목표 시기까지 남은 날 (지났으면 음수) */
export const daysLeft = (d: string, now = new Date()) => {
  // 날짜 차이 (그 달 말일 · 그 날 기준, 오늘 0) — D-11 처럼 달력 날 수
  const target = new Date(endOf(d));
  const a = Date.UTC(target.getFullYear(), target.getMonth(), target.getDate());
  const b = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((a - b) / DAY);
};

export interface PersonSummary {
  items: number;
  primary: number;
  memberOnly: number;
  /** 담당 항목 중 지연 마일스톤이 있는 항목 수 */
  delayedItems: number;
  /** 이 사람이 담당인 지연 마일스톤 ('완료'를 눌러야 함) — 제품 담당 항목의 담당 미지정 지연 마일스톤 포함 (unassigned) */
  myDelayed: { item: PersonItem; m: Milestone; unassigned?: boolean }[];
  /** 14일 안에 목표인 (끝나지 않은) 마일스톤 — 이 사람이 담당이거나, 담당 항목의 다음 단계 */
  dueSoon: { item: PersonItem; m: Milestone; days: number }[];
  openRisks: { item: PersonItem; r: Risk }[];
  highRisks: number;
  atRisk: number;
}
/** 다음 할 단계: 끝나지 않았고, 보류·지연이 아닌 첫 단계 (지연 단계는 따로 '지연'으로 보임) */
export const nextStep = (e: MgmtEntry, now = new Date()): Milestone | undefined =>
  liveMilestones(e.milestones, now).find((m) => m.status !== 'done' && m.status !== 'hold' && shownStatus(m, now) !== 'delayed');
/** 항목에 지연 마일스톤이 있는지 (관리자 화면·개발 일정과 같은 기준) */
export const hasDelay = (e: MgmtEntry, now = new Date()) => e.milestones.some((m) => shownStatus(m, now) === 'delayed');

export function summarize(p: Person, now = new Date()): PersonSummary {
  const primary = p.items.filter((i) => i.primary);
  const myDelayed: PersonSummary['myDelayed'] = [];
  const dueSoon: PersonSummary['dueSoon'] = [];
  for (const item of p.items) {
    const live = liveMilestones(item.entry.milestones, now);
    for (const m of item.milestones) if (shownStatus(m, now) === 'delayed') myDelayed.push({ item, m });
    // 제품 담당: 담당이 비어 있는 지연 마일스톤도 이 사람 할 일로
    if (item.roles.some((r) => r.kind === 'product')) for (const m of live) if (!m.owner && shownStatus(m, now) === 'delayed') myDelayed.push({ item, m, unassigned: true });
    // 2주 안: 내가 담당인 단계 + 담당 항목의 (지연·보류 아닌) 단계 모두
    const pool = item.primary ? [...item.milestones, ...live.filter((m) => !m.owner || item.milestones.some((x) => x.id === m.id))] : item.milestones;
    for (const m of pool) {
      if (m.status === 'done' || m.status === 'hold' || !m.date || shownStatus(m, now) === 'delayed') continue;
      const days = daysLeft(m.date, now);
      if (days >= 0 && days <= 14 && !dueSoon.some((x) => x.item === item && x.m.id === m.id)) dueSoon.push({ item, m, days });
    }
  }
  const openRisks = p.items.flatMap((item) => item.risks.filter((r) => r.status === 'open').map((r) => ({ item, r })));
  const lv = { high: 0, mid: 1, low: 2 } as const;
  openRisks.sort((a, b) => lv[a.r.level] - lv[b.r.level] || (a.r.due ?? '9').localeCompare(b.r.due ?? '9'));
  dueSoon.sort((a, b) => a.days - b.days);
  return {
    items: p.items.length,
    primary: primary.length,
    memberOnly: p.items.length - primary.length,
    delayedItems: primary.filter((i) => hasDelay(i.entry, now)).length,
    myDelayed,
    dueSoon,
    openRisks,
    highRisks: openRisks.filter((x) => x.r.level === 'high').length,
    atRisk: primary.filter((i) => i.entry.health === 'off-track' || i.entry.health === 'at-risk').length,
  };
}

/** 여러 사람에 걸친 지연 항목 수 (중복 없이) */
export function delayedTotal(people: Person[], now = new Date()): number {
  const keys = new Set<string>();
  for (const p of people) for (const i of p.items) if (i.primary && hasDelay(i.entry, now)) keys.add(`${i.ref.kind}:${i.ref.id}`);
  return keys.size;
}

/** 항목 정렬: 지연 → 위험 → 다음 마일스톤 날짜 */
export function sortItems(items: PersonItem[], now = new Date()): PersonItem[] {
  const delayed = (i: PersonItem) => (hasDelay(i.entry, now) ? 0 : 1);
  const health = (i: PersonItem) => (i.entry.health === 'off-track' ? 0 : i.entry.health === 'at-risk' ? 1 : 2);
  const next = (i: PersonItem) => nextStep(i.entry, now)?.date ?? '9999';
  return [...items].sort((a, b) => delayed(a) - delayed(b) || health(a) - health(b) || next(a).localeCompare(next(b)));
}

export const pctOf = (e: MgmtEntry, now = new Date()) => {
  const p = progressOf(e, now);
  return p === undefined ? undefined : Math.round(p * 100);
};

/** 자동완성: 부분 일치 (정규화 비교) */
export const matchPeople = (people: Person[], q: string) => {
  const n = normName(q);
  if (!n) return people;
  return people.filter((p) => p.key.includes(n) || p.teams.some((t) => t.toLowerCase().replace(/\s+/g, '').includes(n)));
};
