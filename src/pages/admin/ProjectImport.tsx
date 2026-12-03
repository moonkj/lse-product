/**
 * 파일로 채우기 (2026-12-04 사용자: 제품 고르고 과제요약서 ppt·pdf 를 넣으면 과제 내용 자동 입력, 예정 일정으로 판단,
 *   "과제요약서로 한정하지 않아도 됨 — 관련 파일 넣어서 작성할 수도" → 사양서·일정표·회의록 등 여러 파일을 한꺼번에, 파일마다 분석해 합침)
 * 파일은 브라우저 안에서만 읽고(서버·외부 AI 로 보내지 않음), 찾은 내용을 항목별로 보여 준 뒤 고른 것만 넣는다.
 * 관리자 화면 전용 — 한국어만.
 */
import { useMemo, useState } from 'react';
import { PROJECT_FILE_ACCEPT, readProjectFile } from '../../lib/counter/fileText';
import { extractProject, mergeExtracts, shiftGuessedYears, type ProjectExtract } from '../../lib/mgmt/extract';
import { HEALTH_LABEL, STAGE_LABEL, type Member, type MgmtEntry, type Milestone, type Risk } from '../../lib/mgmt/model';

const STATUS_KO: Record<Milestone['status'], string> = { done: '완료', doing: '진행 중', planned: '예정', hold: '보류' };
const newId = () => Math.random().toString(36).slice(2, 9);

export type ImportPatch = Partial<MgmtEntry> & { name?: string };

type RowKey = 'name' | 'stage' | 'health' | 'target' | 'summary' | 'goals' | 'customers' | 'competitors' | 'team' | 'owner' | 'members' | 'milestones' | 'risks' | 'link';

export default function ProjectImport({
  entry,
  customName,
  onApply,
  onClose,
}: {
  entry: MgmtEntry;
  /** 직접 추가한 기기·과제면 지금 이름 (과제명으로 바꿀 수 있게) */
  customName?: string;
  onApply: (patch: ImportPatch, summary: string) => void;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  /** 읽은 파일 이름들 (자료 목록에 넣을 이름) */
  const [names, setNames] = useState<string[]>([]);
  const [readNote, setReadNote] = useState('');
  const [base, setX] = useState<ProjectExtract | null>(null);
  // 달만 있는 일정표(1~12)는 연도를 문서 날짜로 짐작 — 관리자가 바꿀 수 있게
  const [yearDelta, setYearDelta] = useState(0);
  const x = useMemo(() => (base ? shiftGuessedYears(base, yearDelta) : null), [base, yearDelta]);
  const [pick, setPick] = useState<Partial<Record<RowKey, boolean>>>({});
  const [msMode, setMsMode] = useState<'replace' | 'append'>('replace');

  const read = async (files: File[]) => {
    if (!files.length) return;
    setBusy(true);
    setError('');
    setX(null);
    try {
      const results: ProjectExtract[] = [];
      const ok: string[] = [];
      const notes: string[] = [];
      const fails: string[] = [];
      for (const f of files) {
        try {
          const ft = await readProjectFile(f);
          if (!ft.text.trim()) {
            fails.push(`${f.name}: 글자 없음(그림·스캔본)`);
            continue;
          }
          results.push(extractProject(ft.text, undefined, { layout: ft.layout, fileName: f.name }));
          ok.push(f.name);
          if (ft.pages && ft.readPages && ft.readPages < ft.pages) notes.push(`${f.name} 앞 ${ft.readPages}쪽만 읽음`);
        } catch (err) {
          fails.push(`${f.name}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      if (fails.length) setError(`읽지 못한 파일 — ${fails.join(' / ')}`);
      if (!results.length) {
        setBusy(false);
        return;
      }
      const r = results.length === 1 ? results[0] : mergeExtracts(results);
      setNames(ok);
      setReadNote(notes.join(', '));
      setX(r);
      setYearDelta(0);
      // 지금 비어 있는 항목은 기본으로 넣기, 이미 값이 있으면 기본은 그대로 두기
      setPick({
        name: !!customName && !!r.name && r.name !== customName,
        stage: !!r.stage && !entry.stage,
        health: !!r.health && !entry.health,
        target: !!r.target && !entry.target,
        summary: !!r.summary && !entry.summary,
        goals: !!r.goals && !entry.goals,
        customers: !!r.customers && !entry.customers,
        competitors: !!r.competitors && !entry.competitors,
        team: !!r.team && !entry.productTeam?.team,
        owner: !!r.owner && !entry.productTeam?.owner,
        members: r.members.length > 0,
        milestones: r.milestones.length > 0 && entry.milestones.length === 0,
        risks: r.risks.length > 0,
        link: true,
      });
      setMsMode(entry.milestones.length ? 'append' : 'replace');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
    setBusy(false);
  };

  const apply = () => {
    if (!x) return;
    const p: ImportPatch = {};
    const done: string[] = [];
    if (pick.name && x.name) ((p.name = x.name), done.push('과제명'));
    if (pick.stage && x.stage) ((p.stage = x.stage), done.push('제품 단계'));
    if (pick.health && x.health) ((p.health = x.health), done.push('진행 상태'));
    if (pick.target && x.target) ((p.target = x.target), done.push('목표 시기'));
    if (pick.summary && x.summary) ((p.summary = x.summary), done.push('개요'));
    if (pick.goals && x.goals) ((p.goals = x.goals), done.push('개발 목표'));
    if (pick.customers && x.customers) ((p.customers = x.customers), done.push('대상 고객'));
    if (pick.competitors && x.competitors) ((p.competitors = x.competitors), done.push('경쟁 제품'));
    if ((pick.team && x.team) || (pick.owner && x.owner)) {
      const team = pick.team && x.team ? x.team : entry.productTeam?.team || x.team || '미정';
      p.productTeam = { team, ...(pick.owner && x.owner ? { owner: { name: x.owner } } : entry.productTeam?.owner ? { owner: entry.productTeam.owner } : {}) };
      done.push('제품 담당');
    }
    if (pick.members && x.members.length) {
      const have = new Set(entry.members.map((m) => m.name));
      p.members = [...entry.members, ...x.members.filter((m: Member) => !have.has(m.name))];
      done.push(`참여자 ${x.members.length}명`);
    }
    if (pick.milestones && x.milestones.length) {
      const ms: Milestone[] = x.milestones.map((m) => ({
        id: newId(),
        label: m.label,
        status: m.status,
        ...(m.start ? { start: m.start } : {}),
        ...(m.date ? { date: m.date } : {}),
        ...(m.status === 'done' && m.date ? { doneAt: m.date } : {}),
        ...(m.progress !== undefined ? { progress: m.progress } : {}),
        ...(m.note ? { note: m.note } : {}),
      }));
      p.milestones = msMode === 'replace' ? ms : [...entry.milestones, ...ms];
      // 진행도는 마일스톤으로 자동 계산 (직접 넣은 값이 있으면 지움)
      p.progress = undefined;
      done.push(`마일스톤 ${ms.length}개`);
    }
    if (pick.risks && x.risks.length) {
      const have = new Set(entry.risks.map((r) => r.text));
      p.risks = [...entry.risks, ...x.risks.filter((t) => !have.has(t)).map((text): Risk => ({ id: newId(), text, level: 'mid', status: 'open' }))];
      done.push(`이슈 ${x.risks.length}건`);
    }
    if (pick.link && names.length) {
      const add = names.filter((n) => !entry.links.some((l) => l.url === n)).map((n) => ({ label: '관련 파일', url: n }));
      if (add.length) p.links = [...entry.links, ...add];
      done.push(`자료 목록 ${names.length}개`);
    }
    onApply(p, done.join(', '));
  };

  const Row = ({ k, label, value, current }: { k: RowKey; label: string; value?: string; current?: string }) =>
    value ? (
      <tr>
        <td>
          <input
            type="checkbox"
            checked={!!pick[k]}
            onChange={(ev) => setPick({ ...pick, [k]: ev.target.checked })}
            aria-label={`${label} 넣기`}
            data-testid={`admin-import-pick-${k}`}
          />
        </td>
        <th scope="row">{label}</th>
        <td className="admin-import__val">{value}</td>
        <td className="admin-import__cur">{current ? `지금: ${current.length > 60 ? current.slice(0, 60) + '…' : current}` : '비어 있음'}</td>
      </tr>
    ) : null;

  const found = x
    ? [x.name, x.summary, x.goals, x.customers, x.competitors, x.team, x.owner, x.target].filter(Boolean).length + x.members.length + x.milestones.length + x.risks.length
    : 0;

  return (
    <div className="admin-mgmt__card admin-import" data-testid="admin-import">
      <div className="admin-import__head">
        <b>파일로 채우기</b>
        <span className="admin-mgmt__hint">
          과제요약서·사양서·일정표·회의록 등 관련 파일 여러 개를 한꺼번에 넣어도 됩니다 (PowerPoint .pptx·PDF·Word·Excel·CSV·TXT). 파일은 이 브라우저 안에서만 읽고 어디로도 보내지
          않습니다.
        </span>
        <button type="button" className="btn btn--secondary btn--sm" onClick={onClose} style={{ marginLeft: 'auto' }}>
          닫기
        </button>
      </div>
      <label
        className="admin-import__drop"
        onDragOver={(ev) => ev.preventDefault()}
        onDrop={(ev) => {
          ev.preventDefault();
          void read([...ev.dataTransfer.files]);
        }}
      >
        <input type="file" accept={PROJECT_FILE_ACCEPT} multiple onChange={(ev) => void read([...(ev.target.files ?? [])])} data-testid="admin-import-file" />
        <span>
          {busy
            ? '읽는 중…'
            : names.length
              ? `읽은 파일 ${names.length}개: ${names.join(', ')}${readNote ? ` (${readNote})` : ''} — 다른 파일을 놓거나 눌러서 다시 고르기`
              : '여기에 관련 파일을 끌어 놓거나 눌러서 고르세요 (여러 개 가능)'}
        </span>
      </label>
      {error && (
        <p className="admin-mgmt__error" role="alert">
          {error}
        </p>
      )}
      {x && (
        <>
          <p className="admin-mgmt__hint" data-testid="admin-import-found">
            {found
              ? `찾은 내용 ${found}개 — 넣을 것만 고르세요. 이미 값이 있는 항목은 기본으로 그대로 둡니다.`
              : '알아볼 수 있는 항목을 찾지 못했습니다. 과제명·개발 목표·추진 일정 같은 항목 이름이나 날짜가 적힌 파일인지 확인해 주세요.'}
            {x.periodStart && ` 과제 기간 ${x.periodStart} ~ ${x.periodEnd}.`}
            {x.docDate && ` 문서 작성 ${x.docDate}.`}
          </p>
          <table className="admin-import__tbl">
            <tbody>
              {customName !== undefined && <Row k="name" label="과제명 (이름)" value={x.name} current={customName} />}
              <Row k="stage" label="제품 단계" value={x.stage && `${STAGE_LABEL[x.stage]} (일정으로 판단)`} current={entry.stage && STAGE_LABEL[entry.stage]} />
              <Row k="health" label="진행 상태" value={x.health && `${HEALTH_LABEL[x.health]} (파일에 지연 문구가 있음)`} current={entry.health && HEALTH_LABEL[entry.health]} />
              <Row k="target" label="목표 시기" value={x.target} current={entry.target} />
              <Row k="summary" label="개요" value={x.summary} current={entry.summary} />
              <Row k="goals" label="개발 목표·사양" value={x.goals} current={entry.goals} />
              <Row k="customers" label="대상 고객" value={x.customers} current={entry.customers} />
              <Row k="competitors" label="경쟁 제품" value={x.competitors} current={entry.competitors} />
              <Row k="team" label="제품 담당 팀" value={x.team} current={entry.productTeam?.team} />
              <Row k="owner" label="담당자(과제 책임자)" value={x.owner} current={entry.productTeam?.owner?.name} />
              <Row
                k="members"
                label={`참여자 ${x.members.length}명`}
                value={x.members.length ? x.members.map((m) => `${m.name}${m.role ? `(${m.role})` : ''}`).join(', ') : undefined}
                current={entry.members.length ? `${entry.members.length}명 (겹치지 않는 사람만 더함)` : undefined}
              />
              <Row
                k="risks"
                label={`이슈·위험 ${x.risks.length}건`}
                value={x.risks.length ? x.risks.join(' / ') : undefined}
                current={entry.risks.length ? `${entry.risks.length}건 (뒤에 더함)` : undefined}
              />
              <Row k="link" label="자료 목록에 추가" value={names.length ? names.join(', ') : undefined} />
            </tbody>
          </table>
          {x.milestones.length > 0 && (
            <fieldset className="admin-import__ms">
              <legend>
                <label>
                  <input
                    type="checkbox"
                    checked={!!pick.milestones}
                    onChange={(ev) => setPick({ ...pick, milestones: ev.target.checked })}
                    data-testid="admin-import-pick-milestones"
                  />{' '}
                  예정 일정 → 마일스톤 {x.milestones.length}개
                </label>
              </legend>
              <p className="admin-mgmt__hint">
                파일에 적힌 예정 일정과 오늘 날짜로 상태를 판단했습니다: 목표 시기가 지난 단계 = 완료, 오늘이 걸친 단계 = 진행 중(경과 기간 비율), 나머지 = 예정. 넣은 뒤 실제와
                다르면 고쳐 주세요.
                {x.progress !== undefined && ` 개발 진행도 약 ${x.progress}% (마일스톤으로 자동 계산).`} 간트 차트(화살표 일정표)는 위쪽 표시(과제착수·DV샘플·완료 등)를 그 아래 달
                칸으로 읽었습니다.
              </p>
              {x.yearGuessed !== undefined && (
                <p className="admin-mgmt__hint" data-testid="admin-import-year">
                  일정표에 달(1~12)만 있어 연도를{' '}
                  <select value={yearDelta} onChange={(ev) => setYearDelta(Number(ev.target.value))} aria-label="일정표 연도">
                    {[-2, -1, 0, 1, 2].map((d) => (
                      <option key={d} value={d}>
                        {x.yearGuessed! - yearDelta + d}년
                      </option>
                    ))}
                  </select>
                  으로 보았습니다{x.docDate ? ` (문서 작성 ${x.docDate} 기준)` : ''}. 다르면 바꾸세요.
                </p>
              )}
              <table className="admin-mgmt__ms">
                <thead>
                  <tr>
                    <th>마일스톤</th>
                    <th>시작</th>
                    <th>목표</th>
                    <th>상태(판단)</th>
                    <th>메모</th>
                  </tr>
                </thead>
                <tbody>
                  {x.milestones.map((m, i) => (
                    <tr key={i} data-testid="admin-import-ms">
                      <td>{m.label}</td>
                      <td>{m.start ?? '—'}</td>
                      <td>{m.date ?? '—'}</td>
                      <td>
                        {STATUS_KO[m.status]}
                        {m.progress !== undefined ? ` ${m.progress}%` : ''}
                      </td>
                      <td>{m.note ?? ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {entry.milestones.length > 0 && (
                <div className="admin-mgmt__radio" role="radiogroup" aria-label="기존 마일스톤">
                  <span>지금 마일스톤 {entry.milestones.length}개:</span>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={msMode === 'replace'}
                    className={`admin-mgmt__seg${msMode === 'replace' ? ' is-picked' : ''}`}
                    onClick={() => setMsMode('replace')}
                  >
                    바꾸기
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={msMode === 'append'}
                    className={`admin-mgmt__seg${msMode === 'append' ? ' is-picked' : ''}`}
                    onClick={() => setMsMode('append')}
                  >
                    뒤에 더하기
                  </button>
                </div>
              )}
            </fieldset>
          )}
          <div className="admin-feat__btns">
            <button type="button" className="btn btn--primary btn--sm" disabled={!Object.values(pick).some(Boolean)} onClick={apply} data-testid="admin-import-apply">
              고른 내용 넣기
            </button>
            <button type="button" className="btn btn--secondary btn--sm" onClick={onClose}>
              취소
            </button>
          </div>
        </>
      )}
    </div>
  );
}
