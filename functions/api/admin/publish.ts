/**
 * Cloudflare Pages Function — POST /api/admin/publish (https://lse-grid-map.pages.dev/api/admin/publish)
 *
 * 관리자 화면의 "사이트에 반영": 고친 데이터 파일을 GitHub 저장소 main 에 한 커밋으로 올린다 → deploy.yml 이 자동 배포(약 3~4분).
 * - 인증: { password } = Pages Secret ADMIN_PASSWORD, 또는 { token } = 관리자 입장 때 /api/mgmt/session 이 준 12시간짜리 표
 *   (2026-12-04 사용자: 입장 비밀번호 하나로 반영까지). 틀리면 1초 늦게 401, 같은 IP 가 10분에 10번 틀리면 잠시 막음.
 * - GitHub 토큰: Pages Secret ADMIN_GH_TOKEN (fine-grained, 이 저장소 Contents 읽기·쓰기만). 브라우저에는 절대 보내지 않는다.
 * - 올릴 수 있는 파일은 src/data 의 정해진 5개뿐(ALLOWED, 데이터센터 계통도 포함). 각 파일은 JSON 으로 읽혀야 하고 2MB 이하.
 * - 두 Secret 은 deploy.yml 이 GitHub Secret 에서 `wrangler pages secret put` 으로 등록.
 * - 관리자 화면은 로컬 개발 서버에서도 쓰므로 CORS 는 * (비밀번호가 보호).
 */

import { authMode, currentUser, failCount, noteFail as noteDbFail, type AuthEnv as LoginEnv } from '../../_lib/auth';
import { checkFull } from '../mgmt/publish';

interface Env extends LoginEnv {
  ADMIN_PASSWORD?: string;
  ADMIN_GH_TOKEN?: string;
  /** owner/name (기본 moonkj/lse-product) */
  ADMIN_GH_REPO?: string;
  ADMIN_GH_BRANCH?: string;
}

export interface PublishContext {
  request: Request;
  env: Env;
}

// product-mgmt.enc.json: 담당·일정 (사내 열람 비밀번호로 암호화된 파일, 2026-12-03)
export const ALLOWED = ['equipment-types.json', 'diagram.json', 'diagram-dc.json', 'diagram-us.json', 'equipment-images.json', 'specs.json', 'features.json', 'product-mgmt.enc.json'] as const;
export const MAX_FILE_BYTES = 2_000_000;
const DATA_DIR = 'src/data/';
const GH = 'https://api.github.com';
const WRONG_PASSWORD_DELAY_MS = 1_000;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
};

const json = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...CORS } });

/** 길이가 달라도 같은 시간 — 문자열 비교로 비밀번호 길이·앞부분을 알아내지 못하게 */
export function safeEqual(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a);
  const eb = new TextEncoder().encode(b);
  let diff = ea.length ^ eb.length;
  const n = Math.max(ea.length, eb.length);
  for (let i = 0; i < n; i++) diff |= (ea[i] ?? 0) ^ (eb[i] ?? 0);
  return diff === 0;
}

// ── 관리자 인증 (2026-12-04) ──
// 입장 비밀번호(ADMIN_PASSWORD)가 짧아도 표·수정 코드는 GitHub 토큰까지 섞은 키로 서명 → 공개된 표·코드로 비밀번호를 거꾸로 알아낼 수 없음

export const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
const FAIL_LIMIT = 10;
const FAIL_WINDOW_S = 600;

export const b64url = (u: Uint8Array) =>
  btoa(String.fromCharCode(...u))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

export async function hmac(secret: string, msg: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(msg))));
}

interface AuthEnv extends LoginEnv {
  ADMIN_PASSWORD?: string;
  ADMIN_GH_TOKEN?: string;
}
const signKey = (env: AuthEnv, use: string) => `${use}\u0000${env.ADMIN_GH_TOKEN ?? ''}\u0000${env.ADMIN_PASSWORD ?? ''}`;
/** 수정 코드 서명 키 — 관리자 비밀번호나 토큰을 바꾸면 모든 코드가 바뀜 */
export const codeKey = (env: AuthEnv) => signKey(env, 'code');

export async function makeToken(env: AuthEnv, now = Date.now()): Promise<{ token: string; exp: number }> {
  const exp = now + TOKEN_TTL_MS;
  return { token: `${exp}.${await hmac(signKey(env, 'session'), `lse-admin:${exp}`)}`, exp };
}
export async function checkToken(env: AuthEnv, token: unknown, now = Date.now()): Promise<boolean> {
  if (typeof token !== 'string' || !env.ADMIN_PASSWORD || !env.ADMIN_GH_TOKEN) return false;
  const i = token.indexOf('.');
  const exp = Number(token.slice(0, i));
  if (i < 1 || !Number.isFinite(exp) || exp < now) return false;
  return safeEqual(token, `${exp}.${await hmac(signKey(env, 'session'), `lse-admin:${exp}`)}`);
}
/** 로그인 기능이 켜져 있으면: 지금 이 요청의 계정이 살아 있는 3레벨인지 (코드 리뷰 2026-12-09 — 낮추거나 멈춘 관리자의 표가 12시간 동안 통하던 문제) */
export async function accountIsAdmin(env: AuthEnv, request: Request | undefined): Promise<boolean> {
  if (!request) return false;
  const cur = await currentUser(env, request).catch(() => null);
  return !!cur && cur.user.level >= 3 && !cur.user.mustChange;
}
/**
 * { password } 또는 { token } 이 맞으면 관리자.
 * 로그인 기능이 켜져 있으면 예전 입장 비밀번호는 받지 않고(레벨 체계를 건너뛰지 않게), 표도 "지금 3레벨 계정"일 때만 통한다.
 * 비상용 ADMIN_PASSWORD 는 /auth/setup(관리자 계정 되살리기)에서만 쓴다.
 */
export async function isAdmin(env: AuthEnv, body: { password?: unknown; token?: unknown }, request?: Request): Promise<boolean> {
  if (!env.ADMIN_PASSWORD) return false;
  if (authMode(env) === 'on') return (await checkToken(env, body.token)) && (await accountIsAdmin(env, request));
  if (typeof body.password === 'string' && safeEqual(body.password, env.ADMIN_PASSWORD)) return true;
  return checkToken(env, body.token);
}
/** 로그인이 켜져 있을 때 예전 입장 비밀번호로 들어오려 하면 보이는 안내 */
export const ACCOUNT_ONLY_MSG = '로그인 기능이 켜져 있어 입장 비밀번호로는 들어올 수 없습니다 — 3레벨(관리자) 계정으로 로그인해 주세요';

// 같은 IP 가 계속 틀리면 잠시 막기.
// 로그인 기능이 켜져 있으면 D1 auth_fails 표에 센다 — pages.dev 주소에서는 Cloudflare 캐시(caches.default)에 저장이 안 돼
// 캐시만으로는 막히지 않았음 (코드 리뷰 2026-12-09). 표를 못 읽으면 막는다(fail-closed). 로그인이 꺼져 있으면 예전처럼 캐시(있으면).
const dbFailKey = (request: Request) => `admin-ip:${request.headers.get('CF-Connecting-IP') ?? 'unknown'}`;
const failKey = (request: Request) => `https://lse-ratelimit.invalid/fail/${encodeURIComponent(request.headers.get('CF-Connecting-IP') ?? 'unknown')}`;
const cacheStore = (): Cache | undefined => (typeof caches !== 'undefined' ? (caches as unknown as { default?: Cache }).default : undefined);
export async function blocked(request: Request, env?: LoginEnv): Promise<boolean> {
  if (env && authMode(env) === 'on') {
    try {
      return (await failCount(env.AUTH_DB!, dbFailKey(request))) >= FAIL_LIMIT;
    } catch {
      return true;
    }
  }
  const c = cacheStore();
  if (!c) return false;
  const r = await c.match(failKey(request)).catch(() => undefined);
  return !!r && Number(await r.text()) >= FAIL_LIMIT;
}
export async function noteFail(request: Request, env?: LoginEnv): Promise<void> {
  await new Promise((r) => setTimeout(r, WRONG_PASSWORD_DELAY_MS));
  if (env && authMode(env) === 'on') {
    await noteDbFail(env.AUTH_DB!, dbFailKey(request)).catch(() => undefined);
    return;
  }
  const c = cacheStore();
  if (!c) return;
  const r = await c.match(failKey(request)).catch(() => undefined);
  const n = (r ? Number(await r.text()) : 0) + 1;
  await c.put(failKey(request), new Response(String(n), { headers: { 'Cache-Control': `max-age=${FAIL_WINDOW_S}` } })).catch(() => undefined);
}
export const BLOCKED_MSG = '여러 번 틀려 잠시 막았습니다 — 10~15분 뒤 다시 해 주세요';

interface Body {
  password?: unknown;
  token?: unknown;
  message?: unknown;
  files?: unknown;
}

/** 요청 본문 검사 → 올릴 파일 목록 (오류면 문자열) */
export function checkFiles(files: unknown): { path: string; content: string }[] | string {
  if (!files || typeof files !== 'object' || Array.isArray(files)) return '파일 목록이 없습니다';
  const entries = Object.entries(files as Record<string, unknown>);
  if (entries.length === 0) return '반영할 파일이 없습니다';
  const out: { path: string; content: string }[] = [];
  for (const [name, content] of entries) {
    if (!(ALLOWED as readonly string[]).includes(name)) return `올릴 수 없는 파일: ${name}`;
    if (typeof content !== 'string') return `${name}: 내용이 문자열이 아닙니다`;
    if (new TextEncoder().encode(content).length > MAX_FILE_BYTES) return `${name}: 2MB를 넘습니다`;
    let v: unknown;
    try {
      v = JSON.parse(content);
    } catch {
      return `${name}: JSON 형식이 아닙니다`;
    }
    if (v === null || typeof v !== 'object') return `${name}: JSON 객체·배열이 아닙니다`;
    if (name === 'product-mgmt.enc.json') {
      // 담당·일정 파일은 /api/mgmt/publish 와 같은 형식 검사를 거치고, 검사로 정리한 내용만 올린다 (코드 리뷰 2026-12-09)
      const full = checkFull(v);
      if (typeof full === 'string') return `${name}: ${full}`;
      out.push({ path: DATA_DIR + name, content: JSON.stringify(full, null, 2) + '\n' });
      continue;
    }
    out.push({ path: DATA_DIR + name, content });
  }
  return out;
}

async function gh(env: Env, path: string, init: RequestInit = {}) {
  const res = await fetch(`${GH}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${env.ADMIN_GH_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'LSE-ProductMap-Admin',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    },
  });
  if (!res.ok) throw new Error(`GitHub ${res.status} ${path.replace(/\/repos\/[^/]+\/[^/]+/, '')}`);
  return res.json() as Promise<Record<string, unknown>>;
}

/** 여러 파일을 한 커밋으로: ref → 커밋의 tree → 새 tree(base_tree) → 새 커밋 → ref 이동 */
export async function commitFiles(env: Env, files: { path: string; content: string }[], message: string) {
  const repo = env.ADMIN_GH_REPO || 'moonkj/lse-product';
  const branch = env.ADMIN_GH_BRANCH || 'main';
  const base = `/repos/${repo}`;
  const ref = await gh(env, `${base}/git/ref/heads/${branch}`);
  const headSha = (ref.object as { sha: string }).sha;
  const head = await gh(env, `${base}/git/commits/${headSha}`);
  const tree = await gh(env, `${base}/git/trees`, {
    method: 'POST',
    body: JSON.stringify({
      base_tree: (head.tree as { sha: string }).sha,
      tree: files.map((f) => ({ path: f.path, mode: '100644', type: 'blob', content: f.content })),
    }),
  });
  const commit = await gh(env, `${base}/git/commits`, {
    method: 'POST',
    body: JSON.stringify({
      message,
      tree: tree.sha,
      parents: [headSha],
      author: { name: '제품맵 관리자', email: 'admin@lse-grid-map.invalid', date: new Date().toISOString() },
    }),
  });
  await gh(env, `${base}/git/refs/heads/${branch}`, { method: 'PATCH', body: JSON.stringify({ sha: commit.sha, force: false }) });
  return { sha: String(commit.sha), url: `https://github.com/${repo}/commit/${commit.sha}` };
}

export async function onRequest(ctx: PublishContext): Promise<Response> {
  const { request, env } = ctx;
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (request.method !== 'POST') return json({ error: 'POST 만 받습니다' }, 405);
  if (!env.ADMIN_PASSWORD || !env.ADMIN_GH_TOKEN) return json({ error: '사이트 반영이 아직 설정되지 않았습니다 (관리자 비밀번호·GitHub 토큰 미등록)' }, 503);

  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return json({ error: '요청 형식이 잘못됐습니다' }, 400);
  }
  if (await blocked(request, env)) return json({ error: BLOCKED_MSG }, 429);
  if (authMode(env) === 'on' && typeof body.password === 'string' && body.token === undefined) return json({ error: ACCOUNT_ONLY_MSG }, 403);
  if (!(await isAdmin(env, body, request))) {
    await noteFail(request, env);
    return json(
      { error: body.token !== undefined && body.password === undefined ? '관리자 입장이 만료됐습니다 — 관리자 화면에 다시 들어와 주세요' : '관리자 비밀번호가 맞지 않습니다' },
      401,
    );
  }
  const files = checkFiles(body.files);
  if (typeof files === 'string') return json({ error: files }, 400);
  const note = typeof body.message === 'string' ? body.message.trim().slice(0, 200) : '';
  const names = files.map((f) => f.path.slice(DATA_DIR.length)).join(', ');
  const message = `관리자 화면에서 제품맵 수정: ${note || names}\n\n파일: ${names}`;
  try {
    const r = await commitFiles(env, files, message);
    return json({ ok: true, ...r }, 200);
  } catch (e) {
    // 토큰·응답 내용은 돌려주지 않는다 (상태 코드와 단계만)
    return json({ error: `저장소 반영 실패 — ${(e as Error).message}` }, 502);
  }
}
