/**
 * Cloudflare Pages Function — POST /api/mgmt/code  { password, editorId } → { code }
 * 관리자가 제품 담당자에게 줄 '수정 코드'를 만든다 (담당자 id + HMAC). 서버에 저장하지 않으므로 같은 담당자에게는 늘 같은 코드.
 * 막으려면 관리자 화면에서 그 담당자를 지우고 반영 (코드는 맞아도 맡은 항목이 없어짐).
 */
import { safeEqual } from '../admin/publish';
import { codeFor } from './publish';

interface Env {
  ADMIN_PASSWORD?: string;
}
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
};
const json = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...CORS } });

export async function onRequest({ request, env }: { request: Request; env: Env }): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (request.method !== 'POST') return json({ error: 'POST 만 받습니다' }, 405);
  if (!env.ADMIN_PASSWORD) return json({ error: '관리자 비밀번호가 아직 설정되지 않았습니다' }, 503);
  let body: { password?: unknown; editorId?: unknown };
  try {
    body = await request.json();
  } catch {
    return json({ error: '요청 형식이 잘못됐습니다' }, 400);
  }
  if (typeof body.password !== 'string' || !safeEqual(body.password, env.ADMIN_PASSWORD)) {
    await new Promise((r) => setTimeout(r, 1_000));
    return json({ error: '관리자 비밀번호가 맞지 않습니다' }, 401);
  }
  if (typeof body.editorId !== 'string' || !/^[a-z0-9]{6,32}$/.test(body.editorId)) return json({ error: '담당자 id 가 잘못됐습니다' }, 400);
  return json({ code: await codeFor(env.ADMIN_PASSWORD, body.editorId) }, 200);
}
