/**
 * 관리자 모드 입장 확인 (2026-11-27) — 비밀번호를 넣어야 관리자 화면이 열린다.
 * 비밀번호 원문은 코드에 두지 않고 SHA-256 해시만 비교한다. 이 탭(세션)에서 한 번 맞히면 다시 묻지 않음.
 * 주의: 브라우저 안 확인이라 일반 사용자의 실수 진입을 막는 용도 — 실제 사이트 반영은 서버 비밀번호(ADMIN_PASSWORD)가 따로 지킨다.
 */
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import './AdminGate.css';

/** 입장 비밀번호의 SHA-256 (hex) */
// 2026-12-03 사용자 지정 비밀번호로 변경 (원문은 코드·테스트에 두지 않음)
const PASS_SHA256 = '771a6d337b353deef9a2e34437d64e0ecafe6a93aaa665fff0ed55ea53ba983d';
export const ADMIN_UNLOCK_KEY = 'lse-admin-unlocked';

async function sha256Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const unlocked = () => {
  try {
    return sessionStorage.getItem(ADMIN_UNLOCK_KEY) === PASS_SHA256.slice(0, 16);
  } catch {
    return false;
  }
};

export default function AdminGate({ children }: { children: ReactNode }) {
  const [ok, setOk] = useState(unlocked);
  const [value, setValue] = useState('');
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  if (ok) return <>{children}</>;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const good = (await sha256Hex(value)) === PASS_SHA256;
    setBusy(false);
    if (!good) {
      setError(true);
      setValue('');
      return;
    }
    try {
      sessionStorage.setItem(ADMIN_UNLOCK_KEY, PASS_SHA256.slice(0, 16));
    } catch {
      /* 저장 불가 — 이번 화면에서만 */
    }
    setOk(true);
  };
  return (
    <main className="admin-gate" data-testid="admin-gate">
      <form className="admin-gate__card" onSubmit={submit}>
        <h1>관리자 모드</h1>
        <p>관리자 비밀번호를 넣어 주세요.</p>
        <label className="admin-gate__field">
          <span className="visually-hidden">관리자 비밀번호</span>
          <input
            type="password"
            autoComplete="current-password"
            value={value}
            autoFocus
            onChange={(e) => (setValue(e.target.value), setError(false))}
            aria-invalid={error || undefined}
            aria-describedby={error ? 'admin-gate-err' : undefined}
            data-testid="admin-gate-input"
          />
        </label>
        {error && (
          <p id="admin-gate-err" className="admin-gate__err" role="alert">
            비밀번호가 맞지 않습니다.
          </p>
        )}
        <div className="admin-gate__btns">
          <Link to="/" className="btn btn--secondary">
            사용자 화면으로
          </Link>
          <button type="submit" className="btn btn--primary" disabled={busy || !value} data-testid="admin-gate-submit">
            들어가기
          </button>
        </div>
      </form>
    </main>
  );
}
