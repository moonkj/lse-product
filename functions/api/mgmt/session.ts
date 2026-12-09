/**
 * Cloudflare Pages Function — POST /api/mgmt/session (2026-12-04 사용자: "관리자 화면 입장 비번 누르고 들어가면 담당·일정 탭 열기/사내 정보 열기/사이트 반영은
 * 그냥 되게, 제품 담당자는 수정 코드만")
 *  - { password } 관리자 입장 (ADMIN_PASSWORD) → { role: 'admin', token, exp, view }  token 은 12시간 동안 반영·코드 발급에 비밀번호 대신 씀
 *  - { token } 관리자 표 확인 → { role: 'admin', view }
 *  - { code } 제품 담당자 → { role: 'owner', editorId, view }
 *  view = 사내 열람 비밀번호(Pages Secret MGMT_VIEW_PASSWORD) — 담당·일정 암호 파일을 브라우저에서 풀 때 씀. 미등록이면 null (화면이 직접 물음).
 *  확인은 서버에서만 — 공개 저장소의 화면 코드에는 비밀번호도 해시도 두지 않는다.
 */
import { ACCOUNT_ONLY_MSG, BLOCKED_MSG, accountIsAdmin, blocked, checkToken, codeKey, makeToken, noteFail, safeEqual } from '../admin/publish';
import { checkCode } from './publish';
import { authMode, currentUser, type AuthEnv } from '../../_lib/auth';

interface Env extends AuthEnv {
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
  if (await blocked(request, env)) return json({ error: BLOCKED_MSG }, 429);
  const accountMode = authMode(env) === 'on';
  // { account: true } — 로그인한 계정의 레벨로 (2026-12-08): 3레벨 → 관리자, 2레벨 → 과제 담당(연결된 담당자 id), 1레벨 → 거부
  if ((body as { account?: unknown }).account === true) {
    if (authMode(env) !== 'on') return json({ error: '로그인 기능이 꺼져 있습니다' }, 400);
    const cur = await currentUser(env, request).catch(() => null);
    if (!cur) return json({ error: '로그인이 필요합니다' }, 401);
    if (cur.user.level >= 3) return json({ role: 'admin', ...(await makeToken(env)), view }, 200);
    if (cur.user.level === 2) return json({ role: 'owner', editorId: cur.user.editorId, view }, 200);
    return json({ error: '과제 정보는 과제 담당(2레벨) 이상만 볼 수 있습니다' }, 403);
  }
  if (typeof body.password === 'string') {
    // 로그인 기능이 켜져 있으면 예전 입장 비밀번호로 관리자가 되지 않음 — 레벨 체계를 건너뛰지 않게 (코드 리뷰 2026-12-09)
    if (accountMode) return json({ error: ACCOUNT_ONLY_MSG }, 403);
    if (safeEqual(body.password, env.ADMIN_PASSWORD)) return json({ role: 'admin', ...(await makeToken(env)), view }, 200);
    await noteFail(request, env);
    return json({ error: '비밀번호가 맞지 않습니다' }, 401);
  }
  if (body.token !== undefined) {
    // 로그인 기능이 켜져 있으면 표만으로는 안 되고 지금 3레벨 계정이어야 함 (낮추거나 멈춘 관리자의 표 무효)
    if ((await checkToken(env, body.token)) && (!accountMode || (await accountIsAdmin(env, request)))) return json({ role: 'admin', view }, 200);
    return json({ error: '관리자 입장이 만료됐습니다 — 다시 들어와 주세요' }, 401);
  }
  if (typeof body.code === 'string') {
    const id = await checkCode(codeKey(env), body.code);
    if (id) return json({ role: 'owner', editorId: id, view }, 200);
    await noteFail(request, env);
    return json({ error: '수정 코드가 맞지 않습니다 — 관리자에게 받은 코드를 그대로 붙여 넣으세요' }, 401);
  }
  return json({ error: '비밀번호나 수정 코드가 없습니다' }, 400);
}
