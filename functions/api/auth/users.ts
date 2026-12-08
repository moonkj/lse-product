/**
 * /api/auth/users — 사용자 관리 (3레벨 관리자만).
 *  GET  → { users, me }
 *  POST { action: 'create', id, name, level, password, editorId? } — 새 계정 (첫 로그인 때 비밀번호를 바꿔야 함)
 *       { action: 'update', id, name?, level?, active?, editorId? } — 레벨·사용 중지를 바꾸면 그 사람의 로그인을 모두 끊음
 *       { action: 'reset', id, password } — 임시 비밀번호로 초기화 (다음 로그인 때 바꿔야 함)
 *       { action: 'delete', id }
 *  자기 자신을 낮추거나 멈추거나 지울 수 없고, 마지막 관리자도 없앨 수 없다 (아무도 관리하지 못하게 되는 일 방지).
 *  비밀번호·해시는 응답에 넣지 않는다.
 */
import {
  authMode, cleanId, cleanName, countActiveAdmins, createUser, currentUser, deleteUser, endSessionsFor, getUser, isLevel, jsonRes, listUsers,
  passwordProblem, sameOrigin, setPassword, updateUser, EDITOR_RE, type AuthEnv, type User,
} from '../../_lib/auth';

interface Ctx { request: Request; env: AuthEnv }

async function admin(env: AuthEnv, request: Request): Promise<User | Response> {
  const mode = authMode(env);
  if (mode !== 'on') return jsonRes({ error: '로그인 기능이 꺼져 있습니다 (Cloudflare 설정 필요)' }, 503);
  const cur = await currentUser(env, request).catch(() => null);
  if (!cur) return jsonRes({ error: '로그인이 필요합니다' }, 401);
  if (cur.user.level < 3) return jsonRes({ error: '관리자(3레벨)만 사용자를 관리할 수 있습니다' }, 403);
  return cur.user;
}

export async function onRequestGet({ request, env }: Ctx): Promise<Response> {
  const me = await admin(env, request);
  if (me instanceof Response) return me;
  try {
    return jsonRes({ users: await listUsers(env.AUTH_DB!), me: me.id });
  } catch {
    return jsonRes({ error: '계정 저장소에 연결하지 못했습니다' }, 503);
  }
}

const editorOf = (v: unknown): string | null | undefined => {
  if (v === undefined) return undefined;
  if (v === null || v === '') return null;
  return typeof v === 'string' && EDITOR_RE.test(v.trim()) ? v.trim() : undefined;
};

export async function onRequestPost({ request, env }: Ctx): Promise<Response> {
  if (!sameOrigin(request)) return jsonRes({ error: '다른 곳에서 보낸 요청이라 막았습니다' }, 403);
  const me = await admin(env, request);
  if (me instanceof Response) return me;
  let b: Record<string, unknown>;
  try {
    b = (await request.json()) as Record<string, unknown>;
  } catch {
    return jsonRes({ error: '요청 형식이 잘못됐습니다' }, 400);
  }
  const db = env.AUTH_DB!;
  const id = cleanId(b.id);
  if (!id) return jsonRes({ error: '아이디는 영문 소문자·숫자로 3~32자입니다 (. _ - 가능)' }, 400);
  try {
    const target = await getUser(db, id);
    switch (b.action) {
      case 'create': {
        if (target) return jsonRes({ error: '이미 있는 아이디입니다' }, 409);
        if (!isLevel(b.level)) return jsonRes({ error: '레벨은 1·2·3 가운데 하나입니다' }, 400);
        const bad = passwordProblem(b.password, id);
        if (bad) return jsonRes({ error: `임시 ${bad}` }, 400);
        const editorId = editorOf(b.editorId);
        if (b.editorId && editorId === undefined) return jsonRes({ error: '담당자 연결 값이 잘못됐습니다' }, 400);
        await createUser(db, { id, name: cleanName(b.name), level: b.level, password: b.password as string, editorId: editorId ?? null, mustChange: true });
        return jsonRes({ ok: true, user: await getUser(db, id) });
      }
      case 'update': {
        if (!target) return jsonRes({ error: '없는 아이디입니다' }, 404);
        const patch: { name?: string; level?: 1 | 2 | 3; active?: boolean; editorId?: string | null } = {};
        if (b.name !== undefined) patch.name = cleanName(b.name);
        if (b.level !== undefined) {
          if (!isLevel(b.level)) return jsonRes({ error: '레벨은 1·2·3 가운데 하나입니다' }, 400);
          patch.level = b.level;
        }
        if (b.active !== undefined) patch.active = b.active === true;
        if (b.editorId !== undefined) {
          const e = editorOf(b.editorId);
          if (e === undefined) return jsonRes({ error: '담당자 연결 값이 잘못됐습니다' }, 400);
          patch.editorId = e;
        }
        const demote = (patch.level !== undefined && patch.level < 3) || patch.active === false;
        if (id === me.id && demote) return jsonRes({ error: '자기 계정은 낮추거나 멈출 수 없습니다 — 다른 관리자에게 요청하세요' }, 400);
        if (target.level === 3 && target.active && demote && (await countActiveAdmins(db)) <= 1) return jsonRes({ error: '마지막 관리자는 낮추거나 멈출 수 없습니다' }, 400);
        await updateUser(db, id, patch);
        if ((patch.level !== undefined && patch.level !== target.level) || patch.active === false) await endSessionsFor(env, id);
        return jsonRes({ ok: true, user: await getUser(db, id) });
      }
      case 'reset': {
        if (!target) return jsonRes({ error: '없는 아이디입니다' }, 404);
        if (id === me.id) return jsonRes({ error: '자기 비밀번호는 "비밀번호 바꾸기"에서 바꿉니다' }, 400);
        const bad = passwordProblem(b.password, id);
        if (bad) return jsonRes({ error: `임시 ${bad}` }, 400);
        await setPassword(db, id, b.password as string, true);
        await endSessionsFor(env, id);
        return jsonRes({ ok: true, user: await getUser(db, id) });
      }
      case 'delete': {
        if (!target) return jsonRes({ error: '없는 아이디입니다' }, 404);
        if (id === me.id) return jsonRes({ error: '자기 계정은 지울 수 없습니다' }, 400);
        if (target.level === 3 && target.active && (await countActiveAdmins(db)) <= 1) return jsonRes({ error: '마지막 관리자는 지울 수 없습니다' }, 400);
        await deleteUser(db, id);
        return jsonRes({ ok: true });
      }
      default:
        return jsonRes({ error: '알 수 없는 작업입니다' }, 400);
    }
  } catch {
    return jsonRes({ error: '계정 저장소에 연결하지 못했습니다' }, 503);
  }
}
