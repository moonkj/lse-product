/**
 * GET /auth/bridge?prompt=none&return=<다른 사이트>/auth/sso — 두 사이트 자동 로그인의 "내주는 쪽".
 * 여기서 로그인돼 있으면 60초짜리 1회용 표를 붙여 돌려보내고, 아니면 sso=none 으로 돌려보낸다 (여기서 로그인 화면을 띄우지 않음 —
 * 같은 계정 저장소를 쓰므로 그 사이트 로그인 화면에서 바로 로그인하면 된다).
 * return 은 SSO_PEERS 에 적은 사이트의 /auth/sso 만 (다른 곳으로 표를 보내지 않게).
 */
import { authMode, currentUser, makeTicket, peerOrigins, redirectRes, type AuthEnv } from '../_lib/auth';
import { htmlPage, messageBody, newNonce } from '../_lib/pages';

interface Ctx { request: Request; env: AuthEnv }

export async function onRequestGet({ request, env }: Ctx): Promise<Response> {
  const url = new URL(request.url);
  const ret = url.searchParams.get('return') ?? '';
  let target: URL | null = null;
  try {
    target = new URL(ret);
  } catch {
    target = null;
  }
  const allowed = !!target && target.pathname === '/auth/sso' && !target.search && peerOrigins(env).includes(target.origin);
  if (!allowed || !target) return htmlPage('잘못된 요청', messageBody('자동 로그인을 할 수 없는 주소입니다', '등록된 사이트에서만 자동 로그인을 요청할 수 있습니다.'), newNonce(), 400);
  const back = new URL(target.href);
  const next = url.searchParams.get('next');
  if (next) back.searchParams.set('next', next.slice(0, 500));
  if (authMode(env) === 'on') {
    const cur = await currentUser(env, request).catch(() => null);
    if (cur && !cur.user.mustChange) {
      back.searchParams.set('ticket', await makeTicket(env, cur.user.id, target.origin));
      return redirectRes(back.href, {}, 302);
    }
  }
  back.searchParams.set('sso', 'none');
  return redirectRes(back.href, {}, 302);
}
