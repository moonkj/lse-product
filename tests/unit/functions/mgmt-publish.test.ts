/** /api/mgmt/publish · /api/mgmt/code — 관리자·제품 담당자 담당·일정 반영 (GitHub 는 가짜 fetch) */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyPatch, checkCode, codeFor, onRequest, type FileV2 } from '../../../functions/api/mgmt/publish';
import { onRequest as codeRequest } from '../../../functions/api/mgmt/code';
import { onRequest as sessionRequest } from '../../../functions/api/mgmt/session';
import { checkToken, codeKey, makeToken } from '../../../functions/api/admin/publish';
import { editorIdOf } from '../../../src/lib/mgmt/remote';

const env = { ADMIN_PASSWORD: '482913', ADMIN_GH_TOKEN: 'ghp_secret', MGMT_VIEW_PASSWORD: 'viewing-pass-2026!' };
const blob = (s: string) => ({ iv: 'AAAAAAAAAAAAAAAA', ct: btoa(s) });
const cur = (): FileV2 => ({
  v: 2,
  kdf: { alg: 'PBKDF2', hash: 'SHA-256', iter: 310000, salt: 'c2FsdHNhbHQ=' },
  updatedAt: '2026-12-01T00:00:00Z',
  parts: { meta: blob('m'), 'equipment:sst': blob('sst'), 'equipment:vcb': blob('vcb') },
  editors: { 'equipment:sst': ['kim000000001'] },
});
const req = (body: unknown, method = 'POST', path = 'publish') =>
  new Request(`https://lse-grid-map.pages.dev/api/mgmt/${path}`, {
    method,
    body: method === 'POST' ? JSON.stringify(body) : undefined,
    headers: { 'Content-Type': 'application/json' },
  });
const res = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status });
const ghFile = (f: unknown) => res({ sha: 'blob1', content: btoa(JSON.stringify(f)) });

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  vi.useFakeTimers({ toFake: ['setTimeout'] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('수정 코드', () => {
  it('담당자 id + HMAC — 같은 비밀은 같은 코드, 바꾸면 무효, 조작하면 무효', async () => {
    const code = await codeFor('admin-pw-123', 'kim000000001');
    expect(code).toMatch(/^kim000000001-[A-Za-z0-9_-]{22}$/);
    expect(await checkCode('admin-pw-123', code)).toBe('kim000000001');
    expect(await checkCode('other-password', code)).toBeNull();
    expect(await checkCode('admin-pw-123', code.replace('kim000000001', 'lee000000001'))).toBeNull();
    expect(await checkCode('admin-pw-123', 'garbage')).toBeNull();
  });

  it('서명에 - 가 들어간 코드도 맞게 읽음 (2026-12-04 실제 오류)', async () => {
    // 서명에 '-' 가 나오는 담당자 id 를 찾아 확인
    let id = '';
    let code = '';
    for (let n = 0; n < 500 && !code; n++) {
      id = `ed${String(n).padStart(10, '0')}`;
      const c = await codeFor('admin-pw-123', id);
      if (c.slice(id.length + 1).includes('-')) code = c;
    }
    expect(code).not.toBe('');
    expect(await checkCode('admin-pw-123', code)).toBe(id);
    expect(await checkCode('admin-pw-123', ` ${code} `)).toBe(id);
    expect(editorIdOf(code)).toBe(id);
  });

  it('/api/mgmt/code: 관리자 비밀번호가 맞아야', async () => {
    const p = codeRequest({ request: req({ password: 'nope', editorId: 'kim000000001' }, 'POST', 'code'), env });
    await vi.runAllTimersAsync();
    expect((await p).status).toBe(401);
    const ok = await codeRequest({ request: req({ password: env.ADMIN_PASSWORD, editorId: 'kim000000001' }, 'POST', 'code'), env });
    expect((await ok.json()).code).toBe(await codeFor(codeKey(env), 'kim000000001'));
    // 입장 표로 여러 담당자 코드를 한꺼번에 (화면에 늘 보여 줌)
    const { token } = await makeToken(env);
    const many = await codeRequest({ request: req({ token, editorIds: ['kim000000001', 'lee000000001', '../x'] }, 'POST', 'code'), env });
    expect(Object.keys((await many.json()).codes)).toEqual(['kim000000001', 'lee000000001']);
  });
});

describe('조각 합치기 규칙', () => {
  const now = '2026-12-04T00:00:00Z';
  it('담당자: 맡은 항목만, 지우기·담당 지정 바꾸기·salt 다름은 거절', () => {
    const who = { editorId: 'kim000000001' };
    const r = applyPatch(cur(), { salt: 'c2FsdHNhbHQ=', parts: { 'equipment:sst': blob('new') } }, who, now) as FileV2;
    expect(r.parts['equipment:sst']).toEqual(blob('new'));
    expect(r.parts['equipment:vcb']).toEqual(blob('vcb'));
    expect(r.editors).toEqual(cur().editors);
    expect(r.updatedAt).toBe(now);
    expect(applyPatch(cur(), { salt: 'c2FsdHNhbHQ=', parts: { 'equipment:vcb': blob('x') } }, who, now)).toEqual([403, expect.stringMatching(/맡지 않은/)]);
    expect(applyPatch(cur(), { salt: 'c2FsdHNhbHQ=', parts: { meta: blob('x') } }, who, now)).toEqual([403, expect.any(String)]);
    expect(applyPatch(cur(), { salt: 'c2FsdHNhbHQ=', parts: { 'equipment:sst': null } }, who, now)).toEqual([403, expect.any(String)]);
    expect(applyPatch(cur(), { salt: 'c2FsdHNhbHQ=', parts: {}, editors: { 'equipment:vcb': ['kim000000001'] } }, who, now)).toEqual([403, expect.any(String)]);
    expect(applyPatch(cur(), { salt: 'b3RoZXI=', parts: { 'equipment:sst': blob('x') } }, who, now)).toEqual([409, expect.stringMatching(/열람 비밀번호/)]);
  });

  it('관리자: 지우기·담당 지정 가능, 없는 항목의 지정은 버림', () => {
    const r = applyPatch(
      cur(),
      { salt: 'c2FsdHNhbHQ=', parts: { 'equipment:vcb': null, 'custom:c-new': blob('n') }, editors: { 'custom:c-new': ['lee000000001'], 'equipment:vcb': ['kim000000001'] } },
      { admin: true },
      now,
    ) as FileV2;
    expect(Object.keys(r.parts).sort()).toEqual(['custom:c-new', 'equipment:sst', 'meta']);
    expect(r.editors).toEqual({ 'custom:c-new': ['lee000000001'] });
  });

  it('예전 형식(v1)이면 조각 반영 불가 — 관리자가 통째로 먼저', () => {
    expect(applyPatch({ v: 1, iv: 'x', ct: 'y' }, { salt: 'x', parts: {} }, { admin: true }, now)).toEqual([409, expect.stringMatching(/관리자가 먼저/)]);
    expect(applyPatch(cur(), { salt: 'c2FsdHNhbHQ=', parts: { '../evil': blob('x') } }, { admin: true }, now)).toEqual([400, expect.any(String)]);
  });
});

describe('/api/mgmt/publish', () => {
  it('설정 안 됨 503 · 코드 틀림 401 (GitHub 호출 없음)', async () => {
    vi.useRealTimers(); // 코드 확인(비동기 암호) 뒤에 1초 지연이 걸려 가짜 타이머로는 순서가 꼬임
    expect((await onRequest({ request: req({}), env: {} })).status).toBe(503);
    const r = await onRequest({ request: req({ code: 'kim000000001-wrongwrongwrongwrongwr', patch: { salt: 'x', parts: {} } }), env });
    expect(r.status).toBe(401);
    expect((await r.json()).error).toMatch(/수정 코드/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('담당자 정상: 최신본을 읽어 합치고 sha 로 올림, 커밋에 이름 없음', async () => {
    fetchMock.mockResolvedValueOnce(ghFile(cur())).mockResolvedValueOnce(res({ commit: { sha: 'c9' } }));
    const code = await codeFor(codeKey(env), 'kim000000001');
    const r = await onRequest({ request: req({ code, patch: { salt: 'c2FsdHNhbHQ=', parts: { 'equipment:sst': blob('new') } } }), env });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true, sha: 'c9', url: 'https://github.com/moonkj/lse-product/commit/c9' });
    const [url, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(url).toContain('/contents/src/data/product-mgmt.enc.json');
    const put = JSON.parse(String(init.body));
    expect(put.sha).toBe('blob1');
    expect(put.message).toMatch(/제품 담당자 수정 \(항목 1개/);
    const written = JSON.parse(atob(put.content)) as FileV2;
    expect(written.parts['equipment:sst']).toEqual(blob('new'));
    expect(written.parts['equipment:vcb']).toEqual(blob('vcb'));
  });

  it('동시에 다른 사람이 올림(409) → 다시 읽어 합침', async () => {
    const newer = { ...cur(), parts: { ...cur().parts, 'equipment:vcb': blob('vcb2') } };
    fetchMock
      .mockResolvedValueOnce(ghFile(cur()))
      .mockResolvedValueOnce(res({ message: 'conflict' }, 409))
      .mockResolvedValueOnce(ghFile(newer))
      .mockResolvedValueOnce(res({ commit: { sha: 'c10' } }));
    const r = await onRequest({ request: req({ password: env.ADMIN_PASSWORD, patch: { salt: 'c2FsdHNhbHQ=', parts: { 'equipment:sst': blob('a') } } }), env });
    expect(r.status).toBe(200);
    const written = JSON.parse(atob(JSON.parse(String((fetchMock.mock.calls[3] as [string, RequestInit])[1].body)).content)) as FileV2;
    expect(written.parts['equipment:vcb']).toEqual(blob('vcb2'));
    expect(written.parts['equipment:sst']).toEqual(blob('a'));
  });

  it('통째로 바꾸기는 관리자만 · GET 은 최신 파일', async () => {
    const code = await codeFor(codeKey(env), 'kim000000001');
    expect((await onRequest({ request: req({ code, full: cur() }), env })).status).toBe(403);
    fetchMock.mockResolvedValueOnce(ghFile(cur()));
    const g = await onRequest({ request: req(null, 'GET'), env });
    expect((await g.json()).file).toEqual(cur());
  });
});

describe('관리자 입장 표 · /api/mgmt/session (2026-12-04 입장 비밀번호 하나로)', () => {
  it('표: 서명 맞고 기한 안이면 통과, 조작·만료·비밀번호 변경이면 무효', async () => {
    const now = 1_800_000_000_000;
    const { token, exp } = await makeToken(env, now);
    expect(exp).toBe(now + 12 * 3600_000);
    expect(await checkToken(env, token, now + 1000)).toBe(true);
    expect(await checkToken(env, token, exp + 1)).toBe(false);
    expect(await checkToken(env, token.replace(/^\d+/, String(exp + 999_999)), now)).toBe(false);
    expect(await checkToken({ ...env, ADMIN_PASSWORD: '000000' }, token, now)).toBe(false);
  });

  it('짧은 입장 비밀번호로는 수정 코드를 거꾸로 맞출 수 없음 (GitHub 토큰까지 섞은 키)', async () => {
    const code = await codeFor(codeKey(env), 'kim000000001');
    expect(code).not.toBe(await codeFor(env.ADMIN_PASSWORD, 'kim000000001'));
    expect(await checkCode(codeKey({ ...env, ADMIN_GH_TOKEN: 'other' }), code)).toBeNull();
  });

  it('입장 → 표 + 열람 비밀번호, 수정 코드 → 열람 비밀번호, 틀리면 401', async () => {
    vi.useRealTimers();
    const a = await sessionRequest({ request: req({ password: env.ADMIN_PASSWORD }, 'POST', 'session'), env });
    const ab = await a.json();
    expect(ab.role).toBe('admin');
    expect(ab.view).toBe('viewing-pass-2026!');
    expect(await checkToken(env, ab.token)).toBe(true);
    // 표로 반영 (비밀번호 대신)
    fetchMock.mockResolvedValueOnce(ghFile(cur())).mockResolvedValueOnce(res({ commit: { sha: 'c11' } }));
    const pub = await onRequest({ request: req({ token: ab.token, patch: { salt: 'c2FsdHNhbHQ=', parts: { 'equipment:vcb': blob('v') } } }), env });
    expect(pub.status).toBe(200);
    const o = await sessionRequest({ request: req({ code: ` ${await codeFor(codeKey(env), 'kim000000001')} ` }, 'POST', 'session'), env });
    expect(await o.json()).toEqual({ role: 'owner', editorId: 'kim000000001', view: 'viewing-pass-2026!' });
    expect((await sessionRequest({ request: req({ password: '111111' }, 'POST', 'session'), env })).status).toBe(401);
    expect((await sessionRequest({ request: req({ code: 'kim000000001-xxxxxxxxxxxxxxxxxxxxxx' }, 'POST', 'session'), env })).status).toBe(401);
    // 열람 비밀번호 미등록이면 view null (화면이 직접 물음), 설정 안 됐으면 503
    expect(
      (await (await sessionRequest({ request: req({ password: env.ADMIN_PASSWORD }, 'POST', 'session'), env: { ...env, MGMT_VIEW_PASSWORD: undefined } })).json()).view,
    ).toBeNull();
    expect((await sessionRequest({ request: req({ password: 'x' }, 'POST', 'session'), env: {} })).status).toBe(503);
  }, 15000);
});
