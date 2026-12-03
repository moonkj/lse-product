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
import { decryptJson, type EncFile } from './crypto';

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
  date: z.string().regex(/^\d{4}-\d{2}(-\d{2})?$/).optional(),
  status: z.enum(MILESTONE_STATUS),
  /** 실제 완료일 */
  doneAt: z.string().regex(/^\d{4}-\d{2}(-\d{2})?$/).optional(),
  note: z.string().optional(),
});
export type Milestone = z.infer<typeof MilestoneSchema>;

/** 제품 단계 */
export const STAGES = ['concept', 'development', 'pilot', 'launched', 'mature', 'eol'] as const;
export type Stage = (typeof STAGES)[number];
export const STAGE_LABEL: Record<Stage, string> = {
  concept: '기획',
  development: '개발 중',
  pilot: '시범 적용',
  launched: '출시',
  mature: '판매 중',
  eol: '단종 예정',
};

export const MgmtEntrySchema = z.object({
  /** 전력상품전략팀 담당자 */
  strategy: PersonSchema.optional(),
  /** 제품 담당 팀과 담당자 */
  productTeam: z.object({ team: z.string().min(1), owner: PersonSchema.optional() }).optional(),
  stage: z.enum(STAGES).optional(),
  /** 출시·목표 시기 (YYYY-MM) */
  target: z.string().optional(),
  milestones: z.array(MilestoneSchema).default([]),
  note: z.string().optional(),
  updatedAt: z.string().optional(),
  updatedBy: z.string().optional(),
});
export type MgmtEntry = z.infer<typeof MgmtEntrySchema>;

export const MgmtFileSchema = z.object({
  v: z.literal(1),
  equipment: z.record(z.string(), MgmtEntrySchema).default({}),
  products: z.record(z.string(), MgmtEntrySchema).default({}),
});
export type MgmtFile = z.infer<typeof MgmtFileSchema>;

export const emptyMgmt = (): MgmtFile => ({ v: 1, equipment: {}, products: {} });

/** 개발 중 기기의 기본 마일스톤 틀 (날짜 없이 '예정') */
export const MILESTONE_TEMPLATE = ['개발 착수', '시제품', '인증·시험', '양산·출시'];

// ── 계산 ──
const ym = (d: string) => d.slice(0, 7);
const todayYm = (now: Date) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

/** 화면 표시 상태: 날짜가 지났는데 끝나지 않았으면 '지연' */
export type ShownStatus = MilestoneStatus | 'delayed';
export function shownStatus(m: Milestone, now = new Date()): ShownStatus {
  if (m.status === 'done' || m.status === 'hold') return m.status;
  if (m.date && ym(m.date) < todayYm(now)) return 'delayed';
  return m.status;
}

/** 다음 마일스톤 = 끝나지 않은 것 중 첫 번째 */
export const nextMilestone = (e: MgmtEntry | undefined): Milestone | undefined => e?.milestones.find((m) => m.status !== 'done');

/** 진행률 = 끝난 마일스톤 / 전체 */
export const progressOf = (e: MgmtEntry | undefined): number | undefined => (e && e.milestones.length ? e.milestones.filter((m) => m.status === 'done').length / e.milestones.length : undefined);

// ── 불러오기·열기 ──
// 암호화 파일은 있을 때만 (없으면 아직 등록된 정보 없음) — 필요할 때만 받음
const encMods = import.meta.glob<EncFile>('../../data/product-mgmt.enc.json', { import: 'default' });
export async function loadEncFile(): Promise<EncFile | null> {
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
  },
  unlock: async (password) => {
    const f = await loadEncFile().catch(() => null);
    if (!f) {
      set({ status: 'none' });
      return false;
    }
    try {
      const data = MgmtFileSchema.parse(await decryptJson(f, password));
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
