/**
 * 전체 로그인 필수 (2026-12-08 사용자: "전원로그인 필수"). 모든 요청(화면·앱 파일·데이터·API)이 여기를 지난다.
 *  - 로그인 기능이 꺼져 있으면(AUTH_DB·SESSION_SECRET 둘 다 없음) 그대로 통과 — 예전과 같음.
 *  - 하나만 있으면 모두 막는다 (설정 실수로 열리지 않게).
 *  - 로그인 없이 열리는 곳: /auth/* (로그인 화면), /api/auth/* (스스로 확인), /counter-index.json (시장 뉴스 대시보드가 빌드 때 받는 공개 파일),
 *    /robots.txt, /favicon.ico
 *  - 화면 열기와 /api/* 는 D1 에서 세션·계정까지 확인, 그 밖의 정적 파일은 쿠키 서명·만료만 (빠르게).
 *  - 비밀번호를 바꿔야 하는 사람은 화면을 열면 비밀번호 바꾸기로, API 는 403.
 */
import { authMode, cookieSession, currentUser, jsonRes, redirectRes, type AuthEnv } from './_lib/auth';
import { htmlPage, messageBody, newNonce } from './_lib/pages';

interface Ctx {
  request: Request;
  env: AuthEnv;
  next: () => Promise<Response>;
  data: Record<string, unknown>;
}

const OPEN = [/^\/auth\//, /^\/api\/auth\//, /^\/counter-index\.json$/, /^\/robots\.txt$/, /^\/favicon\.ico$/];
export const isOpenPath = (p: string) => OPEN.some((re) => re.test(p));
export const isDocument = (request: Request) => {
  const dest = request.headers.get('Sec-Fetch-Dest');
  if (dest) return dest === 'document' || dest === 'iframe';
  return request.method === 'GET' && (request.headers.get('Accept') ?? '').includes('text/html');
};

function privatize(res: Response, doc: boolean): Response {
  const r = new Response(res.body, res);
  if (doc) r.headers.set('Cache-Control', 'private, no-cache');
  else {
    const cc = r.headers.get('Cache-Control');
    if (cc && /public/.test(cc)) r.headers.set('Cache-Control', cc.replace(/public/g, 'private'));
  }
  r.headers.append('Vary', 'Cookie');
  return r;
}

export async function onRequest(ctx: Ctx): Promise<Response> {
  const { request, env } = ctx;
  const mode = authMode(env);
  if (mode === 'off') return ctx.next();
  const url = new URL(request.url);
  if (isOpenPath(url.pathname)) return ctx.next();
  if (mode === 'broken') {
    return htmlPage('설정 확인 필요', messageBody('로그인 설정을 확인해 주세요', 'Cloudflare 에 AUTH_DB 와 SESSION_SECRET 가운데 하나만 있습니다.'), newNonce(), 503);
  }
  const doc = isDocument(request);
  const api = url.pathname.startsWith('/api/');
  const login = `/auth/login`;
  if (doc || api) {
    let cur;
    try {
      cur = await currentUser(env, request);
    } catch {
      return api ? jsonRes({ error: '계정 저장소에 연결하지 못했습니다' }, 503) : redirectRes(login, {}, 302);
    }
    if (!cur) return api ? jsonRes({ error: '로그인이 필요합니다' }, 401) : redirectRes(login, {}, 302);
    if (cur.user.mustChange) return api ? jsonRes({ error: '비밀번호를 먼저 바꿔 주세요' }, 403) : redirectRes('/auth/password', {}, 302);
    ctx.data.user = cur.user;
    return privatize(await ctx.next(), doc);
  }
  const cs = await cookieSession(env, request).catch(() => null);
  if (!cs) return new Response('로그인이 필요합니다', { status: 401, headers: { 'Cache-Control': 'no-store' } });
  return privatize(await ctx.next(), false);
}
