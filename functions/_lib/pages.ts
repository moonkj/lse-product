/**
 * 로그인 관련 화면 (서버가 바로 그리는 작은 HTML — 로그인 전에는 앱 파일을 내려보내지 않는다). 라우트가 아니다.
 * 글자는 모두 escape. 스크립트는 nonce 를 붙인 한 줄(주소의 #/… 를 로그인 뒤 돌아갈 곳으로 넣기)만.
 */
import { PW_MIN, randomId } from './auth';

export const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const CSS = `
:root{color-scheme:light;--b:#0b5fff;--t:#14213d;--m:#5b6475;--line:#d9dee8;--bg:#f4f6fa;--err:#b42318}
*{box-sizing:border-box}body{margin:0;min-height:100dvh;display:grid;place-items:center;background:var(--bg);color:var(--t);
font:16px/1.5 system-ui,-apple-system,"Segoe UI","Apple SD Gothic Neo","Malgun Gothic",sans-serif;word-break:keep-all;overflow-wrap:break-word;padding:16px}
.card{width:100%;max-width:380px;background:#fff;border:1px solid var(--line);border-radius:14px;padding:28px 24px;box-shadow:0 6px 24px rgba(20,33,61,.08)}
.brand{display:flex;align-items:center;gap:8px;font-weight:700;font-size:15px;color:var(--m);margin:0 0 14px}
.brand i{width:10px;height:10px;border-radius:50%;background:var(--b);display:inline-block}
h1{font-size:22px;margin:0 0 6px}p{margin:0 0 16px;color:var(--m);font-size:14px}
label{display:block;font-size:14px;font-weight:600;margin:14px 0 6px}
input,select{width:100%;font:inherit;padding:11px 12px;border:1px solid var(--line);border-radius:10px;min-height:46px}
input:focus,select:focus{outline:3px solid rgba(11,95,255,.25);border-color:var(--b)}
button{width:100%;margin-top:20px;min-height:48px;border:0;border-radius:10px;background:var(--b);color:#fff;font:inherit;font-weight:700;cursor:pointer}
button.sub{background:#fff;color:var(--t);border:1px solid var(--line);margin-top:10px}
.err{color:var(--err);background:#fef3f2;border:1px solid #fecdca;border-radius:10px;padding:10px 12px;font-size:14px;margin:12px 0 0}
.ok{color:#05603a;background:#ecfdf3;border:1px solid #abefc6;border-radius:10px;padding:10px 12px;font-size:14px;margin:12px 0 0}
.hint{font-size:13px;color:var(--m);margin:6px 0 0}.foot{margin-top:18px;font-size:13px;color:var(--m);text-align:center}
.foot a{color:var(--b)}
`;

export function htmlPage(title: string, body: string, nonce: string, status = 200, extraHeaders: Record<string, string> = {}): Response {
  const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>${esc(title)} · LS ELECTRIC 제품맵</title><style nonce="${nonce}">${CSS}</style></head>
<body><main class="card">${body}</main>
<script nonce="${nonce}">(function(){var h=location.hash;if(h&&h.indexOf('#/')===0){var f=document.querySelectorAll('input[name=next]');for(var i=0;i<f.length;i++){if(!f[i].value||f[i].value==='/')f[i].value=h;}}})();</script>
</body></html>`;
  return new Response(html, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Security-Policy': `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'`,
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
      'X-Robots-Tag': 'noindex, nofollow',
      ...extraHeaders,
    },
  });
}
export const newNonce = () => randomId(12);

const brand = `<div class="brand"><i aria-hidden="true"></i>LS ELECTRIC 제품맵</div>`;
const msg = (error?: string, ok?: string) =>
  (error ? `<p class="err" role="alert">${esc(error)}</p>` : '') + (ok ? `<p class="ok" role="status">${esc(ok)}</p>` : '');

export function loginBody(o: { next: string; id?: string; error?: string; ok?: string; setup?: boolean }) {
  return `${brand}<h1>로그인</h1><p>사내 계정으로 들어갑니다. 계정은 관리자가 만들어 드립니다.</p>
<form method="post" action="/auth/login" novalidate>
<input type="hidden" name="next" value="${esc(o.next)}">
<label for="id">아이디</label><input id="id" name="id" autocomplete="username" autocapitalize="none" spellcheck="false" required value="${esc(o.id ?? '')}"${o.id ? '' : ' autofocus'}>
<label for="pw">비밀번호</label><input id="pw" name="password" type="password" autocomplete="current-password" required${o.id ? ' autofocus' : ''}>
${msg(o.error, o.ok)}
<button type="submit">로그인</button></form>
<p class="foot">비밀번호를 잊었으면 관리자에게 초기화를 요청하세요.${o.setup ? '<br><a href="/auth/setup">처음 관리자 계정 만들기</a>' : ''}</p>`;
}

export function setupBody(o: { first: boolean; error?: string; id?: string; name?: string }) {
  return `${brand}<h1>${o.first ? '처음 관리자 계정 만들기' : '관리자 계정 되살리기'}</h1>
<p>${o.first ? '아직 계정이 없습니다. Cloudflare 에 등록한 관리자 비밀번호(ADMIN_PASSWORD)로 첫 관리자(3레벨) 계정을 만듭니다.' : '관리자 계정을 잃었을 때만 씁니다. 관리자 비밀번호(ADMIN_PASSWORD)로 3레벨 계정을 새로 만들거나 비밀번호를 다시 정합니다.'}</p>
<form method="post" action="/auth/setup" novalidate>
<label for="ap">관리자 비밀번호 (ADMIN_PASSWORD)</label><input id="ap" name="admin_password" type="password" autocomplete="off" required autofocus>
<label for="id">새 관리자 아이디</label><input id="id" name="id" autocomplete="username" autocapitalize="none" spellcheck="false" required value="${esc(o.id ?? '')}">
<p class="hint">영문 소문자·숫자로 3~32자 (. _ - 가능)</p>
<label for="nm">이름 (화면 표시용)</label><input id="nm" name="name" autocomplete="name" value="${esc(o.name ?? '')}">
<label for="pw">새 비밀번호</label><input id="pw" name="password" type="password" autocomplete="new-password" required>
<p class="hint">${PW_MIN}자 이상, 영문과 숫자를 함께</p>
<label for="pw2">새 비밀번호 확인</label><input id="pw2" name="password2" type="password" autocomplete="new-password" required>
${msg(o.error)}
<button type="submit">${o.first ? '만들고 로그인' : '되살리고 로그인'}</button></form>
<p class="foot"><a href="/auth/login">로그인 화면으로</a></p>`;
}

export function passwordBody(o: { id: string; forced: boolean; next: string; error?: string }) {
  return `${brand}<h1>비밀번호 바꾸기</h1>
<p>${o.forced ? '처음 로그인했거나 관리자가 초기화한 비밀번호입니다. 새 비밀번호로 바꿔야 들어갈 수 있습니다.' : '새 비밀번호로 바꾸면 다른 기기의 로그인은 끊깁니다.'}</p>
<form method="post" action="/auth/password" novalidate>
<input type="hidden" name="next" value="${esc(o.next)}">
<input type="text" name="username" value="${esc(o.id)}" autocomplete="username" hidden>
<label for="cur">지금 비밀번호</label><input id="cur" name="current" type="password" autocomplete="current-password" required autofocus>
<label for="pw">새 비밀번호</label><input id="pw" name="password" type="password" autocomplete="new-password" required>
<p class="hint">${PW_MIN}자 이상, 영문과 숫자를 함께, 아이디는 넣지 않기</p>
<label for="pw2">새 비밀번호 확인</label><input id="pw2" name="password2" type="password" autocomplete="new-password" required>
${msg(o.error)}
<button type="submit">바꾸기</button></form>
<form method="post" action="/auth/logout"><button type="submit" class="sub">로그아웃</button></form>`;
}

export function messageBody(title: string, text: string, link?: { href: string; label: string }) {
  return `${brand}<h1>${esc(title)}</h1><p>${esc(text)}</p>${link ? `<p class="foot"><a href="${esc(link.href)}">${esc(link.label)}</a></p>` : ''}`;
}
