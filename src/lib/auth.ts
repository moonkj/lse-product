/**
 * 로그인한 사람·레벨 (2026-12-08) — 서버 /api/auth/me (functions/api/auth/me.ts) 를 앱이 뜰 때 한 번 묻는다.
 *  - 'off'  : 로그인 기능이 아직 꺼져 있음(Cloudflare 설정 전)·로컬 개발 서버 → 예전처럼 동작 (관리자 비밀번호·열람 비밀번호를 화면이 물음)
 *  - 'on'   : 1레벨 일반 사용자 = 과제 진행 정보 안 보임, 2레벨 과제 담당 = 보임·맡은 과제 작성, 3레벨 관리자 = 모든 권한
 * 실제 막기는 서버가 한다 (화면을 다 그리기 전에 미들웨어가 로그인을 요구하고, 열람 비밀번호는 2레벨 이상에게만 내려감).
 */
import { create } from 'zustand';

export type Level = 1 | 2 | 3;
export interface AuthUser {
  id: string;
  name: string;
  level: Level;
  levelLabel: string;
  editorId: string | null;
  mustChange: boolean;
}
export interface AuthState {
  status: 'loading' | 'off' | 'on';
  user: AuthUser | null;
  /** 사내 열람 비밀번호 — 2레벨 이상만 서버가 줌 */
  view: string | null;
  load: () => Promise<void>;
}

export const AUTH_ME = '/api/auth/me';

export const useAuth = create<AuthState>((set, get) => ({
  status: 'loading',
  user: null,
  view: null,
  load: async () => {
    if (get().status !== 'loading') return;
    try {
      const res = await fetch(AUTH_ME, { credentials: 'same-origin', cache: 'no-store' });
      if (res.status === 401) {
        // 쓰는 도중 로그인이 끝남(만료·로그아웃·관리자가 끊음) → 로그인 화면으로, 보던 화면(#/…)은 그대로 들고 감
        set({ status: 'on', user: null, view: null });
        window.location.assign(`/auth/login${window.location.hash}`);
        return;
      }
      const b = (await res.json().catch(() => null)) as { auth?: boolean; user?: AuthUser; view?: string | null } | null;
      if (res.ok && b?.auth === true && b.user) set({ status: 'on', user: b.user, view: b.view ?? null });
      else set({ status: 'off', user: null, view: null });
    } catch {
      // 로컬 개발 서버(함수 없음)·오프라인 → 꺼진 것으로
      set({ status: 'off', user: null, view: null });
    }
  },
}));

/** 로그인이 켜져 있으면 그 레벨, 꺼져 있으면 null (예전 동작) */
export const useLevel = (): Level | null => useAuth((s) => (s.status === 'on' && s.user ? s.user.level : null));
export const authLevel = (): Level | null => {
  const s = useAuth.getState();
  return s.status === 'on' && s.user ? s.user.level : null;
};
/** 2레벨 이상이면 서버가 준 열람 비밀번호 */
export const authView = (): string | null => {
  const s = useAuth.getState();
  return s.status === 'on' && s.user && s.user.level >= 2 ? s.view : null;
};
/** 로그인 화면이 아직 확인 중일 때 기다리기 (최대 ms) */
export function authReady(ms = 4000): Promise<void> {
  if (useAuth.getState().status !== 'loading') return Promise.resolve();
  return new Promise((resolve) => {
    const t = setTimeout(() => (unsub(), resolve()), ms);
    const unsub = useAuth.subscribe((s) => {
      if (s.status !== 'loading') {
        clearTimeout(t);
        unsub();
        resolve();
      }
    });
  });
}
