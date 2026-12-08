/** GET /auth/sso?ticket=… — 두 사이트 자동 로그인의 "받는 쪽". 표를 확인하고(서명·받는 곳·60초·한 번만) 이 사이트 세션을 만든다. */
import { authMode, createSession, getUser, readTicket, redirectRes, safeNext, useTicketOnce, type AuthEnv } from '../_lib/auth';
import { brokenPage } from './login';
import { newNonce } from '../_lib/pages';

interface Ctx { request: Request; env: AuthEnv }

export async function onRequestGet({ request, env }: Ctx): Promise<Response> {
  const mode = authMode(env);
  if (mode === 'off') return redirectRes('/');
  if (mode === 'broken') return brokenPage(newNonce());
  const url = new URL(request.url);
  const next = safeNext(url.searchParams.get('next'));
  const toLogin = redirectRes(`/auth/login?sso=none&next=${encodeURIComponent(next)}`);
  const ticket = url.searchParams.get('ticket');
  if (!ticket) return toLogin;
  try {
    const t = await readTicket(env, ticket, url.origin);
    if (!t) return toLogin;
    if (!(await useTicketOnce(env.AUTH_DB!, t.jti, t.exp))) return toLogin;
    const user = await getUser(env.AUTH_DB!, t.uid);
    if (!user || !user.active) return toLogin;
    const s = await createSession(env, user.id);
    return redirectRes(user.mustChange ? `/auth/password?next=${encodeURIComponent(next)}` : next, { 'Set-Cookie': s.cookie });
  } catch {
    return toLogin;
  }
}
