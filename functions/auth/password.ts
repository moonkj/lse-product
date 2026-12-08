/** /auth/password — 비밀번호 바꾸기. 첫 로그인·관리자 초기화 뒤에는 바꿔야만 들어갈 수 있다 (미들웨어가 이 화면으로 보냄). */
import {
  authMode, currentUser, endSessionsFor, getUserRow, idKey, lockedReason, noteFail, ipKey, passwordProblem, redirectRes, safeNext, sameOrigin,
  setPassword, verifyPassword, type AuthEnv,
} from '../_lib/auth';
import { htmlPage, newNonce, passwordBody } from '../_lib/pages';
import { brokenPage } from './login';

interface Ctx { request: Request; env: AuthEnv }

export async function onRequestGet({ request, env }: Ctx): Promise<Response> {
  const nonce = newNonce();
  const mode = authMode(env);
  if (mode === 'off') return redirectRes('/');
  if (mode === 'broken') return brokenPage(nonce);
  const next = safeNext(new URL(request.url).searchParams.get('next'));
  const cur = await currentUser(env, request).catch(() => null);
  if (!cur) return redirectRes(`/auth/login?next=${encodeURIComponent(next)}`);
  return htmlPage('비밀번호 바꾸기', passwordBody({ id: cur.user.id, forced: cur.user.mustChange, next }), nonce);
}

export async function onRequestPost({ request, env }: Ctx): Promise<Response> {
  const nonce = newNonce();
  const mode = authMode(env);
  if (mode === 'off') return redirectRes('/');
  if (mode === 'broken') return brokenPage(nonce);
  const cur = await currentUser(env, request).catch(() => null);
  if (!cur) return redirectRes('/auth/login');
  let form: FormData | null = null;
  try {
    form = await request.formData();
  } catch {
    form = null;
  }
  const next = safeNext(form?.get('next'));
  const show = (status: number, error: string) => htmlPage('비밀번호 바꾸기', passwordBody({ id: cur.user.id, forced: cur.user.mustChange, next, error }), nonce, status);
  if (!sameOrigin(request)) return show(403, '다른 곳에서 보낸 요청이라 막았습니다.');
  const current = String(form?.get('current') ?? '');
  const pw = String(form?.get('password') ?? '');
  const pw2 = String(form?.get('password2') ?? '');
  const db = env.AUTH_DB!;
  try {
    const locked = await lockedReason(db, request, cur.user.id);
    if (locked) return show(429, locked);
    const row = await getUserRow(db, cur.user.id);
    if (!row || !(await verifyPassword(current, row.pw))) {
      await noteFail(db, ipKey(request));
      await noteFail(db, idKey(cur.user.id));
      return show(401, '지금 비밀번호가 맞지 않습니다.');
    }
    const bad = passwordProblem(pw, cur.user.id);
    if (bad) return show(400, bad);
    if (pw !== pw2) return show(400, '새 비밀번호 두 칸이 서로 다릅니다.');
    if (pw === current) return show(400, '지금과 다른 비밀번호로 바꿔 주세요.');
    await setPassword(db, cur.user.id, pw, false);
    await endSessionsFor(env, cur.user.id, cur.sid);
    return redirectRes(next);
  } catch {
    return show(503, '계정 저장소에 연결하지 못했습니다. 잠시 뒤 다시 해 주세요.');
  }
}
