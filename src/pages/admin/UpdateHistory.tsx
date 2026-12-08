/**
 * 관리자 '자동 갱신' (2026-12-08) — 월간 자동 갱신(제품·자료·사진)이 언제 돌았고 결과가 어땠는지.
 * 이력은 GitHub Actions 실행 기록을 그때그때 읽는다(저장소에 따로 쌓지 않음 → 변경 없는 달도 남음).
 */
import { useCallback, useEffect, useState } from 'react';
import { getData } from '../../data/load';
import { RESULT_LABEL, UPDATE_REPO, UPDATE_WORKFLOW, fetchUpdateHistory, type UpdateRow } from '../../lib/updateHistory';

const fmt = (iso: string) => new Date(iso).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', dateStyle: 'medium', timeStyle: 'short' });

export default function UpdateHistory() {
  const [rows, setRows] = useState<UpdateRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setRows(await fetchUpdateHistory());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const workflowUrl = `https://github.com/${UPDATE_REPO}/actions/workflows/${UPDATE_WORKFLOW}`;
  const docsAt = getData().docsGeneratedAt;
  const last = rows?.find((r) => r.result !== 'running');
  const running = rows?.find((r) => r.result === 'running');

  return (
    <section className="admin-feat admin-upd" aria-labelledby="admin-upd-title" data-testid="admin-updates">
      <h2 id="admin-upd-title">자동 갱신 이력</h2>
      <p className="admin-feat__desc">
        매월 2일 04:17 공식 사이트(www.ls-electric.com/ko · Solution Square)를 다시 훑어 새 제품·카탈로그·데이터시트·사진을 확인합니다.
        바뀐 것이 있으면 PR 을 만들고, <b>PR 을 병합해야</b> 사이트에 반영됩니다. 사양 값은 자동으로 바꾸지 않고 PR 에 재검토 목록으로 적습니다.
      </p>
      <dl className="admin-upd__facts">
        <div>
          <dt>마지막 확인</dt>
          <dd data-testid="admin-updates-last">{last ? `${fmt(last.startedAt)} · ${RESULT_LABEL[last.result]}` : running ? `첫 실행 진행 중 (${fmt(running.startedAt)} 시작)` : rows ? '아직 실행 기록 없음' : '—'}</dd>
        </div>
        <div>
          <dt>지금 사이트 자료 수집 시각</dt>
          <dd>{docsAt ? fmt(docsAt) : '—'}</dd>
        </div>
      </dl>
      <div className="admin-feat__btns">
        <button type="button" className="btn btn--secondary btn--sm" onClick={() => void load()} disabled={loading} data-testid="admin-updates-refresh">
          {loading ? '불러오는 중…' : '새로 고침'}
        </button>
        <a className="btn btn--secondary btn--sm" href={workflowUrl} target="_blank" rel="noreferrer">
          GitHub 에서 지금 실행하기 ↗
        </a>
      </div>
      {error && (
        <p className="admin-upd__error" role="alert">
          이력을 불러오지 못했습니다: {error}
        </p>
      )}
      {rows && rows.length === 0 && <p className="admin-feat__desc">아직 실행 기록이 없습니다.</p>}
      {rows && rows.length > 0 && (
        <table className="admin-upd__table" data-testid="admin-updates-table">
          <thead>
            <tr>
              <th scope="col">실행 시각</th>
              <th scope="col">방식</th>
              <th scope="col">결과</th>
              <th scope="col">걸린 시간</th>
              <th scope="col">PR</th>
              <th scope="col">요약</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} data-result={r.result}>
                <td>{fmt(r.startedAt)}</td>
                <td>{r.trigger}</td>
                <td className={`admin-upd__res admin-upd__res--${r.result}`}>{RESULT_LABEL[r.result]}</td>
                <td>{r.minutes ? `${r.minutes}분` : '—'}</td>
                <td>
                  {r.pr ? (
                    <a href={r.pr.url} target="_blank" rel="noreferrer">
                      #{r.pr.number} ({r.pr.state})
                    </a>
                  ) : (
                    '—'
                  )}
                </td>
                <td>
                  <a href={r.runUrl} target="_blank" rel="noreferrer">
                    실행 #{r.number} 보기 ↗
                  </a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="admin-feat__desc admin-upd__note">
        같은 달의 PR 은 하나로 이어집니다(다시 실행하면 내용 갱신). 실패는 제품 수 급감·사진/자료 대량 소실 같은 안전 검사나 테스트에서 멈춘 것이라 사이트는 그대로입니다.
      </p>
    </section>
  );
}
