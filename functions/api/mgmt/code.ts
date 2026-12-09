/**
 * Cloudflare Pages Function — POST /api/mgmt/code → 제품 담당자 '수정 코드' (담당자 id + 서명, 서버에 저장하지 않으므로 같은 담당자는 늘 같은 코드)
 *  - { token }(관리자 입장 표) 또는 { password } + { editorId } → { code }
 *  - { token } + { editorIds: [...] } → { codes: { id: code } } — 관리자 화면에 담당자별 코드를 늘 보여 줌 (2026-12-04 사용자: 한 번 받으면 사라져 안 보임)
 * 막으려면 관리자 화면에서 그 담당자를 지우고 반영 (코드는 맞아도 맡은 항목이 없어짐).
 */
import { BLOCKED_MSG, blocked, codeKey, isAdmin, noteFail } from '../admin/publish';
import type { AuthEnv } from '../../_lib/auth';
import { codeFor } from './publish';

interface Env extends AuthEnv {
  ADMIN_PASSWORD?: string;
  ADMIN_GH_TOKEN?: string;
}
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
};
const json = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...CORS } });
const ID_RE = /^[a-z0-9]{6,32}$/;

export async function onRequest({ request, env }: { request: Request; env: Env }): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (request.method !== 'POST') return json({ error: 'POST 만 받습니다' }, 405);
  if (!env.ADMIN_PASSWORD || !env.ADMIN_GH_TOKEN) return json({ error: '관리자 비밀번호·GitHub 토큰이 아직 설정되지 않았습니다' }, 503);
  let body: { password?: unknown; token?: unknown; editorId?: unknown; editorIds?: unknown };
  try {
    body = await request.json();
  } catch {
    return json({ error: '요청 형식이 잘못됐습니다' }, 400);
  }
  if (await blocked(request, env)) return json({ error: BLOCKED_MSG }, 429);
  if (!(await isAdmin(env, body, request))) {
    await noteFail(request, env);
    return json({ error: '관리자 입장이 만료됐거나 비밀번호가 맞지 않습니다 — 관리자 화면에 다시 들어와 주세요' }, 401);
  }
  if (Array.isArray(body.editorIds)) {
    const ids = body.editorIds.filter((x): x is string => typeof x === 'string' && ID_RE.test(x)).slice(0, 200);
    const codes: Record<string, string> = {};
    for (const id of ids) codes[id] = await codeFor(codeKey(env), id);
    return json({ codes }, 200);
  }
  if (typeof body.editorId !== 'string' || !ID_RE.test(body.editorId)) return json({ error: '담당자 id 가 잘못됐습니다' }, 400);
  return json({ code: await codeFor(codeKey(env), body.editorId) }, 200);
}
