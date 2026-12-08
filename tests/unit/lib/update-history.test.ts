/** 월간 자동 갱신 이력 (관리자 '자동 갱신', 2026-12-08) */
import { describe, expect, it } from 'vitest';
import { fetchUpdateHistory, summarizeRuns, type GhPull, type GhRun } from '../../../src/lib/updateHistory';

const run = (o: Partial<GhRun>): GhRun => ({
  id: 1, run_number: 1, event: 'schedule', status: 'completed', conclusion: 'success',
  created_at: '2026-12-01T19:17:00Z', run_started_at: '2026-12-01T19:17:00Z', updated_at: '2026-12-01T19:57:00Z',
  html_url: 'https://github.com/x/runs/1', ...o,
});
const pr = (ref: string, o: Partial<GhPull> = {}): GhPull => ({ number: 9, state: 'open', merged_at: null, html_url: 'https://github.com/x/pull/9', head: { ref }, ...o });

describe('summarizeRuns', () => {
  it('성공 + 그 달(한국 시간) PR 있음 → 변경 있음, PR 연결 / 예약 실행 40분', () => {
    // 2026-12-01 19:17 UTC = 12-02 04:17 KST → 2026-12
    const [r] = summarizeRuns([run({})], [pr('auto/monthly-update-2026-12')]);
    expect(r).toMatchObject({ result: 'changed', month: '2026-12', trigger: '예약', minutes: 40, pr: { number: 9, state: '열림' } });
  });
  it('성공 + PR 없음 → 확인 완료·변경 없음', () => {
    expect(summarizeRuns([run({})], [pr('auto/monthly-update-2026-11'), pr('feature/x')])[0]).toMatchObject({ result: 'unchanged' });
    expect(summarizeRuns([run({})], [])[0].pr).toBeUndefined();
  });
  it('실패·취소·진행 중, 수동 실행, 병합된 PR, 최신 먼저', () => {
    const rows = summarizeRuns(
      [
        run({ id: 1, conclusion: 'failure', created_at: '2026-10-01T00:00:00Z', run_started_at: '2026-10-01T00:00:00Z' }),
        run({ id: 2, event: 'workflow_dispatch', status: 'in_progress', conclusion: null, created_at: '2026-12-08T07:00:00Z', run_started_at: '2026-12-08T07:00:00Z' }),
        run({ id: 3, conclusion: 'cancelled', created_at: '2026-11-01T00:00:00Z', run_started_at: '2026-11-01T00:00:00Z' }),
      ],
      [pr('auto/monthly-update-2026-12', { merged_at: '2026-12-09T00:00:00Z', state: 'closed' })],
    );
    expect(rows.map((r) => r.id)).toEqual([2, 3, 1]);
    expect(rows[0]).toMatchObject({ result: 'running', trigger: '수동', minutes: undefined });
    expect(rows[1].result).toBe('cancelled');
    expect(rows[2].result).toBe('failed');
  });
});

describe('fetchUpdateHistory', () => {
  it('GitHub 실행·PR 목록을 읽어 행으로, 한도 초과는 알기 쉬운 오류', async () => {
    const ok = (async (url: string) =>
      new Response(JSON.stringify(String(url).includes('/runs') ? { workflow_runs: [run({})] } : [pr('auto/monthly-update-2026-12', { merged_at: '2026-12-03T00:00:00Z' })]), { status: 200 })) as unknown as typeof fetch;
    const rows = await fetchUpdateHistory(ok);
    expect(rows[0]).toMatchObject({ result: 'changed', pr: { state: '병합됨' } });
    const limited = (async () => new Response('{}', { status: 403 })) as unknown as typeof fetch;
    await expect(fetchUpdateHistory(limited)).rejects.toThrow(/한도/);
  });
});
