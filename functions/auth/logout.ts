/** POST /auth/logout — 이 기기의 로그인만 끊는다. 돌아간 로그인 화면은 자동 로그인을 하지 않는다 (sso=none). */
import { authMode, clearCookie, cookieSession, endSession, redirectRes, sameOrigin, type AuthEnv } from '../_lib/auth';

interface Ctx { request: Request; env: AuthEnv }

export async function onRequestPost({ request, env }: Ctx): Promise<Response> {
  if (authMode(env) !== 'on') return redirectRes('/');
  if (!sameOrigin(request)) return new Response('다른 곳에서 보낸 요청이라 막았습니다', { status: 403 });
  const cs = await cookieSession(env, request);
  if (cs) await endSession(env, cs.sid).catch(() => undefined);
  return redirectRes('/auth/login?sso=none&bye=1', { 'Set-Cookie': clearCookie() });
}
export const onRequestGet = () => redirectRes('/');
