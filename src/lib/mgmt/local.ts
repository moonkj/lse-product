/**
 * 담당·일정 — 이 PC에 기억 (2026-12-04 사용자: "한 번 설정하면 끝이고 비번을 바꿀 수 있는 기능만 넣으면 되는 거 아니야?")
 *  - 열람 비밀번호: '이 PC에서 기억'을 고르면 이 브라우저(localStorage)에 남겨 관리자 화면·사이트에서 다시 묻지 않음. '잊기'로 지움.
 *  - 작성 중인 내용: 사이트에 반영하기 전에도 이 브라우저에 **암호화한 채로** 저장 → 다시 들어와도 이어서 편집.
 * 저장소·사이트에는 아무것도 올라가지 않음 (공개 저장소에 들어가는 건 '사이트에 반영'한 암호문뿐).
 */
import { decryptJson, encryptJson, type EncFile } from './crypto';
import { MgmtFileSchema, type MgmtFile } from './model';

const PW_KEY = 'lse-mgmt-pw';
const DRAFT_KEY = 'lse-mgmt-draft';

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

interface Draft {
  enc: EncFile;
  /** 사이트에 아직 반영하지 않은 변경이 있는지 */
  dirty: boolean;
}

export const hasDraft = (): boolean => !!ls()?.getItem(DRAFT_KEY);

export async function saveDraft(file: MgmtFile, pw: string, dirty: boolean): Promise<void> {
  const enc = await encryptJson(file, pw);
  try {
    ls()?.setItem(DRAFT_KEY, JSON.stringify({ enc, dirty } satisfies Draft));
  } catch {
    /* 무시 */
  }
}

/** 작성 중인 내용 열기 — 없거나 비밀번호가 다르면 null */
export async function loadDraft(pw: string): Promise<{ file: MgmtFile; dirty: boolean; at: string } | null> {
  const raw = ls()?.getItem(DRAFT_KEY);
  if (!raw) return null;
  try {
    const d = JSON.parse(raw) as Draft;
    return { file: MgmtFileSchema.parse(await decryptJson(d.enc, pw)), dirty: !!d.dirty, at: d.enc.updatedAt };
  } catch {
    return null;
  }
}

export function clearDraft() {
  ls()?.removeItem(DRAFT_KEY);
}

/**
 * 비밀번호로 열기 — 반영된 파일과 이 PC의 작성 중 내용 중 **더 최근 것**.
 * 반영본이 있는데 비밀번호가 안 맞으면 오류(다른 곳에서 비밀번호를 바꾼 경우 등).
 */
export async function openWith(
  pw: string,
  published: EncFile | null,
): Promise<{ file: MgmtFile; dirty: boolean; newerElsewhere: boolean }> {
  const draft = await loadDraft(pw);
  let pub: MgmtFile | null = null;
  if (published) {
    try {
      pub = MgmtFileSchema.parse(await decryptJson(published, pw));
    } catch {
      if (!draft) throw new Error('열람 비밀번호가 맞지 않습니다');
    }
  }
  const pubNewer = !!(pub && published && draft && published.updatedAt > draft.at);
  // 반영 안 한 내 변경은 버리지 않음 — 다른 곳에서 더 최근에 반영했으면 알려만 줌
  if (draft?.dirty) return { file: draft.file, dirty: true, newerElsewhere: pubNewer };
  if (pub && (!draft || pubNewer)) return { file: pub, dirty: false, newerElsewhere: false };
  if (draft) return { file: draft.file, dirty: false, newerElsewhere: false };
  throw new Error('열 내용이 없습니다');
}
