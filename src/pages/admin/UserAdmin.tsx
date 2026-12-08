/**
 * 관리자 '사용자' 탭 (2026-12-08 사용자: 3레벨 권한 — 관리자 / 과제 담당 / 일반 사용자, 개인별 ID·비밀번호, 과제 담당은 맡은 과제만 작성).
 * 서버 /api/auth/users (3레벨만). 계정을 만들거나 초기화할 때 넣는 비밀번호는 임시 비밀번호 — 그 사람이 첫 로그인 때 바꿔야 한다.
 * 과제 담당(2레벨)은 '담당자 연결'로 담당·일정의 담당자(id)와 이어 줘야 맡은 과제를 고칠 수 있다.
 * 같은 계정 저장소를 lse-market-news 도 쓰므로 여기서 만든 아이디·레벨이 두 사이트에 같이 적용된다.
 */
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useAuth, type Level } from '../../lib/auth';
import { useMgmt } from '../../lib/mgmt/model';

interface Row {
  id: string;
  name: string;
  level: Level;
  active: boolean;
  mustChange: boolean;
  editorId: string | null;
  createdAt: number;
  lastLogin: number | null;
}
const LEVELS: [Level, string][] = [
  [3, '3 · 관리자'],
  [2, '2 · 과제 담당'],
  [1, '1 · 일반 사용자'],
];
const API = '/api/auth/users';

async function call(body?: unknown): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  try {
    const res = await fetch(API, {
      method: body ? 'POST' : 'GET',
      credentials: 'same-origin',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { ok: res.ok, data: res.ok ? data : { error: (data.error as string) || `실패 (HTTP ${res.status})` } };
  } catch {
    return { ok: false, data: { error: '서버에 연결하지 못했습니다' } };
  }
}
const fmt = (ms: number | null) => (ms ? new Date(ms).toLocaleString('ko-KR', { dateStyle: 'short', timeStyle: 'short' }) : '—');
/** 임시 비밀번호 만들기 (영문+숫자 10자, 헷갈리는 글자 뺌) */
export function tempPassword(): string {
  const a = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ';
  const d = '23456789';
  const all = a + d;
  const r = crypto.getRandomValues(new Uint32Array(10));
  const out = Array.from(r, (n) => all[n % all.length]);
  // 숫자·영문이 하나씩은 꼭 들어가게 (서버 비밀번호 규칙)
  const i = r[0] % 10;
  out[i] = d[r[1] % d.length];
  out[(i + 1 + (r[2] % 9)) % 10] = a[r[3] % a.length];
  return out.join('');
}

export default function UserAdmin() {
  const status = useAuth((s) => s.status);
  const myId = useAuth((s) => s.user?.id);
  const editors = useMgmt((s) => s.data?.editors ?? []);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [add, setAdd] = useState({ id: '', name: '', level: 1 as Level, editorId: '', password: tempPassword() });
  const [shown, setShown] = useState<{ id: string; password: string } | null>(null);

  const load = useCallback(async () => {
    const r = await call();
    if (r.ok) setRows(r.data.users as Row[]);
    else setMsg({ ok: false, text: String(r.data.error) });
  }, []);
  useEffect(() => {
    if (status === 'on') void load();
  }, [status, load]);

  const act = async (body: Record<string, unknown>, done: string) => {
    setBusy(true);
    const r = await call(body);
    setBusy(false);
    setMsg({ ok: r.ok, text: r.ok ? done : String(r.data.error) });
    if (r.ok) await load();
    return r.ok;
  };

  if (status !== 'on') {
    return (
      <section className="admin-feat" data-testid="admin-users">
        <h2>사용자</h2>
        <p className="admin-feat__desc" data-testid="admin-users-off">
          로그인 기능이 아직 꺼져 있습니다. Cloudflare Pages 설정에 <b>D1 연결(AUTH_DB)</b>과 <b>SESSION_SECRET</b>을 넣고 다시 배포하면 켜집니다. 켠 뒤 첫 관리자 계정은
          로그인 화면의 "처음 관리자 계정 만들기"에서 관리자 비밀번호(ADMIN_PASSWORD)로 만듭니다. 자세한 순서는 docs/AUTH.md 를 보세요.
        </p>
      </section>
    );
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await act(
      { action: 'create', id: add.id.trim().toLowerCase(), name: add.name, level: add.level, password: add.password, editorId: add.level === 2 && add.editorId ? add.editorId : undefined },
      `${add.id} 계정을 만들었습니다. 임시 비밀번호를 그 사람에게 따로 전해 주세요 (첫 로그인 때 바꿔야 함).`,
    );
    if (ok) {
      setShown({ id: add.id.trim().toLowerCase(), password: add.password });
      setAdd({ id: '', name: '', level: 1, editorId: '', password: tempPassword() });
    }
  };

  const editorSelect = (value: string | null, onChange: (v: string) => void, testId: string) =>
    editors.length > 0 ? (
      <select value={value ?? ''} onChange={(e) => onChange(e.target.value)} data-testid={testId} aria-label="담당자 연결">
        <option value="">연결 안 함</option>
        {editors.map((ed) => (
          <option key={ed.id} value={ed.id}>
            {ed.name} ({ed.id})
          </option>
        ))}
        {value && !editors.some((ed) => ed.id === value) && <option value={value}>{value} (담당자 목록에 없음)</option>}
      </select>
    ) : (
      <input defaultValue={value ?? ''} onBlur={(e) => e.target.value !== (value ?? '') && onChange(e.target.value.trim())} placeholder="담당자 id" aria-label="담당자 연결 (담당자 id)" data-testid={testId} />
    );

  return (
    <section className="admin-feat admin-users" aria-labelledby="admin-users-title" data-testid="admin-users">
      <h2 id="admin-users-title">사용자</h2>
      <p className="admin-feat__desc">
        <b>3 관리자</b> 모든 권한 · <b>2 과제 담당</b> 과제 진행 정보를 보고, 연결된 담당자의 과제만 고침 · <b>1 일반 사용자</b> 과제 진행 정보가 보이지 않음. 레벨을 바꾸거나
        사용을 멈추면 그 사람의 로그인이 바로 끊깁니다. 이 계정은 시장 뉴스(lse-market-news)와 같이 씁니다.
        {editors.length === 0 && ' (담당자 목록은 담당·일정 탭에서 사내 정보를 연 뒤 고를 수 있습니다.)'}
      </p>
      {msg && (
        <p className={msg.ok ? 'admin-users__ok' : 'admin-users__err'} role={msg.ok ? 'status' : 'alert'} data-testid="admin-users-msg">
          {msg.text}
        </p>
      )}
      {shown && (
        <p className="admin-users__ok" data-testid="admin-users-temp">
          <b>{shown.id}</b> 임시 비밀번호: <code>{shown.password}</code> — 이 화면을 닫으면 다시 볼 수 없습니다.{' '}
          <button type="button" className="btn btn--secondary btn--sm" onClick={() => setShown(null)}>
            닫기
          </button>
        </p>
      )}

      <form className="admin-users__add" onSubmit={submit} data-testid="admin-users-add">
        <h3>새 계정</h3>
        <label>
          아이디
          <input value={add.id} onChange={(e) => setAdd({ ...add, id: e.target.value })} autoCapitalize="none" spellCheck={false} placeholder="영문 소문자·숫자 3~32자" required data-testid="admin-users-new-id" />
        </label>
        <label>
          이름
          <input value={add.name} onChange={(e) => setAdd({ ...add, name: e.target.value })} data-testid="admin-users-new-name" />
        </label>
        <label>
          레벨
          <select value={add.level} onChange={(e) => setAdd({ ...add, level: Number(e.target.value) as Level })} data-testid="admin-users-new-level">
            {LEVELS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
        {add.level === 2 && <label>담당자 연결 {editorSelect(add.editorId, (v) => setAdd({ ...add, editorId: v }), 'admin-users-new-editor')}</label>}
        <label>
          임시 비밀번호
          <input value={add.password} onChange={(e) => setAdd({ ...add, password: e.target.value })} autoComplete="off" required data-testid="admin-users-new-pw" />
        </label>
        <button type="submit" className="btn btn--primary btn--sm" disabled={busy || !add.id.trim()} data-testid="admin-users-create">
          만들기
        </button>
      </form>

      {rows === null ? (
        <p role="status">불러오는 중…</p>
      ) : (
        <div className="admin-users__wrap">
          <table className="admin-users__table" data-testid="admin-users-table">
            <thead>
              <tr>
                <th scope="col">아이디</th>
                <th scope="col">이름</th>
                <th scope="col">레벨</th>
                <th scope="col">담당자 연결</th>
                <th scope="col">상태</th>
                <th scope="col">마지막 로그인</th>
                <th scope="col">
                  <span className="visually-hidden">작업</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((u) => {
                const me = u.id === myId;
                return (
                  <tr key={u.id} data-testid={`admin-user-${u.id}`} className={u.active ? undefined : 'is-off'}>
                    <th scope="row">
                      {u.id}
                      {me && <span className="admin-users__me"> (나)</span>}
                    </th>
                    <td>{u.name || '—'}</td>
                    <td>
                      <select
                        value={u.level}
                        disabled={busy || me}
                        aria-label={`${u.id} 레벨`}
                        onChange={(e) => void act({ action: 'update', id: u.id, level: Number(e.target.value) }, `${u.id} 레벨을 바꿨습니다 (그 사람은 다시 로그인)`)}
                      >
                        {LEVELS.map(([v, l]) => (
                          <option key={v} value={v}>
                            {l}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>{u.level === 2 ? editorSelect(u.editorId, (v) => void act({ action: 'update', id: u.id, editorId: v || null }, `${u.id} 담당자 연결을 바꿨습니다`), `admin-user-editor-${u.id}`) : '—'}</td>
                    <td>
                      {u.active ? (u.mustChange ? '사용 (비밀번호 변경 대기)' : '사용') : '중지'}
                    </td>
                    <td>{fmt(u.lastLogin)}</td>
                    <td className="admin-users__acts">
                      {!me && (
                        <>
                          <button
                            type="button"
                            className="btn btn--secondary btn--sm"
                            disabled={busy}
                            onClick={async () => {
                              const pw = tempPassword();
                              if (await act({ action: 'reset', id: u.id, password: pw }, `${u.id} 비밀번호를 초기화했습니다`)) setShown({ id: u.id, password: pw });
                            }}
                          >
                            비밀번호 초기화
                          </button>
                          <button
                            type="button"
                            className="btn btn--secondary btn--sm"
                            disabled={busy}
                            onClick={() => void act({ action: 'update', id: u.id, active: !u.active }, u.active ? `${u.id} 사용을 멈췄습니다` : `${u.id} 다시 쓸 수 있게 했습니다`)}
                          >
                            {u.active ? '사용 중지' : '다시 사용'}
                          </button>
                          <button
                            type="button"
                            className="btn btn--secondary btn--sm"
                            disabled={busy}
                            onClick={() => {
                              if (window.confirm(`${u.id} 계정을 지울까요? 되돌릴 수 없습니다 (잠시 막으려면 '사용 중지').`)) void act({ action: 'delete', id: u.id }, `${u.id} 계정을 지웠습니다`);
                            }}
                          >
                            지우기
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
