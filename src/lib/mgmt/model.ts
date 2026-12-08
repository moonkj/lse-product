/**
 * 제품 관리 정보 — 담당자·제품 팀·개발 일정(마일스톤) (2026-12-03 사용자: "개발 중인 제품은 마일스톤을 넣을 수 있는 시스템",
 * "기존 제품도 전력상품전략팀 담당자, 제품 담당자(팀), 개발 일정 등을 넣을 수 있는 시스템")
 *
 *  - 기기 종류(equipment id) 단위와 제품(product id) 단위 둘 다 — 제품 정보가 있으면 제품 화면에서 그것을, 없으면 기기 정보를 보여 줌
 *  - 저장: src/data/product-mgmt.enc.json (암호화, crypto.ts). 사이트에서는 '사내 정보 열기'(열람 비밀번호) 뒤에만 보임, 고객 보기에선 숨김
 *  - 편집: 관리자 '담당·일정' 탭 → 암호화 → '사이트에 반영'
 */
import { z } from 'zod';
import { create } from 'zustand';
import type { AnyEncFile } from './crypto';
import { decryptAny } from './parts';
import { authLevel, authReady, authView } from '../auth';

export const PersonSchema = z.object({
  name: z.string().min(1),
  /** 소속 팀 (예: 전력상품전략팀) */
  team: z.string().optional(),
  /** 사내 메신저 이름·이메일 등 연락 방법 (선택) */
  contact: z.string().optional(),
});
export type Person = z.infer<typeof PersonSchema>;

export const MILESTONE_STATUS = ['done', 'doing', 'planned', 'hold'] as const;
export type MilestoneStatus = (typeof MILESTONE_STATUS)[number];

export const MilestoneSchema = z.object({
  id: z.string().min(1),
  /** 예: 개발 착수, 시제품, 인증·시험, 양산·출시 */
  label: z.string().min(1),
  /** 목표 시기 YYYY-MM 또는 YYYY-MM-DD */
  date: z
    .string()
    .regex(/^\d{4}-\d{2}(-\d{2})?$/)
    .optional(),
  status: z.enum(MILESTONE_STATUS),
  /** 실제 완료일 */
  doneAt: z
    .string()
    .regex(/^\d{4}-\d{2}(-\d{2})?$/)
    .optional(),
  note: z.string().optional(),
  /** 시작 시기 (2026-12-04 상세 입력) */
  start: z
    .string()
    .regex(/^\d{4}-\d{2}(-\d{2})?$/)
    .optional(),
  /** 이 단계 담당자 */
  owner: z.string().optional(),
  /** 진행률 0~100 — progressManual 일 때만 그대로 쓰고, 아니면 날짜로 자동 계산 (liveMilestones) */
  progress: z.number().min(0).max(100).optional(),
  /** 진행률을 직접 입력 (2026-12-04 — 기본은 날짜로 자동) */
  progressManual: z.boolean().optional(),
  /** 산출물 (예: 시제품 3대, 인증서) */
  deliverable: z.string().optional(),
});
export type Milestone = z.infer<typeof MilestoneSchema>;

/** 제품 단계 (2026-12-04 사용자: 기획 / 개발 중 / 출시 목표 / 판매 중 / 단종 예정 / 단종) */
export const STAGES = ['concept', 'development', 'launch-target', 'mature', 'eol', 'discontinued'] as const;
export type Stage = (typeof STAGES)[number];
export const STAGE_LABEL: Record<Stage, string> = {
  concept: '기획',
  development: '개발 중',
  'launch-target': '출시 목표',
  mature: '판매 중',
  eol: '단종 예정',
  discontinued: '단종',
};
/** 예전에 저장한 단계 값 → 지금 단계 (시범 적용 → 출시 목표, 출시 → 판매 중) */
const OLD_STAGE: Record<string, Stage> = { pilot: 'launch-target', launched: 'mature' };
const StageSchema = z.preprocess((v) => (typeof v === 'string' && v in OLD_STAGE ? OLD_STAGE[v] : v), z.enum(STAGES));

/** 진행 상태 (신호등) */
export const HEALTH = ['on-track', 'at-risk', 'off-track'] as const;
export type Health = (typeof HEALTH)[number];
export const HEALTH_LABEL: Record<Health, string> = { 'on-track': '정상', 'at-risk': '주의', 'off-track': '위험' };
export const PRIORITY = ['high', 'mid', 'low'] as const;
export type Priority = (typeof PRIORITY)[number];
export const PRIORITY_LABEL: Record<Priority, string> = { high: '높음', mid: '보통', low: '낮음' };

/** 참여자 (개발 PM·설계·품질·영업 등 역할별) */
export const MemberSchema = z.object({ name: z.string().min(1), role: z.string().optional(), team: z.string().optional(), contact: z.string().optional() });
export type Member = z.infer<typeof MemberSchema>;
/** 이슈·위험 */
export const RiskSchema = z.object({
  id: z.string().min(1),
  text: z.string().min(1),
  level: z.enum(PRIORITY).default('mid'),
  status: z.enum(['open', 'closed']).default('open'),
  owner: z.string().optional(),
  due: z.string().optional(),
});
export type Risk = z.infer<typeof RiskSchema>;
/** 관련 자료 링크 (사내 문서 위치 등) */
export const LinkSchema = z.object({ label: z.string().min(1), url: z.string().min(1) });

export const MgmtEntrySchema = z.object({
  /** 전력상품전략팀 담당자 */
  strategy: PersonSchema.optional(),
  /** 제품 담당 팀과 담당자 */
  productTeam: z.object({ team: z.string().min(1), owner: PersonSchema.optional() }).optional(),
  stage: StageSchema.optional(),
  /** 개발 진행도 (0–100%, 직접 입력 — 없으면 마일스톤으로 계산) */
  progress: z.number().min(0).max(100).optional(),
  /** 출시·목표 시기 (YYYY-MM) */
  target: z.string().optional(),
  milestones: z.array(MilestoneSchema).default([]),
  note: z.string().optional(),
  // ── 상세 (2026-12-04 사용자: 좀 더 상세히 입력) ──
  /** 진행 상태 신호등 */
  health: z.enum(HEALTH).optional(),
  priority: z.enum(PRIORITY).optional(),
  /** 개요 (무엇을 왜) */
  summary: z.string().optional(),
  /** 개발 목표·목표 사양 */
  goals: z.string().optional(),
  /** 대상 고객·적용 프로젝트 */
  customers: z.string().optional(),
  /** 경쟁 제품·비교 대상 */
  competitors: z.string().optional(),
  /** 참여자 */
  members: z.array(MemberSchema).default([]),
  /** 이슈·위험 */
  risks: z.array(RiskSchema).default([]),
  /** 관련 자료 */
  links: z.array(LinkSchema).default([]),
  updatedAt: z.string().optional(),
  updatedBy: z.string().optional(),
  /** 이 항목을 고칠 수 있는 제품 담당자 id (파일의 평문 editors 표가 원본 — 열 때 채움) */
  editorIds: z.array(z.string()).optional(),
});
export type MgmtEntry = z.infer<typeof MgmtEntrySchema>;

/**
 * 직접 추가한 기기·개발 과제 (2026-12-04 사용자: 기기 종류에 기기도 추가) — 데이터에 아직 없는 신규 기기·차세대 모델·개발 과제를
 * 기존 기기 종류 아래에 붙여 담당·일정을 관리. 화면에는 그 기기 종류의 '담당·일정'과 개발 일정 한눈에에 나옴.
 */
export const CUSTOM_KIND = ['device', 'project'] as const;
export const CUSTOM_KIND_LABEL: Record<(typeof CUSTOM_KIND)[number], string> = { device: '신규 기기', project: '개발 과제' };
export const CustomItemSchema = MgmtEntrySchema.extend({
  name: z.string().min(1),
  abbr: z.string().optional(),
  /** 붙일 기기 종류 id */
  equipmentId: z.string().min(1),
  kind: z.enum(CUSTOM_KIND).default('device'),
});
export type CustomItem = z.infer<typeof CustomItemSchema>;

/** 제품 담당자 (2026-12-04 사용자: 관리자도 되고 제품 담당자도 수정) — 관리자가 만들고 '수정 코드'를 전달. 이름은 암호화된 부분에만 */
export const EditorSchema = z.object({ id: z.string().regex(/^[a-z0-9]{6,32}$/), name: z.string().min(1) });
export type Editor = z.infer<typeof EditorSchema>;

export const MgmtFileSchema = z.object({
  v: z.literal(1),
  editors: z.array(EditorSchema).default([]),
  equipment: z.record(z.string(), MgmtEntrySchema).default({}),
  products: z.record(z.string(), MgmtEntrySchema).default({}),
  custom: z.record(z.string(), CustomItemSchema).default({}),
});
export type MgmtFile = z.infer<typeof MgmtFileSchema>;

export const emptyMgmt = (): MgmtFile => ({ v: 1, editors: [], equipment: {}, products: {}, custom: {} });

/** 그 기기 종류 아래에 직접 추가한 기기·과제 */
export const customUnder = (data: MgmtFile | null, equipmentId: string): [string, CustomItem][] =>
  Object.entries(data?.custom ?? {}).filter(([, c]) => c.equipmentId === equipmentId);

/** 진행률: 마일스톤 진행률(날짜로 자동 계산한 값 포함) 평균, 날짜·진행률이 하나도 없으면 완료 수 / 전체 */
export function weightedProgress(e: MgmtEntry | undefined, now = new Date()): number | undefined {
  if (!e || !e.milestones.length) return undefined;
  const live = liveMilestones(e.milestones, now);
  if (live.some((m) => m.progress !== undefined)) return live.reduce((s, m) => s + (m.status === 'done' ? 100 : (m.progress ?? 0)), 0) / (live.length * 100);
  return live.filter((m) => m.status === 'done').length / live.length;
}

/** 개발 중 기기의 기본 마일스톤 틀 (날짜 없이 '예정') */
export const MILESTONE_TEMPLATE = ['개발 착수', '시제품', '인증·시험', '양산·출시'];

// ── 계산 ──
/** 기간의 시작·끝 시각 (YYYY-MM 은 그 달 1일 0시 ~ 말일 끝, YYYY-MM-DD 는 그 날) */
const periodStart = (d: string) => new Date(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, d.length > 7 ? Number(d.slice(8, 10)) : 1).getTime();
const periodEnd = (d: string) =>
  (d.length > 7 ? new Date(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)) + 1) : new Date(Number(d.slice(0, 4)), Number(d.slice(5, 7)), 1)).getTime() - 1;

/**
 * 진행률 자동 (2026-12-04 사용자: "자동으로 변경하고 다만 완료버튼 추가해서 100%됐을때 … 완료버튼을 누르지 않으면 지연")
 *  - 시작(없으면 앞 단계 목표) ~ 목표 사이에서 오늘 위치로 진행률을 계산. 목표가 지나면 100%.
 *  - 100%가 돼도 '완료'는 사람이 누름 — 안 누르면 shownStatus 가 '지연'.
 *  - 완료·보류·직접 입력(progressManual) 단계는 그대로.
 */
export function liveMilestones(ms: Milestone[], now = new Date()): Milestone[] {
  const t = now.getTime();
  return ms.map((m, i) => {
    if (m.status === 'done') return { ...m, progress: 100 };
    if (m.status === 'hold' || m.progressManual || !m.date) return m;
    const end = periodEnd(m.date);
    if (t > end) return { ...m, status: 'doing', progress: 100 };
    const prev = ms[i - 1]?.date;
    const start = m.start ? periodStart(m.start) : prev ? periodEnd(prev) + 1 : undefined;
    if (start === undefined || start >= end) return { ...m, progress: undefined };
    if (t < start) return { ...m, status: 'planned', progress: 0 };
    return { ...m, status: 'doing', progress: Math.min(99, Math.max(1, Math.round(((t - start) / (end - start)) * 100))) };
  });
}

/** 화면 표시 상태: 목표 시기가 지났는데 '완료'를 누르지 않았으면 '지연' */
export type ShownStatus = MilestoneStatus | 'delayed';
export function shownStatus(m: Milestone, now = new Date()): ShownStatus {
  if (m.status === 'done' || m.status === 'hold') return m.status;
  if (m.date && now.getTime() > periodEnd(m.date)) return 'delayed';
  return m.status;
}

/** 다음 마일스톤 = 끝나지 않은 것 중 첫 번째 */
export const nextMilestone = (e: MgmtEntry | undefined): Milestone | undefined => e?.milestones.find((m) => m.status !== 'done');

/** 진행률 (0–1): 직접 넣은 개발 진행도가 있으면 그것, 없으면 마일스톤으로 계산 */
export const progressOf = (e: MgmtEntry | undefined, now = new Date()): number | undefined => (e?.progress !== undefined ? e.progress / 100 : weightedProgress(e, now));

// ── 불러오기·열기 ──
// 암호화 파일은 있을 때만 (없으면 아직 등록된 정보 없음) — 필요할 때만 받음
const encMods = import.meta.glob<AnyEncFile>('../../data/product-mgmt.enc.json', { import: 'default' });
export async function loadEncFile(): Promise<AnyEncFile | null> {
  const load = Object.values(encMods)[0];
  return load ? load() : null;
}

type Status = 'unknown' | 'none' | 'locked' | 'open';
interface MgmtState {
  status: Status;
  data: MgmtFile | null;
  error?: string;
  /** 파일이 있는지 확인 (없으면 none) */
  check: () => Promise<void>;
  unlock: (password: string) => Promise<boolean>;
  lock: () => void;
}

const SESSION_KEY = 'lse-mgmt-open';

export const useMgmt = create<MgmtState>((set, get) => ({
  status: 'unknown',
  data: null,
  check: async () => {
    if (get().status !== 'unknown') return;
    // 로그인 켜짐 + 1레벨이면 열지 않음 (열람 비밀번호도 서버가 주지 않음)
    await authReady();
    const lv = authLevel();
    if (lv !== null && lv < 2) {
      set({ status: 'none' });
      return;
    }
    // 이 탭에서 이미 열었으면 그대로 (탭을 닫으면 사라짐)
    try {
      const cached = sessionStorage.getItem(SESSION_KEY);
      if (cached) {
        set({ status: 'open', data: MgmtFileSchema.parse(JSON.parse(cached)) });
        return;
      }
    } catch {
      /* 무시 */
    }
    const f = await loadEncFile().catch(() => null);
    set({ status: f ? 'locked' : 'none' });
    // 이 PC에 열람 비밀번호를 기억해 두었으면 묻지 않고 열기 (관리자 화면 '이 PC에서 기억', 2026-12-04)
    if (f) {
      let pw: string | null = null;
      try {
        pw = localStorage.getItem('lse-mgmt-pw');
        // 관리자 입장한 탭이면 서버가 준 열람 비밀번호로 (2026-12-04 — src/lib/admin/session.ts 와 같은 저장 키)
        const s = JSON.parse(sessionStorage.getItem('lse-admin-session') ?? 'null') as { exp?: number; view?: string | null } | null;
        if (s?.view && (s.exp ?? 0) > Date.now()) pw = s.view;
        // 2레벨 이상으로 로그인했으면 서버가 준 열람 비밀번호로 (2026-12-08)
        pw = authView() ?? pw;
      } catch {
        /* 무시 */
      }
      if (pw && !(await get().unlock(pw))) set({ error: undefined });
    }
  },
  unlock: async (password) => {
    const f = await loadEncFile().catch(() => null);
    if (!f) {
      set({ status: 'none' });
      return false;
    }
    try {
      const data = await decryptAny(f, password);
      try {
        sessionStorage.setItem(SESSION_KEY, JSON.stringify(data));
      } catch {
        /* 무시 */
      }
      set({ status: 'open', data, error: undefined });
      return true;
    } catch (e) {
      set({ error: e instanceof Error ? e.message : String(e) });
      return false;
    }
  },
  lock: () => {
    try {
      sessionStorage.removeItem(SESSION_KEY);
    } catch {
      /* 무시 */
    }
    set({ status: 'locked', data: null });
  },
}));

/** 제품 정보 우선, 없으면 그 제품의 기기 정보 */
export function entryFor(data: MgmtFile | null, ref: { equipmentId?: string; productId?: string }): { entry?: MgmtEntry; from?: 'product' | 'equipment' } {
  if (!data) return {};
  if (ref.productId && data.products[ref.productId]) return { entry: data.products[ref.productId], from: 'product' };
  if (ref.equipmentId && data.equipment[ref.equipmentId]) return { entry: data.equipment[ref.equipmentId], from: 'equipment' };
  return {};
}
