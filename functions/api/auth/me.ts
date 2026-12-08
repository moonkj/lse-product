/**
 * GET /api/auth/me — 지금 로그인한 사람 (앱이 처음 뜰 때 한 번). 레벨로 화면을 나눈다.
 *  - { auth: false } : 로그인이 아직 꺼져 있음 (Cloudflare 설정 전) → 앱은 예전처럼 동작
 *  - { auth: true, user, view } : view = 사내 열람 비밀번호 — 2레벨(과제 담당) 이상에게만. 1레벨에는 절대 보내지 않는다.
 */
import { authMode, currentUser, hubOrigin, jsonRes, LEVEL_LABEL, type AuthEnv } from '../../_lib/auth';

interface Ctx { request: Request; env: AuthEnv }

export async function onRequestGet({ request, env }: Ctx): Promise<Response> {
  const mode = authMode(env);
  if (mode === 'off') return jsonRes({ auth: false });
  if (mode === 'broken') return jsonRes({ error: '로그인 설정이 덜 됐습니다 (AUTH_DB·SESSION_SECRET)' }, 503);
  let cur;
  try {
    cur = await currentUser(env, request);
  } catch {
    return jsonRes({ error: '계정 저장소에 연결하지 못했습니다' }, 503);
  }
  if (!cur) return jsonRes({ auth: true, error: '로그인이 필요합니다' }, 401);
  const u = cur.user;
  return jsonRes({
    auth: true,
    user: { id: u.id, name: u.name, level: u.level, levelLabel: LEVEL_LABEL[u.level], editorId: u.editorId, mustChange: u.mustChange },
    view: u.level >= 2 ? env.MGMT_VIEW_PASSWORD || null : null,
    hub: hubOrigin(env),
  });
}
