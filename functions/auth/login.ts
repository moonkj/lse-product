/**
 * /auth/login — 로그인 화면 (GET) · 로그인 (POST, 아이디 + 비밀번호). functions/_lib/auth.ts 참고.
 * GET: 자동 로그인 창구(SSO_HUB)가 있으면 먼저 그쪽에 "이미 로그인돼 있나"를 묻는다 (prompt=none → 표 또는 sso=none 으로 돌아옴).
 *      주소의 #/… 는 브라우저가 리다이렉트 내내 그대로 들고 다니므로 로그인 뒤 보던 화면으로 돌아간다.
 */
import {
  authMode, clearFails, countUsers, createSession, currentUser, getUserRow, hubOrigin, idKey, ipKey, lockedReason, noteFail, redirectRes,
  safeNext, sameOrigin, verifyPassword, cleanId, ID_MAX_FAILS, failCount, readCookie, type AuthEnv,
} from '../_lib/auth';
import { htmlPage, loginBody, messageBody, newNonce } from '../_lib/pages';

interface Ctx { request: Request; env: AuthEnv }
/**
 * 자동 로그인 창구로 보낸 직후라는 표시 (2분). 창구가 이 사이트를 등록하지 않았거나 멈춰 오류 화면이 나와도
 * '뒤로'로 돌아오면 다시 창구로 보내지 않고 이 사이트 로그인 화면을 보여 준다 (코드 리뷰 2026-12-09 — 오류 화면에 갇히던 문제).
 */
export const SSO_TRY_COOKIE = '__Host-lse_sso_try';
const SSO_TRY_MAX_AGE_S = 120;
// 없는 아이디도 비밀번호 확인과 같은 시간이 걸리게 (아이디가 있는지 알아내지 못하게)
const DUMMY = 'pbkdf2$100000$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

export const brokenPage = (nonce: string) =>
  htmlPage('설정 확인 필요', messageBody('로그인 설정을 확인해 주세요', 'Cloudflare 에 AUTH_DB(D1 연결)와 SESSION_SECRET(16자 이상) 가운데 하나만 있습니다. 둘 다 넣거나 둘 다 빼야 합니다.'), nonce, 503);

export async function onRequestGet({ request, env }: Ctx): Promise<Response> {
  const nonce = newNonce();
  const mode = authMode(env);
  if (mode === 'off') return redirectRes('/');
  if (mode === 'broken') return brokenPage(nonce);
  const url = new URL(request.url);
  const next = safeNext(url.searchParams.get('next'));
  try {
    const cur = await currentUser(env, request);
    if (cur) return redirectRes(cur.user.mustChange ? `/auth/password?next=${encodeURIComponent(next)}` : next);
    const hub = hubOrigin(env);
    if (hub && hub !== url.origin && url.searchParams.get('sso') !== 'none' && !readCookie(request, SSO_TRY_COOKIE)) {
      const ret = `${url.origin}/auth/sso`;
      return redirectRes(`${hub}/auth/bridge?prompt=none&return=${encodeURIComponent(ret)}&next=${encodeURIComponent(next)}`, {
        'Set-Cookie': `${SSO_TRY_COOKIE}=1; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${SSO_TRY_MAX_AGE_S}`,
      }, 302);
    }
    const setup = (await countUsers(env.AUTH_DB!)) === 0;
    const ok = url.searchParams.get('bye') ? '로그아웃했습니다.' : undefined;
    return htmlPage('로그인', loginBody({ next, setup, ok }), nonce);
  } catch {
    return htmlPage('로그인', loginBody({ next, error: '계정 저장소에 연결하지 못했습니다. 잠시 뒤 다시 해 주세요.' }), nonce, 503);
  }
}

export async function onRequestPost({ request, env }: Ctx): Promise<Response> {
  const nonce = newNonce();
  const mode = authMode(env);
  if (mode === 'off') return redirectRes('/');
  if (mode === 'broken') return brokenPage(nonce);
  let form: FormData | null = null;
  try {
    form = await request.formData();
  } catch {
    form = null;
  }
  const next = safeNext(form?.get('next'));
  const rawId = String(form?.get('id') ?? '').slice(0, 64);
  const show = (status: number, error: string) => htmlPage('로그인', loginBody({ next, id: rawId, error }), nonce, status);
  if (!sameOrigin(request)) return show(403, '다른 곳에서 보낸 요청이라 막았습니다. 이 화면에서 다시 로그인해 주세요.');
  const id = cleanId(rawId);
  const password = String(form?.get('password') ?? '');
  if (!id || !password) return show(400, '아이디와 비밀번호를 넣어 주세요.');
  const db = env.AUTH_DB!;
  try {
    const locked = await lockedReason(db, request, id);
    if (locked) return show(429, locked);
    const row = await getUserRow(db, id);
    const good = await verifyPassword(password, row?.pw ?? DUMMY);
    // 사용 중지 계정 + 맞는 비밀번호는 추측이 아니므로 실패로 세지 않음 (코드 리뷰 2026-12-09 — 다시 켜도 잠겨 있던 문제)
    if (row && good && !row.active) return show(403, '사용이 중지된 계정입니다. 관리자에게 문의하세요.');
    if (!row || !good || !row.active) {
      await noteFail(db, ipKey(request));
      await noteFail(db, idKey(id));
      const left = ID_MAX_FAILS - (await failCount(db, idKey(id)));
      return show(401, left > 0 ? `아이디나 비밀번호가 맞지 않습니다. ${left}번 더 틀리면 15분 동안 막힙니다.` : '여러 번 틀려 15분 동안 막았습니다.');
    }
    await clearFails(db, idKey(id));
    const s = await createSession(env, id);
    return redirectRes(row.mustChange ? `/auth/password?next=${encodeURIComponent(next)}` : next, { 'Set-Cookie': s.cookie });
  } catch {
    return show(503, '계정 저장소에 연결하지 못해 로그인을 막았습니다. 잠시 뒤 다시 해 주세요.');
  }
}
