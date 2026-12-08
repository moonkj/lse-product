/**
 * 관리자 입장 (2026-12-04 사용자: "관리자 화면 입장 비번 누르고 들어가면 담당·일정 탭 열기/사내 정보 열기/사이트 반영은 그냥 되게")
 * 입장 비밀번호는 서버(/api/mgmt/session)가 확인하고 12시간짜리 표(token)와 사내 열람 비밀번호(view)를 준다.
 * 이 탭(sessionStorage)에만 두고, 탭을 닫으면 사라짐. 공개 저장소의 화면 코드에는 비밀번호·해시를 두지 않는다.
 */
import { MGMT_API } from '../mgmt/remote';
import { useAuth } from '../auth';

export const ADMIN_SESSION_KEY = 'lse-admin-session';
export interface AdminSession {
  token: string;
  exp: number;
  /** 사내 열람 비밀번호 (서버에 MGMT_VIEW_PASSWORD 가 없으면 null — 그땐 화면이 직접 물음) */
  view: string | null;
}

export function adminSession(now = Date.now()): AdminSession | null {
  try {
    const s = JSON.parse(sessionStorage.getItem(ADMIN_SESSION_KEY) ?? 'null') as AdminSession | null;
    return s && typeof s.token === 'string' && typeof s.exp === 'number' && s.exp > now ? s : null;
  } catch {
    return null;
  }
}
export function clearAdminSession() {
  try {
    sessionStorage.removeItem(ADMIN_SESSION_KEY);
  } catch {
    /* 저장 불가 */
  }
}

type Fail = { ok: false; error: string };
async function post<T>(path: string, body: unknown, base: string): Promise<({ ok: true } & T) | Fail> {
  try {
    const res = await fetch(`${base}/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const b = (await res.json().catch(() => ({}))) as T & { error?: string };
    if (res.ok) return { ok: true, ...b };
    return { ok: false, error: b.error || `실패 (HTTP ${res.status})` };
  } catch {
    return { ok: false, error: '서버에 연결하지 못했습니다 — 인터넷 연결을 확인하세요' };
  }
}

/** 입장 비밀번호 확인 → 이 탭에 표 저장. password 대신 { account: true } 면 로그인한 3레벨 계정으로 (2026-12-08, 같은 사이트 주소로) */
export async function loginAdmin(password: string | { account: true }, base = MGMT_API): Promise<{ ok: true } | Fail> {
  const r =
    typeof password === 'string'
      ? await post<{ token: string; exp: number; view: string | null }>('session', { password }, base)
      : await post<{ token: string; exp: number; view: string | null }>('session', { account: true }, '/api/mgmt');
  if (!r.ok) return r;
  const s: AdminSession = { token: r.token, exp: r.exp, view: r.view ?? null };
  try {
    sessionStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(s));
  } catch {
    /* 저장 불가 — 이번 화면에서만 */
  }
  return { ok: true };
}

/** 제품 담당자: 수정 코드 확인 → 사내 열람 비밀번호 */
export const ownerSession = (code: string, base = MGMT_API) => post<{ editorId: string; view: string | null }>('session', { code: code.trim() }, base);

/** 과제 담당(2레벨) 계정: 같은 사이트 /api/mgmt/session { account: true } → 담당자 id·열람 비밀번호 (2026-12-08) */
export const accountSession = () => post<{ editorId: string | null; view: string | null }>('session', { account: true }, '/api/mgmt');
/** 로그인한 2레벨 계정에 연결된 담당자 id (없으면 null — 예전처럼 수정 코드) */
export function accountEditorId(): string | null {
  const s = useAuth.getState();
  return s.status === 'on' && s.user?.level === 2 && s.user.editorId ? s.user.editorId : null;
}

/** 관리자: 담당자별 수정 코드 (늘 같은 값이라 화면에 계속 보여 줌) */
export async function adminCodes(editorIds: string[], base = MGMT_API): Promise<{ ok: true; codes: Record<string, string> } | Fail> {
  const s = adminSession();
  if (!s) return { ok: false, error: '관리자 입장이 만료됐습니다 — 관리자 화면에 다시 들어와 주세요' };
  return post<{ codes: Record<string, string> }>('code', { token: s.token, editorIds }, base);
}
