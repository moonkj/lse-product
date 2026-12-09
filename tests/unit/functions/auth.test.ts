// @vitest-environment node
/**
 * 로그인·레벨 권한 (2026-12-08) — functions/_lib/auth.ts, functions/auth/*, functions/api/auth/*, functions/_middleware.ts
 * D1 대신 Node 내장 SQLite(node:sqlite)로 같은 SQL 을 그대로 돌린다.
 */
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import {
  authMode, createUser, failCount, hashPassword, makeTicket, passwordProblem, readTicket, safeNext, verifyPassword, type AuthEnv, type D1Like,
} from '../../../functions/_lib/auth';
import * as login from '../../../functions/auth/login';
import * as setup from '../../../functions/auth/setup';
import * as password from '../../../functions/auth/password';
import * as logout from '../../../functions/auth/logout';
import * as bridge from '../../../functions/auth/bridge';
import * as sso from '../../../functions/auth/sso';
import * as me from '../../../functions/api/auth/me';
import * as users from '../../../functions/api/auth/users';
import * as mgmtSession from '../../../functions/api/mgmt/session';
import * as mgmtCode from '../../../functions/api/mgmt/code';
import * as adminPublish from '../../../functions/api/admin/publish';
import { onRequest as middleware, resetStaticSessionCache } from '../../../functions/_middleware';

function d1(): D1Like {
  const db = new DatabaseSync(':memory:');
  return {
    prepare(sql: string) {
      let args: unknown[] = [];
      const st = {
        bind(...v: unknown[]) {
          args = v;
          return st;
        },
        async first<T>() {
          return ((db.prepare(sql).get(...(args as never[])) as T) ?? null) as T | null;
        },
        async all<T>() {
          return { results: db.prepare(sql).all(...(args as never[])) as T[] };
        },
        async run() {
          db.prepare(sql).run(...(args as never[]));
          return {};
        },
      };
      return st;
    },
  };
}

const ORIGIN = 'https://lse-grid-map.pages.dev';
const SECRET = 'test-session-secret-0123456789';
const mkEnv = (over: Partial<AuthEnv> = {}): AuthEnv => ({
  AUTH_DB: d1(),
  SESSION_SECRET: SECRET,
  ADMIN_PASSWORD: 'break-glass-1',
  MGMT_VIEW_PASSWORD: 'view-pw',
  ...over,
});
const form = (path: string, fields: Record<string, string>, cookie?: string, origin = ORIGIN) =>
  new Request(ORIGIN + path, {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/x-www-form-urlencoded', ...(cookie ? { Cookie: cookie } : {}) },
    body: new URLSearchParams(fields).toString(),
  });
const get = (path: string, cookie?: string, headers: Record<string, string> = {}) =>
  new Request(ORIGIN + path, { headers: { ...(cookie ? { Cookie: cookie } : {}), ...headers } });
const postJson = (path: string, body: unknown, cookie?: string) =>
  new Request(ORIGIN + path, { method: 'POST', headers: { Origin: ORIGIN, 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, body: JSON.stringify(body) });
const cookieOf = (res: Response) => (res.headers.get('Set-Cookie') ?? '').split(';')[0];

async function loginAs(env: AuthEnv, id: string, pw: string): Promise<{ res: Response; cookie: string }> {
  const res = await login.onRequestPost({ request: form('/auth/login', { id, password: pw, next: '/' }), env });
  return { res, cookie: cookieOf(res) };
}
async function withUser(env: AuthEnv, id: string, level: 1 | 2 | 3, extra: { editorId?: string; mustChange?: boolean } = {}) {
  await createUser(env.AUTH_DB!, { id, name: id, level, password: 'Passw0rd!x', mustChange: extra.mustChange ?? false, editorId: extra.editorId ?? null });
  return (await loginAs(env, id, 'Passw0rd!x')).cookie;
}
const mw = (env: AuthEnv, request: Request) =>
  middleware({ request, env, data: {}, next: async () => new Response('APP', { headers: { 'Cache-Control': 'public, max-age=60' } }) });

describe('비밀번호·설정 판단', () => {
  it('PBKDF2 해시: 맞으면 true, 틀리면 false, 같은 비밀번호도 매번 다른 값', async () => {
    const h = await hashPassword('Abcdefg1');
    expect(h).toMatch(/^pbkdf2\$100000\$/);
    expect(await verifyPassword('Abcdefg1', h)).toBe(true);
    expect(await verifyPassword('Abcdefg2', h)).toBe(false);
    expect(await hashPassword('Abcdefg1')).not.toBe(h);
    expect(await verifyPassword('x', 'garbage')).toBe(false);
  });
  it('비밀번호 규칙: 8자·영문+숫자·아이디 포함 금지', () => {
    expect(passwordProblem('short1')).toMatch(/8자/);
    expect(passwordProblem('abcdefgh')).toMatch(/영문과 숫자/);
    expect(passwordProblem('kim12345abc', 'kim12')).toMatch(/아이디/);
    expect(passwordProblem('Abcdefg1')).toBeNull();
  });
  it('authMode: 둘 다 없으면 off, 둘 다 있으면 on, 하나만 있으면 broken', () => {
    expect(authMode({})).toBe('off');
    expect(authMode(mkEnv())).toBe('on');
    expect(authMode({ AUTH_DB: d1() })).toBe('broken');
    expect(authMode({ SESSION_SECRET: SECRET })).toBe('broken');
    expect(authMode({ AUTH_DB: d1(), SESSION_SECRET: 'short' })).toBe('broken');
  });
  it('safeNext: 사이트 안 경로·해시만, 다른 주소·/auth/ 는 / 로', () => {
    expect(safeNext('#/product/P01')).toBe('/#/product/P01');
    expect(safeNext('/?view=map')).toBe('/?view=map');
    expect(safeNext('https://evil.example')).toBe('/');
    expect(safeNext('//evil.example')).toBe('/');
    expect(safeNext('/\\evil')).toBe('/');
    expect(safeNext('/auth/logout')).toBe('/');
  });
});

describe('첫 관리자 만들기 · 로그인 · 비밀번호 바꾸기', () => {
  it('계정이 없으면 로그인 화면에 "처음 관리자 계정 만들기", ADMIN_PASSWORD 로 3레벨 계정을 만들고 바로 로그인', async () => {
    const env = mkEnv();
    const page = await login.onRequestGet({ request: get('/auth/login'), env });
    expect(await page.text()).toContain('/auth/setup');
    const bad = await setup.onRequestPost({ request: form('/auth/setup', { admin_password: 'nope', id: 'boss', password: 'Secret123', password2: 'Secret123' }), env });
    expect(bad.status).toBe(401);
    const ok = await setup.onRequestPost({ request: form('/auth/setup', { admin_password: 'break-glass-1', id: 'Boss', name: '관리자', password: 'Secret123', password2: 'Secret123' }), env });
    expect(ok.status).toBe(303);
    const cookie = cookieOf(ok);
    expect(cookie).toMatch(/^__Host-lse_s=/);
    expect(ok.headers.get('Set-Cookie')).toMatch(/HttpOnly; SameSite=Lax/);
    const m = await (await me.onRequestGet({ request: get('/api/auth/me', cookie), env })).json();
    expect(m.user).toMatchObject({ id: 'boss', level: 3, levelLabel: '관리자' });
    expect(m.view).toBe('view-pw');
    // 계정이 생기면 로그인 화면에 만들기 링크가 없어짐
    expect(await (await login.onRequestGet({ request: get('/auth/login'), env })).text()).not.toContain('/auth/setup');
  });

  it('다른 사이트에서 보낸 로그인 POST 는 막는다', async () => {
    const env = mkEnv();
    await createUser(env.AUTH_DB!, { id: 'kim', name: '', level: 1, password: 'Passw0rd!x', mustChange: false });
    const res = await login.onRequestPost({ request: form('/auth/login', { id: 'kim', password: 'Passw0rd!x' }, undefined, 'https://evil.example'), env });
    expect(res.status).toBe(403);
    expect(res.headers.get('Set-Cookie')).toBeNull();
  });

  it('틀린 비밀번호 5번이면 그 아이디는 맞는 비밀번호로도 15분 막힘', async () => {
    const env = mkEnv();
    await createUser(env.AUTH_DB!, { id: 'kim', name: '', level: 1, password: 'Passw0rd!x', mustChange: false });
    for (let i = 0; i < 5; i++) expect((await loginAs(env, 'kim', 'wrong-pass1')).res.status).toBe(401);
    const r = await loginAs(env, 'kim', 'Passw0rd!x');
    expect(r.res.status).toBe(429);
    expect(r.cookie).toBe('');
  });

  it('없는 아이디도 같은 문구 (아이디가 있는지 알 수 없게), 사용 중지 계정은 로그인 불가', async () => {
    const env = mkEnv();
    const r = await loginAs(env, 'ghost', 'Passw0rd!x');
    expect(r.res.status).toBe(401);
    expect(await r.res.text()).toContain('아이디나 비밀번호가 맞지 않습니다');
    await createUser(env.AUTH_DB!, { id: 'off1', name: '', level: 1, password: 'Passw0rd!x', mustChange: false });
    await env.AUTH_DB!.prepare('UPDATE users SET active = 0 WHERE id = ?').bind('off1').run();
    expect((await loginAs(env, 'off1', 'Passw0rd!x')).res.status).toBe(403);
  });

  it('관리자가 만든 계정은 첫 로그인 때 비밀번호 바꾸기로 → 바꾸기 전엔 화면·API 막힘 → 바꾸면 들어감', async () => {
    const env = mkEnv();
    await createUser(env.AUTH_DB!, { id: 'lee', name: '', level: 2, password: 'Temp1234x', mustChange: true });
    const { res, cookie } = await loginAs(env, 'lee', 'Temp1234x');
    expect(res.headers.get('Location')).toMatch(/^\/auth\/password/);
    expect((await mw(env, get('/', cookie, { 'Sec-Fetch-Dest': 'document' }))).headers.get('Location')).toBe('/auth/password');
    expect((await mw(env, get('/api/supply', cookie))).status).toBe(403);
    const same = await password.onRequestPost({ request: form('/auth/password', { current: 'Temp1234x', password: 'Temp1234x', password2: 'Temp1234x' }, cookie), env });
    expect(same.status).toBe(400);
    const ok = await password.onRequestPost({ request: form('/auth/password', { current: 'Temp1234x', password: 'NewPass99', password2: 'NewPass99', next: '#/gap' }, cookie), env });
    expect(ok.status).toBe(303);
    expect(ok.headers.get('Location')).toBe('/#/gap');
    expect(await (await mw(env, get('/', cookie, { 'Sec-Fetch-Dest': 'document' }))).text()).toBe('APP');
  });

  it('로그아웃하면 그 세션은 더는 통하지 않고, 로그인 화면은 자동 로그인을 하지 않음(sso=none)', async () => {
    const env = mkEnv();
    const cookie = await withUser(env, 'park', 1);
    const out = await logout.onRequestPost({ request: form('/auth/logout', {}, cookie), env });
    expect(out.headers.get('Location')).toContain('sso=none');
    expect(out.headers.get('Set-Cookie')).toMatch(/Max-Age=0/);
    expect((await me.onRequestGet({ request: get('/api/auth/me', cookie), env })).status).toBe(401);
  });
});

describe('전체 로그인 필수 (미들웨어)', () => {
  it('로그인 기능이 꺼져 있으면(설정 전) 그대로 통과', async () => {
    const res = await mw({}, get('/', undefined, { 'Sec-Fetch-Dest': 'document' }));
    expect(await res.text()).toBe('APP');
  });
  it('설정이 반만 되어 있으면 모두 막음 (fail-closed)', async () => {
    expect((await mw({ SESSION_SECRET: SECRET }, get('/assets/app.js'))).status).toBe(503);
  });
  it('로그인 없이: 화면 → 로그인 화면으로, API → 401, 앱 파일 → 401, 로그인 화면·공개 사전 파일은 열림', async () => {
    const env = mkEnv();
    const doc = await mw(env, get('/', undefined, { 'Sec-Fetch-Dest': 'document' }));
    expect(doc.status).toBe(302);
    expect(doc.headers.get('Location')).toBe('/auth/login');
    expect((await mw(env, get('/api/supply'))).status).toBe(401);
    expect((await mw(env, get('/assets/index-abc.js'))).status).toBe(401);
    expect(await (await mw(env, get('/auth/login'))).text()).toBe('APP');
    expect(await (await mw(env, get('/counter-index.json'))).text()).toBe('APP');
  });
  it('위조·만료 쿠키는 통하지 않음, 로그인하면 통과 + 캐시는 private', async () => {
    const env = mkEnv();
    const cookie = await withUser(env, 'choi', 1);
    const res = await mw(env, get('/assets/index-abc.js', cookie));
    expect(await res.text()).toBe('APP');
    expect(res.headers.get('Cache-Control')).toBe('private, max-age=60');
    const [name, value] = cookie.split('=');
    const [sid, exp, sig] = value.split('.');
    expect((await mw(env, get('/assets/x.js', `${name}=${sid}.${Number(exp) + 1000}.${sig}`))).status).toBe(401);
    expect((await mw(env, get('/assets/x.js', `${name}=${sid}.${exp}.AAAA${sig.slice(4)}`))).status).toBe(401);
    // 다른 비밀값으로 서명된 쿠키
    expect((await mw(mkEnv({ SESSION_SECRET: 'another-secret-abcdefghijk' }), get('/assets/x.js', cookie))).status).toBe(401);
  });
  it('사용 중지된 계정은 쿠키가 남아 있어도 화면·API 가 막힘', async () => {
    const env = mkEnv();
    const cookie = await withUser(env, 'jung', 1);
    await env.AUTH_DB!.prepare('UPDATE users SET active = 0 WHERE id = ?').bind('jung').run();
    expect((await mw(env, get('/', cookie, { 'Sec-Fetch-Dest': 'document' }))).status).toBe(302);
    expect((await mw(env, get('/api/article', cookie))).status).toBe(401);
  });
});

describe('레벨 권한', () => {
  it('1레벨은 사내 열람 비밀번호를 받지 못하고, 과제 정보 입장도 거부', async () => {
    const env = mkEnv();
    const cookie = await withUser(env, 'user1', 1);
    const m = await (await me.onRequestGet({ request: get('/api/auth/me', cookie), env })).json();
    expect(m.user.level).toBe(1);
    expect(m.view).toBeNull();
    const s = await mgmtSession.onRequest({ request: postJson('/api/mgmt/session', { account: true }, cookie), env: { ...env, ADMIN_GH_TOKEN: 'gh' } });
    expect(s.status).toBe(403);
  });
  it('2레벨(과제 담당)은 열람 비밀번호 + 연결된 담당자 id 로 담당자 입장', async () => {
    const env = mkEnv();
    const cookie = await withUser(env, 'owner2', 2, { editorId: 'abc123def' });
    const m = await (await me.onRequestGet({ request: get('/api/auth/me', cookie), env })).json();
    expect(m.view).toBe('view-pw');
    expect(m.user.editorId).toBe('abc123def');
    const s = await (await mgmtSession.onRequest({ request: postJson('/api/mgmt/session', { account: true }, cookie), env: { ...env, ADMIN_GH_TOKEN: 'gh' } })).json();
    expect(s).toMatchObject({ role: 'owner', editorId: 'abc123def', view: 'view-pw' });
  });
  it('3레벨은 관리자 표(token)까지', async () => {
    const env = mkEnv();
    const cookie = await withUser(env, 'admin3', 3);
    const s = await (await mgmtSession.onRequest({ request: postJson('/api/mgmt/session', { account: true }, cookie), env: { ...env, ADMIN_GH_TOKEN: 'gh' } })).json();
    expect(s.role).toBe('admin');
    expect(typeof s.token).toBe('string');
  });
});

describe('사용자 관리 (3레벨만)', () => {
  it('2레벨은 목록도 못 봄 (403), 로그인 안 하면 401', async () => {
    const env = mkEnv();
    const c2 = await withUser(env, 'owner2', 2);
    expect((await users.onRequestGet({ request: get('/api/auth/users', c2), env })).status).toBe(403);
    expect((await users.onRequestGet({ request: get('/api/auth/users'), env })).status).toBe(401);
  });
  it('관리자: 만들기(첫 로그인 때 바꾸기) · 레벨 변경(그 사람 로그인 끊김) · 초기화 · 지우기, 응답에 비밀번호 해시 없음', async () => {
    const env = mkEnv();
    const ca = await withUser(env, 'admin3', 3);
    const created = await users.onRequestPost({ request: postJson('/api/auth/users', { action: 'create', id: 'new.user', name: '새사람', level: 1, password: 'Temp1234x' }, ca), env });
    const cj = await created.json();
    expect(cj.user).toMatchObject({ id: 'new.user', level: 1, mustChange: true });
    expect(JSON.stringify(cj)).not.toMatch(/pbkdf2/);
    expect((await users.onRequestPost({ request: postJson('/api/auth/users', { action: 'create', id: 'new.user', level: 1, password: 'Temp1234x' }, ca), env })).status).toBe(409);
    expect((await users.onRequestPost({ request: postJson('/api/auth/users', { action: 'create', id: 'weak', level: 1, password: 'abc' }, ca), env })).status).toBe(400);

    // 그 사람이 로그인한 뒤 레벨을 올리면 로그인이 끊김 (새 레벨로 다시 로그인)
    await env.AUTH_DB!.prepare('UPDATE users SET must_change = 0 WHERE id = ?').bind('new.user').run();
    const cu = (await loginAs(env, 'new.user', 'Temp1234x')).cookie;
    const up = await (await users.onRequestPost({ request: postJson('/api/auth/users', { action: 'update', id: 'new.user', level: 2, editorId: 'abc123def' }, ca), env })).json();
    expect(up.user).toMatchObject({ level: 2, editorId: 'abc123def' });
    expect((await me.onRequestGet({ request: get('/api/auth/me', cu), env })).status).toBe(401);

    const reset = await (await users.onRequestPost({ request: postJson('/api/auth/users', { action: 'reset', id: 'new.user', password: 'Reset1234' }, ca), env })).json();
    expect(reset.user.mustChange).toBe(true);
    expect((await loginAs(env, 'new.user', 'Temp1234x')).res.status).toBe(401);

    const list = await (await users.onRequestGet({ request: get('/api/auth/users', ca), env })).json();
    expect(list.users.map((u: { id: string }) => u.id)).toEqual(['admin3', 'new.user']);
    expect(JSON.stringify(list)).not.toMatch(/pbkdf2/);
    expect((await users.onRequestPost({ request: postJson('/api/auth/users', { action: 'delete', id: 'new.user' }, ca), env })).status).toBe(200);
  });
  it('자기 계정을 낮추기·멈추기·지우기 금지, 마지막 관리자 보호', async () => {
    const env = mkEnv();
    const ca = await withUser(env, 'admin3', 3);
    expect((await users.onRequestPost({ request: postJson('/api/auth/users', { action: 'update', id: 'admin3', level: 1 }, ca), env })).status).toBe(400);
    expect((await users.onRequestPost({ request: postJson('/api/auth/users', { action: 'update', id: 'admin3', active: false }, ca), env })).status).toBe(400);
    expect((await users.onRequestPost({ request: postJson('/api/auth/users', { action: 'delete', id: 'admin3' }, ca), env })).status).toBe(400);
  });
  it('다른 사이트에서 보낸 사용자 관리 POST 는 막음', async () => {
    const env = mkEnv();
    const ca = await withUser(env, 'admin3', 3);
    const req = new Request(ORIGIN + '/api/auth/users', {
      method: 'POST',
      headers: { Origin: 'https://evil.example', 'Content-Type': 'application/json', Cookie: ca },
      body: JSON.stringify({ action: 'create', id: 'x1x', level: 3, password: 'Temp1234x' }),
    });
    expect((await users.onRequestPost({ request: req, env })).status).toBe(403);
  });
});

describe('두 사이트 자동 로그인 (lse-market-news ↔ 제품맵)', () => {
  const NEWS = 'https://lse-market-news.pages.dev';
  // 두 사이트가 같은 D1·같은 SESSION_SECRET 을 씀
  const pair = () => {
    const db = d1();
    const news: AuthEnv = { AUTH_DB: db, SESSION_SECRET: SECRET, SSO_PEERS: ORIGIN };
    const map: AuthEnv = { AUTH_DB: db, SESSION_SECRET: SECRET, SSO_HUB: NEWS, MGMT_VIEW_PASSWORD: 'view-pw' };
    return { db, news, map };
  };
  const newsReq = (path: string, cookie?: string) => new Request(NEWS + path, { headers: cookie ? { Cookie: cookie } : {} });

  it('제품맵 로그인 화면은 먼저 시장 뉴스에 묻는다 (prompt=none), sso=none 이면 이 사이트 로그인 화면', async () => {
    const { map } = pair();
    const r = await login.onRequestGet({ request: get('/auth/login'), env: map });
    expect(r.status).toBe(302);
    expect(r.headers.get('Location')).toBe(`${NEWS}/auth/bridge?prompt=none&return=${encodeURIComponent(ORIGIN + '/auth/sso')}&next=%2F`);
    const local = await login.onRequestGet({ request: get('/auth/login?sso=none'), env: map });
    expect(local.status).toBe(200);
  });

  it('시장 뉴스에 로그인돼 있으면 표를 받아 제품맵에 같은 아이디·레벨로 자동 로그인 (표는 한 번만)', async () => {
    const { db, news, map } = pair();
    await createUser(db, { id: 'kim', name: '김', level: 2, password: 'Passw0rd!x', mustChange: false, editorId: 'abc123def' });
    const newsLogin = await login.onRequestPost({
      request: new Request(NEWS + '/auth/login', { method: 'POST', headers: { Origin: NEWS, 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'id=kim&password=Passw0rd!x' }),
      env: news,
    });
    const newsCookie = cookieOf(newsLogin);
    const b = await bridge.onRequestGet({ request: newsReq(`/auth/bridge?prompt=none&return=${encodeURIComponent(ORIGIN + '/auth/sso')}&next=%2F`, newsCookie), env: news });
    const back = new URL(b.headers.get('Location')!);
    expect(back.origin + back.pathname).toBe(ORIGIN + '/auth/sso');
    const ticket = back.searchParams.get('ticket');
    expect(ticket).toBeTruthy();
    const s = await sso.onRequestGet({ request: get(back.pathname + back.search), env: map });
    expect(s.status).toBe(303);
    const mapCookie = cookieOf(s);
    const m = await (await me.onRequestGet({ request: get('/api/auth/me', mapCookie), env: map })).json();
    expect(m.user).toMatchObject({ id: 'kim', level: 2 });
    // 같은 표를 다시 쓰면 로그인 화면으로
    const again = await sso.onRequestGet({ request: get(back.pathname + back.search), env: map });
    expect(again.headers.get('Location')).toContain('/auth/login?sso=none');
    expect(again.headers.get('Set-Cookie')).toBeNull();
  });

  it('시장 뉴스에 로그인 안 돼 있으면 sso=none 으로 돌아와 이 사이트 로그인 화면', async () => {
    const { news, map } = pair();
    const b = await bridge.onRequestGet({ request: newsReq(`/auth/bridge?prompt=none&return=${encodeURIComponent(ORIGIN + '/auth/sso')}`), env: news });
    const back = new URL(b.headers.get('Location')!);
    expect(back.searchParams.get('sso')).toBe('none');
    const s = await sso.onRequestGet({ request: get(back.pathname + back.search), env: map });
    expect(s.headers.get('Location')).toContain('/auth/login?sso=none');
  });

  it('등록 안 된 주소로는 표를 보내지 않음, 다른 사이트용 표·변조 표·만료 표는 거부', async () => {
    const { news, map } = pair();
    const evil = await bridge.onRequestGet({ request: newsReq(`/auth/bridge?return=${encodeURIComponent('https://evil.example/auth/sso')}`), env: news });
    expect(evil.status).toBe(400);
    const now = Date.now();
    const t = await makeTicket(map, 'kim', 'https://other.pages.dev', now);
    expect(await readTicket(map, t, ORIGIN, now)).toBeNull();
    const good = await makeTicket(map, 'kim', ORIGIN, now);
    expect(await readTicket(map, good, ORIGIN, now)).toMatchObject({ uid: 'kim' });
    expect(await readTicket(map, good, ORIGIN, now + 61_000)).toBeNull();
    expect(await readTicket(map, 'x' + good, ORIGIN, now)).toBeNull();
    expect(await readTicket({ ...map, SESSION_SECRET: 'different-secret-123456' }, good, ORIGIN, now)).toBeNull();
  });
});

describe('보안 보강 (코드 리뷰 2026-12-09)', () => {
  const gh = (env: AuthEnv) => ({ ...env, ADMIN_GH_TOKEN: 'gh-token' });
  const postIp = (path: string, body: unknown, cookie?: string, ip = '203.0.113.7') =>
    new Request(ORIGIN + path, {
      method: 'POST',
      headers: { Origin: ORIGIN, 'Content-Type': 'application/json', 'CF-Connecting-IP': ip, ...(cookie ? { Cookie: cookie } : {}) },
      body: JSON.stringify(body),
    });

  it('로그인이 켜져 있으면 예전 입장 비밀번호로는 관리자가 되지 않음 (1레벨이 알아도)', async () => {
    const env = gh(mkEnv());
    const cookie = await withUser(env, 'plain1', 1);
    const s = await mgmtSession.onRequest({ request: postIp('/api/mgmt/session', { password: 'break-glass-1' }, cookie), env });
    expect(s.status).toBe(403);
    expect((await s.json()).token).toBeUndefined();
    const c = await mgmtCode.onRequest({ request: postIp('/api/mgmt/code', { password: 'break-glass-1', editorId: 'abc123def' }, cookie), env });
    expect(c.status).toBe(401);
    const p = await adminPublish.onRequest({ request: postIp('/api/admin/publish', { password: 'break-glass-1', files: { 'specs.json': '{}' } }, cookie), env });
    expect(p.status).toBe(403);
  });

  it('관리자 표는 지금 3레벨 계정일 때만 — 낮추면 바로 무효', async () => {
    const env = gh(mkEnv());
    const cookie = await withUser(env, 'boss3', 3);
    const { token } = await (await mgmtSession.onRequest({ request: postIp('/api/mgmt/session', { account: true }, cookie), env })).json();
    expect((await mgmtSession.onRequest({ request: postIp('/api/mgmt/session', { token }, cookie), env })).status).toBe(200);
    expect((await mgmtCode.onRequest({ request: postIp('/api/mgmt/code', { token, editorId: 'abc123def' }, cookie), env })).status).toBe(200);
    // 다른 1레벨 계정이 표를 손에 넣어도 안 됨
    const other = await withUser(env, 'plain2', 1);
    expect((await mgmtCode.onRequest({ request: postIp('/api/mgmt/code', { token, editorId: 'abc123def' }, other), env })).status).toBe(401);
    // 낮추면 (세션이 남아 있다고 해도) 같은 표가 통하지 않음
    await env.AUTH_DB!.prepare('UPDATE users SET level = 1 WHERE id = ?').bind('boss3').run();
    expect((await mgmtSession.onRequest({ request: postIp('/api/mgmt/session', { token }, cookie), env })).status).toBe(401);
    expect((await mgmtCode.onRequest({ request: postIp('/api/mgmt/code', { token, editorId: 'abc123def' }, cookie), env })).status).toBe(401);
  });

  it('틀린 수정 코드·표는 D1 에 세어 같은 IP 10번이면 막힘 (캐시가 없어도)', async () => {
    const env = gh(mkEnv());
    const cookie = await withUser(env, 'guess1', 1);
    for (let i = 0; i < 10; i++) {
      const r = await mgmtSession.onRequest({ request: postIp('/api/mgmt/session', { code: `abc123def-wrong${i}` }, cookie), env });
      expect(r.status).toBe(401);
    }
    expect((await mgmtSession.onRequest({ request: postIp('/api/mgmt/session', { code: 'abc123def-x' }, cookie), env })).status).toBe(429);
    // 다른 IP 는 영향 없음
    expect((await mgmtSession.onRequest({ request: postIp('/api/mgmt/session', { code: 'abc123def-x' }, cookie, '198.51.100.9'), env })).status).toBe(401);
  }, 30_000);

  it('정적 파일도 D1 로 확인 — 사용 중지·로그아웃하면 (기억 시간이 지난 뒤) 쿠키가 있어도 막힘', async () => {
    resetStaticSessionCache();
    const env = mkEnv();
    const cookie = await withUser(env, 'stat1', 1);
    expect(await (await mw(env, get('/assets/load-abc.js', cookie))).text()).toBe('APP');
    await env.AUTH_DB!.prepare('UPDATE users SET active = 0 WHERE id = ?').bind('stat1').run();
    resetStaticSessionCache(); // 60초 기억이 지난 것과 같음
    expect((await mw(env, get('/assets/load-abc.js', cookie))).status).toBe(401);
    const cookie2 = await withUser(env, 'stat2', 1);
    await logout.onRequestPost({ request: form('/auth/logout', {}, cookie2), env });
    resetStaticSessionCache();
    expect((await mw(env, get('/assets/load-abc.js', cookie2))).status).toBe(401);
  });
});

describe('사용 중지 계정·자동 로그인 막힘 (코드 리뷰 2026-12-09)', () => {
  const loginIp = (env: AuthEnv, id: string, pw: string, ip = '203.0.113.50') =>
    login.onRequestPost({
      request: new Request(ORIGIN + '/auth/login', {
        method: 'POST',
        headers: { Origin: ORIGIN, 'Content-Type': 'application/x-www-form-urlencoded', 'CF-Connecting-IP': ip },
        body: new URLSearchParams({ id, password: pw, next: '/' }).toString(),
      }),
      env,
    });

  it('중지 계정이 맞는 비밀번호를 여러 번 넣어도 아이디·IP 실패로 세지 않음, 문구 그대로, 쿠키 없음', async () => {
    const env = mkEnv();
    await createUser(env.AUTH_DB!, { id: 'off2', name: '', level: 1, password: 'Passw0rd!x', mustChange: false });
    await createUser(env.AUTH_DB!, { id: 'on2', name: '', level: 1, password: 'Passw0rd!x', mustChange: false });
    await env.AUTH_DB!.prepare('UPDATE users SET active = 0 WHERE id = ?').bind('off2').run();
    for (let i = 0; i < 21; i++) {
      const r = await loginIp(env, 'off2', 'Passw0rd!x');
      expect(r.status).toBe(403);
      const t = await r.text();
      expect(t).toContain('사용이 중지된 계정입니다. 관리자에게 문의하세요.');
      expect(t).not.toContain('번 더 틀리면');
      expect(r.headers.get('Set-Cookie')).toBeNull();
    }
    expect(await failCount(env.AUTH_DB!, 'id:off2')).toBe(0);
    // 같은 IP 의 다른 정상 계정은 막히지 않음
    expect((await loginIp(env, 'on2', 'Passw0rd!x')).status).toBe(303); // 로그인 성공은 303 (redirectRes 기본)
    // 다시 켜면 바로 로그인
    await env.AUTH_DB!.prepare('UPDATE users SET active = 1 WHERE id = ?').bind('off2').run();
    const back = await loginIp(env, 'off2', 'Passw0rd!x');
    expect(back.status).toBe(303);
    expect(back.headers.get('Set-Cookie')).toMatch(/__Host-lse_s=/);
  }, 60_000);

  it('중지 계정이라도 틀린 비밀번호는 계속 세어 5번 뒤 막힘', async () => {
    const env = mkEnv();
    await createUser(env.AUTH_DB!, { id: 'off3', name: '', level: 1, password: 'Passw0rd!x', mustChange: false });
    await env.AUTH_DB!.prepare('UPDATE users SET active = 0 WHERE id = ?').bind('off3').run();
    for (let i = 0; i < 5; i++) expect((await loginIp(env, 'off3', 'wrong-pass1')).status).toBe(401);
    expect((await loginIp(env, 'off3', 'Passw0rd!x')).status).toBe(429);
  }, 60_000);

  describe('자동 로그인 허브가 이 사이트를 거부해도 갇히지 않음', () => {
    const NEWS = 'https://lse-market-news.pages.dev';
    const mapEnv = (): AuthEnv => ({ AUTH_DB: d1(), SESSION_SECRET: SECRET, SSO_HUB: NEWS });

    it('허브로 보낼 때 짧은 표시 쿠키를 남기고, 그 쿠키로 다시 오면 허브로 또 보내지 않고 이 사이트 로그인 화면', async () => {
      const env = mapEnv();
      const first = await login.onRequestGet({ request: get('/auth/login'), env });
      expect(first.status).toBe(302);
      expect(first.headers.get('Location')).toContain(`${NEWS}/auth/bridge`);
      const sc = first.headers.get('Set-Cookie') ?? '';
      expect(sc).toMatch(/^__Host-lse_sso_try=1;/);
      expect(sc).toMatch(/Max-Age=(\d+)/);
      const age = Number(sc.match(/Max-Age=(\d+)/)![1]);
      expect(age).toBeGreaterThan(0);
      expect(age).toBeLessThanOrEqual(300);
      expect(sc).toMatch(/Secure/);
      expect(sc).toMatch(/HttpOnly/);
      expect(sc).toMatch(/SameSite=Lax/); // Strict 면 허브 화면에서 '뒤로' 때 쿠키가 안 실려 다시 갇힘
      expect(sc).toMatch(/Path=\//);
      // 허브 오류 화면에서 '뒤로' → 같은 주소로 다시 와도 로그인 화면
      const again = await login.onRequestGet({ request: get('/auth/login', '__Host-lse_sso_try=1'), env });
      expect(again.status).toBe(200);
      expect(await again.text()).toContain('name="password"');
      // 다른 쿠키와 같이 와도 마찬가지
      expect((await login.onRequestGet({ request: get('/auth/login', 'a=b; __Host-lse_sso_try=1'), env })).status).toBe(200);
      // 쿠키 이름이 비슷한 다른 값은 해당 없음
      expect((await login.onRequestGet({ request: get('/auth/login', 'x__Host-lse_sso_try=1'), env })).status).toBe(302);
    });

    it('허브 쪽 bridge 는 여전히 등록 안 된 주소로는 아무 데도 보내지 않음 (열린 리다이렉트 없음)', async () => {
      const db = d1();
      await createUser(db, { id: 'hubu', name: '', level: 1, password: 'Passw0rd!x', mustChange: false });
      const news: AuthEnv = { AUTH_DB: db, SESSION_SECRET: SECRET, SSO_PEERS: ORIGIN };
      const nl = await login.onRequestPost({
        request: new Request(NEWS + '/auth/login', { method: 'POST', headers: { Origin: NEWS, 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'id=hubu&password=Passw0rd!x' }),
        env: news,
      });
      const cookie = cookieOf(nl);
      const bad = ['https://evil.example/auth/login', 'https://evil.example/auth/sso', 'http://lse-grid-map.pages.dev/auth/sso', 'javascript:alert(1)', '//evil.example/auth/sso', 'https://user@evil.example/auth/sso', `${ORIGIN}/auth/sso?x=1`, `${ORIGIN}/auth/login`];
      for (const ret of bad) {
        const r = await bridge.onRequestGet({ request: new Request(`${NEWS}/auth/bridge?prompt=none&return=${encodeURIComponent(ret)}`, { headers: { Cookie: cookie } }), env: news });
        expect(r.status, ret).toBe(400);
        expect(r.headers.get('Location'), ret).toBeNull();
      }
    });
  });
});
