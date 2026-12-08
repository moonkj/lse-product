/**
 * 월간 자동 갱신(.github/workflows/monthly-update.yml) 실행 이력 — 관리자 '자동 갱신' 화면 (2026-12-08)
 * 공개 저장소라 GitHub API 를 키 없이 읽는다(IP 당 시간 60회 한도). 실행마다 결과 요약은 그 실행 화면(Summary)에 있다.
 * 변경이 있던 달은 auto/monthly-update-YYYY-MM 브랜치의 PR 로 이어 준다.
 */
export const UPDATE_REPO = 'moonkj/lse-product';
export const UPDATE_WORKFLOW = 'monthly-update.yml';
const API = 'https://api.github.com';

export interface GhRun {
  id: number;
  run_number: number;
  event: string;
  status: string;
  conclusion: string | null;
  created_at: string;
  run_started_at?: string;
  updated_at: string;
  html_url: string;
}
export interface GhPull {
  number: number;
  state: string;
  merged_at: string | null;
  html_url: string;
  head: { ref: string };
}

export type RunResult = 'running' | 'changed' | 'unchanged' | 'failed' | 'cancelled';
export interface UpdateRow {
  id: number;
  number: number;
  startedAt: string;
  /** 'YYYY-MM' (한국 시간) — PR 브랜치 이름과 같은 기준 */
  month: string;
  trigger: '예약' | '수동' | string;
  result: RunResult;
  minutes?: number;
  runUrl: string;
  pr?: { number: number; url: string; state: '열림' | '병합됨' | '닫힘' };
}

const kstMonth = (iso: string) => new Date(Date.parse(iso) + 9 * 3600_000).toISOString().slice(0, 7);

/** 실행 목록 + PR 목록 → 화면 행 (최신 먼저) */
export function summarizeRuns(runs: GhRun[], pulls: GhPull[]): UpdateRow[] {
  const prByMonth = new Map<string, GhPull>();
  for (const p of pulls) {
    const m = /^auto\/monthly-update-(\d{4}-\d{2})$/.exec(p.head?.ref ?? '');
    if (m && !prByMonth.has(m[1])) prByMonth.set(m[1], p);
  }
  return [...runs]
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
    .map((r) => {
      const startedAt = r.run_started_at ?? r.created_at;
      const month = kstMonth(startedAt);
      const p = prByMonth.get(month);
      let result: RunResult;
      if (r.status !== 'completed') result = 'running';
      else if (r.conclusion === 'success') result = p ? 'changed' : 'unchanged';
      else if (r.conclusion === 'cancelled' || r.conclusion === 'skipped') result = 'cancelled';
      else result = 'failed';
      const minutes = r.status === 'completed' ? Math.max(1, Math.round((Date.parse(r.updated_at) - Date.parse(startedAt)) / 60000)) : undefined;
      return {
        id: r.id,
        number: r.run_number,
        startedAt,
        month,
        trigger: r.event === 'schedule' ? '예약' : r.event === 'workflow_dispatch' ? '수동' : r.event,
        result,
        minutes,
        runUrl: r.html_url,
        ...(p ? { pr: { number: p.number, url: p.html_url, state: p.merged_at ? '병합됨' : p.state === 'open' ? '열림' : '닫힘' } } : {}),
      } satisfies UpdateRow;
    });
}

export const RESULT_LABEL: Record<RunResult, string> = {
  running: '진행 중',
  changed: '변경 있음 → PR',
  unchanged: '확인 완료 · 변경 없음',
  failed: '실패 (안전 검사·테스트·수집 오류 — 실행 화면 확인)',
  cancelled: '취소됨',
};

/** GitHub 에서 최근 실행 12개와 PR 목록을 읽는다 */
export async function fetchUpdateHistory(fetchFn: typeof fetch = fetch): Promise<UpdateRow[]> {
  const get = async (path: string) => {
    const res = await fetchFn(`${API}/repos/${UPDATE_REPO}${path}`, { headers: { Accept: 'application/vnd.github+json' } });
    if (res.status === 403 || res.status === 429) throw new Error('GitHub 조회 한도(시간당 60회)를 넘었습니다. 잠시 뒤 다시 시도하세요.');
    if (!res.ok) throw new Error(`GitHub 응답 ${res.status}`);
    return res.json();
  };
  const [runs, pulls] = await Promise.all([
    get(`/actions/workflows/${UPDATE_WORKFLOW}/runs?per_page=12`),
    get('/pulls?state=all&per_page=50&sort=created&direction=desc'),
  ]);
  return summarizeRuns((runs as { workflow_runs?: GhRun[] }).workflow_runs ?? [], Array.isArray(pulls) ? (pulls as GhPull[]) : []);
}
