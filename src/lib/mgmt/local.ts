/**
 * 담당·일정 — 이 PC에 기억 (2026-12-04 사용자: "한 번 설정하면 끝이고 비번을 바꿀 수 있는 기능만 넣으면 되는 거 아니야?")
 *  - 열람 비밀번호: '이 PC에서 기억'을 고르면 이 브라우저(localStorage)에 남겨 관리자 화면·사이트에서 다시 묻지 않음. '잊기'로 지움.
 *  - 작성 중인 내용: 사이트에 반영하기 전에도 이 브라우저에 **암호화한 채로** 저장 → 다시 들어와도 이어서 편집.
 * 저장소·사이트에는 아무것도 올라가지 않음 (공개 저장소에 들어가는 건 '사이트에 반영'한 암호문뿐).
 */
import { decryptJson, encryptJson, type AnyEncFile, type EncFile } from './crypto';
import { MgmtFileSchema, type MgmtFile } from './model';
import { decryptAny } from './parts';

const PW_KEY = 'lse-mgmt-pw';
/** 관리자용·제품 담당자용 작성 중 내용은 따로 (같은 PC에서 둘 다 써도 섞이지 않게) */
export type DraftSlot = 'admin' | 'owner';
const DRAFT_KEY: Record<DraftSlot, string> = { admin: 'lse-mgmt-draft', owner: 'lse-mgmt-draft-owner' };
const CODE_KEY = 'lse-mgmt-code';

const ls = (): Storage | null => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

export const rememberedPassword = (): string | null => ls()?.getItem(PW_KEY) ?? null;
export function rememberPassword(pw: string) {
  try {
    ls()?.setItem(PW_KEY, pw);
  } catch {
    /* 저장 공간 없음 — 무시 */
  }
}
export function forgetPassword() {
  ls()?.removeItem(PW_KEY);
}

/** 제품 담당자 수정 코드 — '이 PC에서 기억'을 고른 경우만 */
export const rememberedCode = (): string | null => ls()?.getItem(CODE_KEY) ?? null;
export function rememberCode(code: string) {
  try {
    ls()?.setItem(CODE_KEY, code);
  } catch {
    /* 무시 */
  }
}
export function forgetCode() {
  ls()?.removeItem(CODE_KEY);
}

interface Draft {
  enc: EncFile;
  /** 사이트에 아직 반영하지 않은 변경이 있는지 */
  dirty: boolean;
}
/** 암호화해 저장하는 내용: 작성 중 파일 + 편집을 시작한 반영본(바뀐 항목만 올리려고) */
interface DraftBody {
  file: MgmtFile;
  base: MgmtFile | null;
}

export const hasDraft = (slot: DraftSlot = 'admin'): boolean => !!ls()?.getItem(DRAFT_KEY[slot]);

export async function saveDraft(file: MgmtFile, pw: string, dirty: boolean, base: MgmtFile | null = null, slot: DraftSlot = 'admin'): Promise<void> {
  const enc = await encryptJson({ file, base } satisfies DraftBody, pw);
  try {
    ls()?.setItem(DRAFT_KEY[slot], JSON.stringify({ enc, dirty } satisfies Draft));
  } catch {
    /* 무시 */
  }
}

/** 작성 중인 내용 열기 — 없거나 비밀번호가 다르면 null. 예전 형식(파일만)도 읽음 */
export async function loadDraft(pw: string, slot: DraftSlot = 'admin'): Promise<{ file: MgmtFile; base: MgmtFile | null; dirty: boolean; at: string } | null> {
  const raw = ls()?.getItem(DRAFT_KEY[slot]);
  if (!raw) return null;
  try {
    const d = JSON.parse(raw) as Draft;
    const body = (await decryptJson(d.enc, pw)) as Partial<DraftBody> & Record<string, unknown>;
    const isNew = body && typeof body === 'object' && 'file' in body;
    const file = MgmtFileSchema.parse(isNew ? body.file : body);
    const base = isNew && body.base ? MgmtFileSchema.parse(body.base) : null;
    return { file, base, dirty: !!d.dirty, at: d.enc.updatedAt };
  } catch {
    return null;
  }
}

export function clearDraft(slot: DraftSlot = 'admin') {
  ls()?.removeItem(DRAFT_KEY[slot]);
}

/**
 * 비밀번호로 열기 — 반영된 파일과 이 PC의 작성 중 내용 중 **더 최근 것**.
 * 반영본이 있는데 비밀번호가 안 맞으면 오류(다른 곳에서 비밀번호를 바꾼 경우 등).
 * base = 바뀐 항목을 가려낼 기준 (작성 중 내용을 이어 쓰면 그 내용을 시작한 반영본)
 */
export async function openWith(
  pw: string,
  published: AnyEncFile | null,
  slot: DraftSlot = 'admin',
): Promise<{ file: MgmtFile; base: MgmtFile | null; dirty: boolean; newerElsewhere: boolean }> {
  const draft = await loadDraft(pw, slot);
  let pub: MgmtFile | null = null;
  if (published) {
    try {
      pub = await decryptAny(published, pw);
    } catch {
      if (!draft) throw new Error('열람 비밀번호가 맞지 않습니다');
    }
  }
  const pubNewer = !!(pub && published && draft && published.updatedAt > draft.at);
  // 반영 안 한 내 변경은 버리지 않음 — 다른 곳에서 더 최근에 반영했으면 알려만 줌
  if (draft?.dirty) return { file: draft.file, base: draft.base ?? pub, dirty: true, newerElsewhere: pubNewer };
  if (pub && (!draft || pubNewer)) return { file: pub, base: pub, dirty: false, newerElsewhere: false };
  if (draft) return { file: draft.file, base: pub ?? draft.base, dirty: false, newerElsewhere: false };
  throw new Error('열 내용이 없습니다');
}
