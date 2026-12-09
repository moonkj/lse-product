/**
 * Cloudflare Pages Function — /api/mgmt/publish  (담당·일정 반영, 2026-12-04 사용자: "관리자도 되고 제품 담당자도" 수정)
 *
 * GET  : 지금 저장소에 있는 담당·일정 암호 파일(공개 저장소의 그 파일 그대로) — 편집 화면이 배포를 기다리지 않고 최신본에서 시작
 * POST : { password }·{ token } 관리자 또는 { code } 제품 담당자 + { full } 통째(관리자만) 또는 { patch } 바뀐 조각만
 *  - 서버는 내용을 풀지 못한다(열람 비밀번호를 모름). 평문 editors 표로 "담당자가 맡은 항목만 고쳤는지"만 확인
 *  - 조각 단위로 지금 저장소 파일에 합쳐 올림 → 여러 사람이 다른 항목을 동시에 고쳐도 덮어쓰지 않음
 *  - 수정 코드 = 담당자 id + HMAC(codeKey: 관리자 비밀번호 + GitHub 토큰) — 서버에 따로 저장하지 않음. 둘 중 하나를 바꾸면 모든 코드가 무효
 *  - 커밋 메시지에 담당자 이름을 넣지 않음 (공개 저장소)
 */
import { BLOCKED_MSG, blocked, codeKey, hmac, isAdmin, noteFail, safeEqual } from '../admin/publish';
import { authMode, currentUser, type AuthEnv } from '../../_lib/auth';

interface Env extends AuthEnv {
  ADMIN_PASSWORD?: string;
  ADMIN_GH_TOKEN?: string;
  ADMIN_GH_REPO?: string;
  ADMIN_GH_BRANCH?: string;
}
export interface Ctx {
  request: Request;
  env: Env;
}

export interface Blob {
  iv: string;
  ct: string;
}
export interface FileV2 {
  v: 2;
  kdf: { alg: 'PBKDF2'; hash: 'SHA-256'; iter: number; salt: string };
  updatedAt: string;
  parts: Record<string, Blob>;
  editors: Record<string, string[]>;
}
type Who = { admin: true } | { editorId: string };

export const MGMT_PATH = 'src/data/product-mgmt.enc.json';
const MAX_BYTES = 2_000_000;
const GH = 'https://api.github.com';
const KEY_RE = /^(meta|(equipment|products|custom):[A-Za-z0-9_.-]{1,80})$/;
const ID_RE = /^[a-z0-9]{6,32}$/;
const B64_RE = /^[A-Za-z0-9+/]+={0,2}$/;
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z$/;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
};
const json = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...CORS } });

// ── 수정 코드 ──
export async function codeFor(secret: string, editorId: string): Promise<string> {
  return `${editorId}-${(await hmac(secret, `lse-mgmt-editor:${editorId}`)).slice(0, 22)}`;
}
/** 맞으면 담당자 id, 아니면 null */
export async function checkCode(secret: string, code: string): Promise<string | null> {
  // 담당자 id 에는 '-' 가 없고 뒤의 서명(base64url)에는 '-' 가 들어갈 수 있음 → 첫 '-' 에서 자름
  code = code.trim();
  const i = code.indexOf('-');
  if (i < 0) return null;
  const id = code.slice(0, i);
  if (!ID_RE.test(id)) return null;
  return safeEqual(code, await codeFor(secret, id)) ? id : null;
}

// ── 검사 ──
const isBlob = (b: unknown): b is Blob =>
  !!b &&
  typeof b === 'object' &&
  typeof (b as Blob).iv === 'string' &&
  typeof (b as Blob).ct === 'string' &&
  B64_RE.test((b as Blob).iv) &&
  (b as Blob).iv.length <= 64 &&
  B64_RE.test((b as Blob).ct);

function checkEditors(e: unknown): Record<string, string[]> | string {
  if (!e || typeof e !== 'object' || Array.isArray(e)) return '담당자 표 형식이 잘못됐습니다';
  for (const [k, ids] of Object.entries(e)) {
    if (!KEY_RE.test(k) || k === 'meta') return `담당자 표의 항목 이름이 잘못됐습니다: ${k}`;
    if (!Array.isArray(ids) || !ids.every((x) => typeof x === 'string' && ID_RE.test(x))) return `담당자 표 형식이 잘못됐습니다: ${k}`;
  }
  return e as Record<string, string[]>;
}

export function checkFull(f: unknown): FileV2 | string {
  const x = f as FileV2;
  if (!x || typeof x !== 'object' || x.v !== 2) return '파일 형식이 잘못됐습니다';
  const k = x.kdf;
  if (!k || k.alg !== 'PBKDF2' || k.hash !== 'SHA-256' || typeof k.iter !== 'number' || k.iter < 100_000 || typeof k.salt !== 'string' || !B64_RE.test(k.salt))
    return '암호 설정이 잘못됐습니다';
  if (!x.parts || typeof x.parts !== 'object' || Array.isArray(x.parts)) return '파일 형식이 잘못됐습니다';
  // 조각마다 iv·ct 만 남겨 새로 만든다 — 조각 안에 평문 필드를 끼워 공개 저장소에 올리는 길을 막음 (검토 2026-12-09)
  const parts: Record<string, Blob> = {};
  for (const [key, b] of Object.entries(x.parts)) {
    if (!KEY_RE.test(key)) return `항목 이름이 잘못됐습니다: ${key}`;
    if (!isBlob(b)) return `암호문 형식이 잘못됐습니다: ${key}`;
    parts[key] = { iv: b.iv, ct: b.ct };
  }
  // 갱신 시각은 ISO 날짜만 (평문을 끼워 넣지 못하게, 검토 2026-12-09)
  if (x.updatedAt !== undefined && x.updatedAt !== '' && !(typeof x.updatedAt === 'string' && ISO_RE.test(x.updatedAt))) return '갱신 시각 형식이 잘못됐습니다';
  const ed = checkEditors(x.editors ?? {});
  if (typeof ed === 'string') return ed;
  return { v: 2, kdf: { alg: 'PBKDF2', hash: 'SHA-256', iter: k.iter, salt: k.salt }, updatedAt: String(x.updatedAt ?? ''), parts, editors: ed };
}

/** 지금 파일 + 조각 → 새 파일 (오류면 [상태, 문구]) */
export function applyPatch(cur: unknown, patch: unknown, who: Who, now: string): FileV2 | [number, string] {
  const c = cur ? checkFull(cur) : null;
  if (!c || typeof c === 'string') return [409, '담당·일정 파일이 아직 새 형식이 아닙니다 — 관리자가 먼저 한 번 사이트에 반영해야 합니다'];
  const p = patch as { salt?: unknown; parts?: unknown; editors?: unknown };
  if (!p || typeof p !== 'object' || !p.parts || typeof p.parts !== 'object' || Array.isArray(p.parts)) return [400, '고친 내용 형식이 잘못됐습니다'];
  if (p.salt !== c.kdf.salt) return [409, '그사이 열람 비밀번호가 바뀌었습니다 — 화면을 새로 고쳐 최신 내용으로 연 뒤 다시 고쳐 주세요'];
  const parts = { ...c.parts };
  const editors = { ...c.editors };
  for (const [key, b] of Object.entries(p.parts as Record<string, unknown>)) {
    if (!KEY_RE.test(key)) return [400, `항목 이름이 잘못됐습니다: ${key}`];
    if ('editorId' in who) {
      if (!(c.editors[key] ?? []).includes(who.editorId)) return [403, '맡지 않은 항목은 고칠 수 없습니다 — 관리자에게 담당 지정을 요청하세요'];
      if (b === null) return [403, '제품 담당자는 항목을 지울 수 없습니다'];
    }
    if (b === null) {
      delete parts[key];
      delete editors[key];
    } else if (isBlob(b)) parts[key] = b;
    else return [400, `암호문 형식이 잘못됐습니다: ${key}`];
  }
  let nextEditors = editors;
  if (p.editors !== undefined) {
    if ('editorId' in who) return [403, '제품 담당자는 담당 지정을 바꿀 수 없습니다'];
    const ed = checkEditors(p.editors);
    if (typeof ed === 'string') return [400, ed];
    nextEditors = Object.fromEntries(Object.entries(ed).filter(([k, ids]) => k in parts && ids.length));
  }
  return { ...c, updatedAt: now, parts, editors: nextEditors };
}

// ── GitHub (contents API — sha 로 동시 수정 막음) ──
const enc64 = (s: string) => {
  const u = new TextEncoder().encode(s);
  let out = '';
  for (let i = 0; i < u.length; i += 0x8000) out += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(out);
};
const dec64 = (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), (ch) => ch.charCodeAt(0)));

async function ghFetch(env: Env, path: string, init: RequestInit = {}) {
  return fetch(`${GH}/repos/${env.ADMIN_GH_REPO || 'moonkj/lse-product'}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${env.ADMIN_GH_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'LSE-ProductMap-Admin',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    },
  });
}

export async function readCurrent(env: Env): Promise<{ file: unknown; sha: string | null }> {
  const res = await ghFetch(env, `/contents/${MGMT_PATH}?ref=${env.ADMIN_GH_BRANCH || 'main'}`);
  if (res.status === 404) return { file: null, sha: null };
  if (!res.ok) throw new Error(`GitHub ${res.status} 읽기`);
  const b = (await res.json()) as { sha: string; content: string };
  return { file: JSON.parse(dec64(b.content)), sha: b.sha };
}

async function writeFile(
  env: Env,
  content: string,
  sha: string | null,
  message: string,
  author: string,
): Promise<{ ok: true; sha: string; url: string } | { ok: false; status: number }> {
  const res = await ghFetch(env, `/contents/${MGMT_PATH}`, {
    method: 'PUT',
    body: JSON.stringify({
      message,
      content: enc64(content),
      branch: env.ADMIN_GH_BRANCH || 'main',
      ...(sha ? { sha } : {}),
      author: { name: author, email: 'admin@lse-grid-map.invalid' },
    }),
  });
  if (!res.ok) return { ok: false, status: res.status };
  const b = (await res.json()) as { commit: { sha: string; html_url?: string } };
  return { ok: true, sha: b.commit.sha, url: b.commit.html_url || `https://github.com/${env.ADMIN_GH_REPO || 'moonkj/lse-product'}/commit/${b.commit.sha}` };
}

export async function onRequest(ctx: Ctx): Promise<Response> {
  const { request, env } = ctx;
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (!env.ADMIN_PASSWORD || !env.ADMIN_GH_TOKEN) return json({ error: '사이트 반영이 아직 설정되지 않았습니다 (관리자 비밀번호·GitHub 토큰 미등록)' }, 503);
  if (request.method === 'GET') {
    try {
      const { file } = await readCurrent(env);
      return json({ file }, 200);
    } catch (e) {
      return json({ error: `저장소를 읽지 못했습니다 — ${(e as Error).message}` }, 502);
    }
  }
  if (request.method !== 'POST') return json({ error: 'GET·POST 만 받습니다' }, 405);

  let body: { password?: unknown; token?: unknown; code?: unknown; full?: unknown; patch?: unknown; message?: unknown };
  try {
    body = await request.json();
  } catch {
    return json({ error: '요청 형식이 잘못됐습니다' }, 400);
  }
  if (await blocked(request, env)) return json({ error: BLOCKED_MSG }, 429);
  let who: Who | null = null;
  // { account: true } — 로그인한 계정으로 (2026-12-08): 3레벨 = 관리자, 2레벨 = 연결된 담당자 id 로 맡은 항목만
  if ((body as { account?: unknown }).account === true && authMode(env) === 'on') {
    const cur = await currentUser(env, request).catch(() => null);
    if (cur?.user.level === 3) who = { admin: true };
    else if (cur?.user.level === 2 && cur.user.editorId) who = { editorId: cur.user.editorId };
    else return json({ error: cur ? '이 계정에는 고칠 수 있는 과제가 연결돼 있지 않습니다 — 관리자에게 담당 연결을 요청하세요' : '로그인이 필요합니다' }, cur ? 403 : 401);
  } else if (await isAdmin(env, body, request)) who = { admin: true };
  else if (typeof body.code === 'string') {
    const id = await checkCode(codeKey(env), body.code);
    if (id) who = { editorId: id };
  }
  if (!who) {
    await noteFail(request, env);
    return json(
      { error: typeof body.code === 'string' ? '수정 코드가 맞지 않습니다' : '관리자 입장이 만료됐거나 비밀번호가 맞지 않습니다 — 관리자 화면에 다시 들어와 주세요' },
      401,
    );
  }
  if (body.full !== undefined && !('admin' in who)) return json({ error: '통째로 바꾸기는 관리자만 할 수 있습니다' }, 403);
  if (body.full === undefined && body.patch === undefined) return json({ error: '반영할 내용이 없습니다' }, 400);

  const note = typeof body.message === 'string' ? body.message.trim().slice(0, 200) : '';
  // 동시에 다른 사람이 올렸으면(sha 다름) 최신본을 다시 읽어 한 번 더 합침
  for (let attempt = 0; attempt < 3; attempt++) {
    let cur: { file: unknown; sha: string | null };
    try {
      cur = await readCurrent(env);
    } catch (e) {
      return json({ error: `저장소를 읽지 못했습니다 — ${(e as Error).message}` }, 502);
    }
    const now = new Date().toISOString();
    let next: FileV2;
    if (body.full !== undefined) {
      const f = checkFull(body.full);
      if (typeof f === 'string') return json({ error: f }, 400);
      next = { ...f, updatedAt: now };
    } else {
      const r = applyPatch(cur.file, body.patch, who, now);
      if (Array.isArray(r)) return json({ error: r[1] }, r[0]);
      next = r;
    }
    const content = JSON.stringify(next, null, 2) + '\n';
    if (new TextEncoder().encode(content).length > MAX_BYTES) return json({ error: '담당·일정 파일이 2MB를 넘습니다' }, 400);
    const n = body.full !== undefined ? Object.keys(next.parts).length : Object.keys((body.patch as { parts: object }).parts).length;
    const message =
      'admin' in who
        ? `관리자 화면에서 제품맵 수정: ${note || '담당·일정 갱신 (암호화)'}\n\n파일: product-mgmt.enc.json (${body.full !== undefined ? '전체' : `항목 ${n}개`})`
        : `담당·일정 갱신 — 제품 담당자 수정 (항목 ${n}개, 암호화)\n\n파일: product-mgmt.enc.json`;
    const w = await writeFile(env, content, cur.sha, message, 'admin' in who ? '제품맵 관리자' : '제품 담당자').catch(() => ({ ok: false as const, status: 0 }));
    if (w.ok) return json({ ok: true, sha: w.sha, url: w.url }, 200);
    if (w.status !== 409 && w.status !== 422) return json({ error: `저장소 반영 실패 — GitHub ${w.status || '연결 오류'}` }, 502);
  }
  return json({ error: '다른 사람이 동시에 반영하고 있습니다 — 잠시 뒤 다시 눌러 주세요' }, 409);
}
