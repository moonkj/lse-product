/**
 * 관리자 모드 입장 확인 (2026-11-27) — 비밀번호를 넣어야 관리자 화면이 열린다.
 * 2026-12-04 사용자: 입장 비밀번호 하나로 담당·일정 열기·사이트 반영까지 → 서버(/api/mgmt/session, ADMIN_PASSWORD)가 확인하고 12시간짜리 표를 준다.
 * 공개 저장소의 화면 코드에는 비밀번호·해시를 두지 않는다. 이 탭(세션)에서 한 번 들어오면 12시간 동안 다시 묻지 않음.
 */
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { adminSession, loginAdmin } from '../../lib/admin/session';
import './AdminGate.css';

export default function AdminGate({ children }: { children: ReactNode }) {
  const [ok, setOk] = useState(() => !!adminSession());
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  if (ok) return <>{children}</>;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const r = await loginAdmin(value);
    setBusy(false);
    if (!r.ok) {
      setError(r.error);
      setValue('');
      return;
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
            onChange={(e) => (setValue(e.target.value), setError(''))}
            aria-invalid={!!error || undefined}
            aria-describedby={error ? 'admin-gate-err' : undefined}
            data-testid="admin-gate-input"
          />
        </label>
        {error && (
          <p id="admin-gate-err" className="admin-gate__err" role="alert">
            {error}
          </p>
        )}
        <div className="admin-gate__btns">
          <Link to="/" className="btn btn--secondary">
            사용자 화면으로
          </Link>
          <button type="submit" className="btn btn--primary" disabled={busy || !value} data-testid="admin-gate-submit">
            {busy ? '확인 중…' : '들어가기'}
          </button>
        </div>
      </form>
    </main>
  );
}
