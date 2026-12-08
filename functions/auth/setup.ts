/**
 * /auth/setup — 첫 관리자(3레벨) 계정 만들기 · 관리자 계정을 잃었을 때 되살리기.
 * Cloudflare 비밀값 ADMIN_PASSWORD 를 아는 사람만 (예전 관리자 입장 비밀번호 = 비상용 열쇠). 틀리면 IP 잠금.
 */
import {
  authMode, cleanId, cleanName, clearFails, countUsers, createSession, createUser, endSessionsFor, getUser, ipKey, lockedReason, noteFail,
  passwordProblem, redirectRes, safeEqual, sameOrigin, setPassword, updateUser, type AuthEnv,
} from '../_lib/auth';
import { htmlPage, messageBody, newNonce, setupBody } from '../_lib/pages';
import { brokenPage } from './login';

interface Ctx { request: Request; env: AuthEnv }

const noKey = (nonce: string) =>
  htmlPage('설정 필요', messageBody('관리자 비밀번호가 없습니다', 'Cloudflare 에 ADMIN_PASSWORD 가 없어 관리자 계정을 만들 수 없습니다.'), nonce, 503);

export async function onRequestGet({ env }: Ctx): Promise<Response> {
  const nonce = newNonce();
  const mode = authMode(env);
  if (mode === 'off') return redirectRes('/');
  if (mode === 'broken') return brokenPage(nonce);
  if (!env.ADMIN_PASSWORD) return noKey(nonce);
  const first = (await countUsers(env.AUTH_DB!).catch(() => 1)) === 0;
  return htmlPage('관리자 계정', setupBody({ first }), nonce);
}

export async function onRequestPost({ request, env }: Ctx): Promise<Response> {
  const nonce = newNonce();
  const mode = authMode(env);
  if (mode === 'off') return redirectRes('/');
  if (mode === 'broken') return brokenPage(nonce);
  if (!env.ADMIN_PASSWORD) return noKey(nonce);
  const db = env.AUTH_DB!;
  let form: FormData | null = null;
  try {
    form = await request.formData();
  } catch {
    form = null;
  }
  const rawId = String(form?.get('id') ?? '').slice(0, 64);
  const name = cleanName(form?.get('name'));
  let first = false;
  try {
    first = (await countUsers(db)) === 0;
    const show = (status: number, error: string) => htmlPage('관리자 계정', setupBody({ first, error, id: rawId, name }), nonce, status);
    if (!sameOrigin(request)) return show(403, '다른 곳에서 보낸 요청이라 막았습니다.');
    const locked = await lockedReason(db, request, null);
    if (locked) return show(429, locked);
    if (!safeEqual(String(form?.get('admin_password') ?? ''), env.ADMIN_PASSWORD)) {
      await noteFail(db, ipKey(request));
      return show(401, '관리자 비밀번호가 맞지 않습니다.');
    }
    const id = cleanId(rawId);
    if (!id) return show(400, '아이디는 영문 소문자·숫자로 3~32자입니다 (. _ - 가능).');
    const pw = String(form?.get('password') ?? '');
    const bad = passwordProblem(pw, id);
    if (bad) return show(400, bad);
    if (pw !== String(form?.get('password2') ?? '')) return show(400, '새 비밀번호 두 칸이 서로 다릅니다.');
    const existing = await getUser(db, id);
    if (existing) {
      await updateUser(db, id, { level: 3, active: true, ...(name ? { name } : {}) });
      await setPassword(db, id, pw, false);
      await endSessionsFor(env, id);
    } else {
      await createUser(db, { id, name, level: 3, password: pw, mustChange: false });
    }
    await clearFails(db, ipKey(request));
    const s = await createSession(env, id);
    return redirectRes('/', { 'Set-Cookie': s.cookie });
  } catch {
    return htmlPage('관리자 계정', setupBody({ first, error: '계정 저장소에 연결하지 못했습니다. 잠시 뒤 다시 해 주세요.', id: rawId, name }), nonce, 503);
  }
}
