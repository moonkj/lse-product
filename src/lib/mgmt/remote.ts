/**
 * 담당·일정 서버 호출 (functions/api/mgmt/*) — 관리자·제품 담당자 공용 (2026-12-04)
 * 관리자 비밀번호·수정 코드는 요청에만 쓰고 저장하지 않는다 (수정 코드는 담당자가 '이 PC에서 기억'을 고른 경우만 이 브라우저에).
 */
import type { AnyEncFile, EncFileV2 } from './crypto';
import type { MgmtPatch } from './parts';
import type { PublishResult } from '../admin/publish';

export const MGMT_API = 'https://lse-grid-map.pages.dev/api/mgmt';

/** 저장소의 최신 파일 (배포 전이라도) — 못 받으면 null (사이트에 들어 있는 것으로) */
export async function fetchLatest(base = MGMT_API): Promise<AnyEncFile | null | undefined> {
  try {
    const res = await fetch(`${base}/publish`, { cache: 'no-store' });
    if (!res.ok) return undefined;
    const b = (await res.json()) as { file?: AnyEncFile | null };
    return b.file ?? null;
  } catch {
    return undefined;
  }
}

export async function publishMgmt(
  auth: { password: string } | { token: string } | { code: string } | { account: true },
  payload: { full: EncFileV2 } | { patch: MgmtPatch },
  message: string,
  base = MGMT_API,
): Promise<PublishResult> {
  try {
    const res = await fetch(`${base}/publish`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...auth, ...payload, message }),
    });
    const b = (await res.json().catch(() => ({}))) as { ok?: boolean; sha?: string; url?: string; error?: string };
    if (res.ok && b.ok && b.sha && b.url) return { ok: true, sha: b.sha, url: b.url };
    return { ok: false, error: b.error || `반영 실패 (HTTP ${res.status})` };
  } catch {
    return { ok: false, error: '서버에 연결하지 못했습니다 — 인터넷 연결을 확인하세요' };
  }
}

export async function makeCode(password: string, editorId: string, base = MGMT_API): Promise<{ ok: true; code: string } | { ok: false; error: string }> {
  try {
    const res = await fetch(`${base}/code`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password, editorId }) });
    const b = (await res.json().catch(() => ({}))) as { code?: string; error?: string };
    if (res.ok && b.code) return { ok: true, code: b.code };
    return { ok: false, error: b.error || `실패 (HTTP ${res.status})` };
  } catch {
    return { ok: false, error: '서버에 연결하지 못했습니다' };
  }
}

/** 수정 코드 앞부분 = 담당자 id (id 에는 '-' 가 없고 서명에는 있을 수 있어 첫 '-' 에서 자름) */
export const editorIdOf = (code: string): string | null => {
  const c = code.trim();
  const i = c.indexOf('-');
  const id = i > 0 ? c.slice(0, i) : '';
  return /^[a-z0-9]{6,32}$/.test(id) ? id : null;
};
