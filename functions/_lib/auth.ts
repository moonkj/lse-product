/**
 * 로그인·레벨 권한 공통 (2026-12-08 사용자: "로그인기능 넣어야 하는데 레벨 권한을 둬서 3레벨 - 관리자(모든권한),
 * 2레벨 - 과제 담당(과제진행정보 작성 및 보임), 1레벨 - 일반 사용자(과제진행사항 안보임)", "전원로그인 필수",
 * "lse-market-news 에 로그인되어있으면 자동 로그인", "아이디로 1.2.3단계 판단").
 * 라우트가 아니다 (onRequest 를 내보내지 않음).
 *
 *  - 계정 저장소: Cloudflare D1 (Pages 바인딩 이름 AUTH_DB). lse-market-news 와 같은 D1 을 같이 연결하면 같은 아이디·레벨을 쓴다.
 *  - 비밀번호: PBKDF2-SHA256 10만 번 (Workers 상한) + 계정마다 무작위 소금. 평문·되돌릴 수 있는 값은 어디에도 두지 않는다.
 *  - 세션: D1 sessions 표 + 서명 쿠키 `__Host-lse_s=<sid>.<만료>.<서명>` (HttpOnly·Secure·SameSite=Lax, 7일).
 *    서명 키 SESSION_SECRET (Pages 비밀값). 정적 파일은 서명·만료만, 화면 열기·API 는 D1 에서 세션·계정이 살아 있는지까지 본다.
 *  - 두 사이트 자동 로그인: pages.dev 는 쿠키를 나눠 쓸 수 없어 1회용 표(60초, 한 번만)를 리다이렉트로 넘긴다.
 *    표 서명 키도 SESSION_SECRET (두 사이트에 같은 값). 받는 쪽은 D1 sso_used 표로 재사용을 막는다.
 *  - AUTH_DB 와 SESSION_SECRET 이 둘 다 없으면 로그인을 켜지 않는다 (설정 전 배포가 모두를 막지 않게). 하나만 있으면 막는다 (fail-closed).
 */

// ── D1 (필요한 만큼만 타입) ──
export interface D1Stmt {
  bind(...v: unknown[]): D1Stmt;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<unknown>;
}
export interface D1Like {
  prepare(sql: string): D1Stmt;
}

export interface AuthEnv {
  AUTH_DB?: D1Like;
  SESSION_SECRET?: string;
  /** 비상용: 계정이 하나도 없을 때 첫 관리자 만들기, 관리자 계정을 잃었을 때 되살리기 */
  ADMIN_PASSWORD?: string;
  MGMT_VIEW_PASSWORD?: string;
  /** 자동 로그인 공용 창구 (예: https://lse-market-news.pages.dev). 없으면 이 사이트 로그인 화면만 */
  SSO_HUB?: string;
  /** 표를 넘겨 줄 수 있는 다른 사이트 주소들 (쉼표로). 예: https://lse-market-news.pages.dev */
  SSO_PEERS?: string;
}

export type Level = 1 | 2 | 3;
export const LEVEL_LABEL: Record<Level, string> = { 1: '일반 사용자', 2: '과제 담당', 3: '관리자' };

export interface User {
  id: string;
  name: string;
  level: Level;
  active: boolean;
  mustChange: boolean;
  editorId: string | null;
  createdAt: number;
  lastLogin: number | null;
}

export const COOKIE = '__Host-lse_s';
export const SESSION_MS = 7 * 24 * 3600 * 1000;
export const TICKET_MS = 60 * 1000;
export const PBKDF2_ITER = 100_000;
export const ID_RE = /^[a-z0-9][a-z0-9._-]{2,31}$/;
export const EDITOR_RE = /^[a-z0-9]{6,32}$/;
export const PW_MIN = 8;
export const PW_MAX = 128;
export const NAME_MAX = 40;
// 잠금: 아이디마다 15분 안에 5번, IP 마다 15분 안에 20번 틀리면 15분
export const FAIL_WINDOW_MS = 15 * 60 * 1000;
export const ID_MAX_FAILS = 5;
export const IP_MAX_FAILS = 20;

export type AuthMode = 'off' | 'on' | 'broken';
export function authMode(env: AuthEnv): AuthMode {
  const db = !!env.AUTH_DB;
  const sec = typeof env.SESSION_SECRET === 'string' && env.SESSION_SECRET.length >= 16;
  if (db && sec) return 'on';
  if (!db && !env.SESSION_SECRET) return 'off';
  return 'broken';
}

// ── 바이트·서명 ──
const te = new TextEncoder();
export const b64url = (u: Uint8Array): string => {
  let s = '';
  for (const b of u) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
export const fromB64url = (s: string): Uint8Array | null => {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) return null;
  try {
    const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
};
export const randomId = (bytes = 24): string => b64url(crypto.getRandomValues(new Uint8Array(bytes)));

export function safeEqual(a: string, b: string): boolean {
  const ea = te.encode(a);
  const eb = te.encode(b);
  let diff = ea.length ^ eb.length;
  const n = Math.max(ea.length, eb.length);
  for (let i = 0; i < n; i++) diff |= (ea[i] ?? 0) ^ (eb[i] ?? 0);
  return diff === 0;
}

export async function hmac(secret: string, msg: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', te.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(new Uint8Array(await crypto.subtle.sign('HMAC', key, te.encode(msg))));
}

// ── 비밀번호 ──
async function pbkdf2(pw: string, salt: Uint8Array, iter: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', te.encode(pw), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations: iter }, key, 256));
}
export async function hashPassword(pw: string, iter = PBKDF2_ITER): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${iter}$${b64url(salt)}$${b64url(await pbkdf2(pw, salt, iter))}`;
}
export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [alg, it, s, h] = String(stored).split('$');
  const iter = Number(it);
  const salt = fromB64url(s ?? '');
  if (alg !== 'pbkdf2' || !Number.isInteger(iter) || iter < 1000 || iter > PBKDF2_ITER || !salt || !h) return false;
  return safeEqual(b64url(await pbkdf2(pw, salt, iter)), h);
}
/** 비밀번호 규칙 — 어기면 안내 문구 */
export function passwordProblem(pw: unknown, id?: string): string | null {
  if (typeof pw !== 'string' || pw.length < PW_MIN) return `비밀번호는 ${PW_MIN}자 이상이어야 합니다`;
  if (pw.length > PW_MAX) return `비밀번호는 ${PW_MAX}자 이하여야 합니다`;
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return '비밀번호에 영문과 숫자를 함께 넣어 주세요';
  if (id && pw.toLowerCase().includes(id.toLowerCase())) return '비밀번호에 아이디를 넣을 수 없습니다';
  return null;
}
export const cleanId = (v: unknown): string | null => {
  const s = typeof v === 'string' ? v.trim().toLowerCase() : '';
  return ID_RE.test(s) ? s : null;
};
export const cleanName = (v: unknown): string =>
  (typeof v === 'string' ? v : '')
    .replace(/[\u0000-\u001f<>]/g, '')
    .trim()
    .slice(0, NAME_MAX);
export const isLevel = (v: unknown): v is Level => v === 1 || v === 2 || v === 3;

// ── D1 표 ──
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', level INTEGER NOT NULL, pw TEXT NOT NULL,
    must_change INTEGER NOT NULL DEFAULT 1, active INTEGER NOT NULL DEFAULT 1, editor_id TEXT,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, last_login INTEGER)`,
  `CREATE TABLE IF NOT EXISTS sessions (sid TEXT PRIMARY KEY, uid TEXT NOT NULL, exp INTEGER NOT NULL, created INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS sessions_uid ON sessions (uid)`,
  `CREATE TABLE IF NOT EXISTS auth_fails (k TEXT PRIMARY KEY, n INTEGER NOT NULL, since INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS sso_used (jti TEXT PRIMARY KEY, exp INTEGER NOT NULL)`,
];
const ready = new WeakSet<object>();
export async function ensureSchema(db: D1Like): Promise<void> {
  if (ready.has(db)) return;
  for (const sql of SCHEMA) await db.prepare(sql).run();
  ready.add(db);
}

type Row = { id: string; name: string; level: number; pw: string; must_change: number; active: number; editor_id: string | null; created_at: number; last_login: number | null };
const toUser = (r: Row): User => ({
  id: r.id,
  name: r.name,
  level: (isLevel(r.level) ? r.level : 1) as Level,
  active: !!r.active,
  mustChange: !!r.must_change,
  editorId: r.editor_id || null,
  createdAt: r.created_at,
  lastLogin: r.last_login ?? null,
});

export async function getUserRow(db: D1Like, id: string): Promise<(User & { pw: string }) | null> {
  await ensureSchema(db);
  const r = await db.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<Row>();
  return r ? { ...toUser(r), pw: r.pw } : null;
}
export async function getUser(db: D1Like, id: string): Promise<User | null> {
  const r = await getUserRow(db, id);
  if (!r) return null;
  const { pw: _pw, ...u } = r;
  void _pw;
  return u;
}
export async function listUsers(db: D1Like): Promise<User[]> {
  await ensureSchema(db);
  const { results } = await db.prepare('SELECT * FROM users ORDER BY level DESC, id').all<Row>();
  return results.map(toUser);
}
export async function countUsers(db: D1Like): Promise<number> {
  await ensureSchema(db);
  const r = await db.prepare('SELECT COUNT(*) AS n FROM users').first<{ n: number }>();
  return Number(r?.n ?? 0);
}
export async function countActiveAdmins(db: D1Like): Promise<number> {
  await ensureSchema(db);
  const r = await db.prepare('SELECT COUNT(*) AS n FROM users WHERE level = 3 AND active = 1').first<{ n: number }>();
  return Number(r?.n ?? 0);
}
export async function createUser(
  db: D1Like,
  u: { id: string; name: string; level: Level; password: string; editorId?: string | null; mustChange?: boolean },
  now = Date.now(),
): Promise<void> {
  await ensureSchema(db);
  await db
    .prepare('INSERT INTO users (id, name, level, pw, must_change, active, editor_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)')
    .bind(u.id, u.name, u.level, await hashPassword(u.password), u.mustChange === false ? 0 : 1, u.editorId ?? null, now, now)
    .run();
}
export async function updateUser(
  db: D1Like,
  id: string,
  patch: { name?: string; level?: Level; active?: boolean; editorId?: string | null },
  now = Date.now(),
): Promise<void> {
  await ensureSchema(db);
  const sets: string[] = [];
  const vals: unknown[] = [];
  if (patch.name !== undefined) (sets.push('name = ?'), vals.push(patch.name));
  if (patch.level !== undefined) (sets.push('level = ?'), vals.push(patch.level));
  if (patch.active !== undefined) (sets.push('active = ?'), vals.push(patch.active ? 1 : 0));
  if (patch.editorId !== undefined) (sets.push('editor_id = ?'), vals.push(patch.editorId));
  if (sets.length === 0) return;
  sets.push('updated_at = ?');
  vals.push(now, id);
  await db.prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`).bind(...vals).run();
}
export async function setPassword(db: D1Like, id: string, password: string, mustChange: boolean, now = Date.now()): Promise<void> {
  await ensureSchema(db);
  await db
    .prepare('UPDATE users SET pw = ?, must_change = ?, updated_at = ? WHERE id = ?')
    .bind(await hashPassword(password), mustChange ? 1 : 0, now, id)
    .run();
}
export async function deleteUser(db: D1Like, id: string): Promise<void> {
  await ensureSchema(db);
  await db.prepare('DELETE FROM sessions WHERE uid = ?').bind(id).run();
  await db.prepare('DELETE FROM users WHERE id = ?').bind(id).run();
}

// ── 잠금 (틀린 횟수) ──
// 시도는 비밀번호를 보기 전에 센다. 기록을 못 읽거나 못 쓰면 로그인을 막는다 (fail-closed).
export async function failCount(db: D1Like, key: string, now = Date.now()): Promise<number> {
  await ensureSchema(db);
  const r = await db.prepare('SELECT n, since FROM auth_fails WHERE k = ?').bind(key).first<{ n: number; since: number }>();
  if (!r || now - r.since > FAIL_WINDOW_MS) return 0;
  return Number(r.n);
}
export async function noteFail(db: D1Like, key: string, now = Date.now()): Promise<void> {
  await ensureSchema(db);
  const cur = await db.prepare('SELECT n, since FROM auth_fails WHERE k = ?').bind(key).first<{ n: number; since: number }>();
  if (!cur || now - cur.since > FAIL_WINDOW_MS) {
    await db.prepare('INSERT OR REPLACE INTO auth_fails (k, n, since) VALUES (?, 1, ?)').bind(key, now).run();
  } else {
    await db.prepare('UPDATE auth_fails SET n = n + 1 WHERE k = ?').bind(key).run();
  }
}
export async function clearFails(db: D1Like, key: string): Promise<void> {
  await db.prepare('DELETE FROM auth_fails WHERE k = ?').bind(key).run();
}
export const ipKey = (request: Request) => `ip:${request.headers.get('CF-Connecting-IP') ?? 'unknown'}`;
export const idKey = (id: string) => `id:${id}`;

/** 잠겨 있으면 안내 문구 */
export async function lockedReason(db: D1Like, request: Request, id: string | null, now = Date.now()): Promise<string | null> {
  if ((await failCount(db, ipKey(request), now)) >= IP_MAX_FAILS) return '이 곳에서 여러 번 틀려 15분 동안 막았습니다. 잠시 뒤 다시 해 주세요.';
  if (id && (await failCount(db, idKey(id), now)) >= ID_MAX_FAILS) return '이 아이디로 여러 번 틀려 15분 동안 막았습니다. 잠시 뒤 다시 하거나 관리자에게 비밀번호 초기화를 요청하세요.';
  return null;
}

// ── 세션 ──
export interface CookieSession {
  sid: string;
  exp: number;
}
const sessionSig = (env: AuthEnv, sid: string, exp: number) => hmac(`session\u0000${env.SESSION_SECRET}`, `${sid}.${exp}`);

export async function createSession(env: AuthEnv, uid: string, now = Date.now()): Promise<{ cookie: string; sid: string; exp: number }> {
  const db = env.AUTH_DB!;
  await ensureSchema(db);
  const sid = randomId(24);
  const exp = now + SESSION_MS;
  await db.prepare('INSERT INTO sessions (sid, uid, exp, created) VALUES (?, ?, ?, ?)').bind(sid, uid, exp, now).run();
  await db.prepare('UPDATE users SET last_login = ? WHERE id = ?').bind(now, uid).run();
  // 가끔 지난 세션·표 정리
  if (Math.random() < 0.05) {
    await db.prepare('DELETE FROM sessions WHERE exp < ?').bind(now).run();
    await db.prepare('DELETE FROM sso_used WHERE exp < ?').bind(now).run();
    await db.prepare('DELETE FROM auth_fails WHERE since < ?').bind(now - FAIL_WINDOW_MS).run();
  }
  return { cookie: sessionCookie(`${sid}.${exp}.${await sessionSig(env, sid, exp)}`, exp - now), sid, exp };
}
export const sessionCookie = (value: string, maxAgeMs: number) =>
  `${COOKIE}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${Math.max(0, Math.floor(maxAgeMs / 1000))}`;
export const clearCookie = () => `${COOKIE}=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0`;

export function readCookie(request: Request, name = COOKIE): string | null {
  const raw = request.headers.get('Cookie') ?? '';
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

/** 쿠키 서명·만료만 확인 (D1 을 보지 않음 — 정적 파일용) */
export async function cookieSession(env: AuthEnv, request: Request, now = Date.now()): Promise<CookieSession | null> {
  if (authMode(env) !== 'on') return null;
  const v = readCookie(request);
  if (!v) return null;
  const [sid, e, sig] = v.split('.');
  const exp = Number(e);
  if (!sid || !sig || !/^[A-Za-z0-9_-]{16,64}$/.test(sid) || !Number.isFinite(exp) || exp <= now) return null;
  return safeEqual(sig, await sessionSig(env, sid, exp)) ? { sid, exp } : null;
}

/** 쿠키 + D1: 세션이 있고 계정이 살아 있으면 그 계정 */
export async function currentUser(env: AuthEnv, request: Request, now = Date.now()): Promise<{ user: User; sid: string } | null> {
  const cs = await cookieSession(env, request, now);
  if (!cs) return null;
  const db = env.AUTH_DB!;
  await ensureSchema(db);
  const s = await db.prepare('SELECT uid, exp FROM sessions WHERE sid = ?').bind(cs.sid).first<{ uid: string; exp: number }>();
  if (!s || s.exp <= now) return null;
  const user = await getUser(db, s.uid);
  if (!user || !user.active) return null;
  return { user, sid: cs.sid };
}
export async function endSession(env: AuthEnv, sid: string): Promise<void> {
  await env.AUTH_DB!.prepare('DELETE FROM sessions WHERE sid = ?').bind(sid).run();
}
/** 그 사람의 모든 세션 끊기 (레벨·비밀번호 변경, 사용 중지) — keep 은 남길 세션 */
export async function endSessionsFor(env: AuthEnv, uid: string, keep?: string): Promise<void> {
  if (keep) await env.AUTH_DB!.prepare('DELETE FROM sessions WHERE uid = ? AND sid != ?').bind(uid, keep).run();
  else await env.AUTH_DB!.prepare('DELETE FROM sessions WHERE uid = ?').bind(uid).run();
}

// ── 두 사이트 자동 로그인 표 ──
// 표 = b64url(JSON{uid, aud, exp, jti}).서명 — aud(받을 사이트 주소)가 맞고, 60초 안이고, 처음 쓰는 jti 여야 함
const ticketKey = (env: AuthEnv) => `sso\u0000${env.SESSION_SECRET}`;
export async function makeTicket(env: AuthEnv, uid: string, aud: string, now = Date.now()): Promise<string> {
  const body = b64url(te.encode(JSON.stringify({ uid, aud, exp: now + TICKET_MS, jti: randomId(16) })));
  return `${body}.${await hmac(ticketKey(env), body)}`;
}
export async function readTicket(env: AuthEnv, ticket: unknown, aud: string, now = Date.now()): Promise<{ uid: string; jti: string; exp: number } | null> {
  if (typeof ticket !== 'string' || ticket.length > 1000) return null;
  const [body, sig] = ticket.split('.');
  if (!body || !sig || !safeEqual(sig, await hmac(ticketKey(env), body))) return null;
  const bytes = fromB64url(body);
  if (!bytes) return null;
  try {
    const t = JSON.parse(new TextDecoder().decode(bytes)) as { uid?: unknown; aud?: unknown; exp?: unknown; jti?: unknown };
    if (typeof t.uid !== 'string' || t.aud !== aud || typeof t.exp !== 'number' || t.exp <= now || t.exp > now + TICKET_MS || typeof t.jti !== 'string') return null;
    return { uid: t.uid, jti: t.jti, exp: t.exp };
  } catch {
    return null;
  }
}
/** 처음 쓰는 표면 true (기록), 이미 쓴 표면 false */
export async function useTicketOnce(db: D1Like, jti: string, exp: number): Promise<boolean> {
  await ensureSchema(db);
  try {
    await db.prepare('INSERT INTO sso_used (jti, exp) VALUES (?, ?)').bind(jti, exp).run();
    return true;
  } catch {
    return false;
  }
}
export const peerOrigins = (env: AuthEnv): string[] =>
  String(env.SSO_PEERS ?? '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter((s) => /^https:\/\/[a-z0-9.-]+$/i.test(s));
export const hubOrigin = (env: AuthEnv): string | null => {
  const h = String(env.SSO_HUB ?? '').trim().replace(/\/+$/, '');
  return /^https:\/\/[a-z0-9.-]+$/i.test(h) ? h : null;
};

// ── 요청 도우미 ──
/** 다른 사이트에서 보낸 POST 막기 (Origin 이 있으면 같은 주소여야, 없으면 Sec-Fetch-Site 로) */
export function sameOrigin(request: Request): boolean {
  const url = new URL(request.url);
  const o = request.headers.get('Origin');
  if (o) return o === url.origin;
  const sfs = request.headers.get('Sec-Fetch-Site');
  return !sfs || sfs === 'same-origin' || sfs === 'none';
}
/** 로그인 뒤 돌아갈 곳 — 이 사이트 안의 경로·해시만 (다른 주소로 보내지 않게) */
export function safeNext(v: unknown): string {
  const s = typeof v === 'string' ? v.trim() : '';
  if (!s || s.length > 500) return '/';
  if (s.startsWith('#/')) return '/' + s;
  if (!s.startsWith('/') || s.startsWith('//') || s.startsWith('/\\') || /[\u0000-\u001f]/.test(s)) return '/';
  if (s.startsWith('/auth/')) return '/';
  return s;
}
export const jsonRes = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers } });
export const redirectRes = (to: string, headers: Record<string, string> = {}, status = 303) =>
  new Response(null, { status, headers: { Location: to, 'Cache-Control': 'no-store', ...headers } });
