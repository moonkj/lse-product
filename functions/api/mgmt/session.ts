/**
 * Cloudflare Pages Function — POST /api/mgmt/session (2026-12-04 사용자: "관리자 화면 입장 비번 누르고 들어가면 담당·일정 탭 열기/사내 정보 열기/사이트 반영은
 * 그냥 되게, 제품 담당자는 수정 코드만")
 *  - { password } 관리자 입장 (ADMIN_PASSWORD) → { role: 'admin', token, exp, view }  token 은 12시간 동안 반영·코드 발급에 비밀번호 대신 씀
 *  - { token } 관리자 표 확인 → { role: 'admin', view }
 *  - { code } 제품 담당자 → { role: 'owner', editorId, view }
 *  view = 사내 열람 비밀번호(Pages Secret MGMT_VIEW_PASSWORD) — 담당·일정 암호 파일을 브라우저에서 풀 때 씀. 미등록이면 null (화면이 직접 물음).
 *  확인은 서버에서만 — 공개 저장소의 화면 코드에는 비밀번호도 해시도 두지 않는다.
 */
import { BLOCKED_MSG, blocked, checkToken, codeKey, makeToken, noteFail, safeEqual } from '../admin/publish';
import { checkCode } from './publish';

interface Env {
  ADMIN_PASSWORD?: string;
  ADMIN_GH_TOKEN?: string;
  MGMT_VIEW_PASSWORD?: string;
}
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
};
const json = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...CORS } });

export async function onRequest({ request, env }: { request: Request; env: Env }): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (request.method !== 'POST') return json({ error: 'POST 만 받습니다' }, 405);
  if (!env.ADMIN_PASSWORD || !env.ADMIN_GH_TOKEN) return json({ error: '관리자 비밀번호·GitHub 토큰이 아직 설정되지 않았습니다 (Cloudflare 등록 필요)' }, 503);
  let body: { password?: unknown; token?: unknown; code?: unknown };
  try {
    body = await request.json();
  } catch {
    return json({ error: '요청 형식이 잘못됐습니다' }, 400);
  }
  const view = env.MGMT_VIEW_PASSWORD || null;
  if (await blocked(request)) return json({ error: BLOCKED_MSG }, 429);
  if (typeof body.password === 'string') {
    if (safeEqual(body.password, env.ADMIN_PASSWORD)) return json({ role: 'admin', ...(await makeToken(env)), view }, 200);
    await noteFail(request);
    return json({ error: '비밀번호가 맞지 않습니다' }, 401);
  }
  if (body.token !== undefined) {
    if (await checkToken(env, body.token)) return json({ role: 'admin', view }, 200);
    return json({ error: '관리자 입장이 만료됐습니다 — 다시 들어와 주세요' }, 401);
  }
  if (typeof body.code === 'string') {
    const id = await checkCode(codeKey(env), body.code);
    if (id) return json({ role: 'owner', editorId: id, view }, 200);
    await noteFail(request);
    return json({ error: '수정 코드가 맞지 않습니다 — 관리자에게 받은 코드를 그대로 붙여 넣으세요' }, 401);
  }
  return json({ error: '비밀번호나 수정 코드가 없습니다' }, 400);
}
