/**
 * 관리자 '담당·일정' (2026-12-03) — 기기 종류·제품마다 전력상품전략팀 담당자, 제품 담당 팀·담당자, 단계, 목표 시기, 개발 마일스톤을 입력.
 * 저장소·사이트가 공개라 '사내 열람 비밀번호'로 암호화해 src/data/product-mgmt.enc.json 으로 올린다 (평문은 어디에도 저장하지 않음).
 * 관리자 화면은 운영 담당 전용 — 한국어만.
 */
import { useMemo, useState } from 'react';
import { getSourceData } from '../../data/load';
import { COVERAGE_LABELS } from '../../lib/schema';
import { MIN_PASSWORD_LEN, decryptJson, encryptJson } from '../../lib/mgmt/crypto';
import {
  MILESTONE_STATUS,
  MILESTONE_TEMPLATE,
  MgmtFileSchema,
  STAGES,
  STAGE_LABEL,
  emptyMgmt,
  loadEncFile,
  type MgmtEntry,
  type MgmtFile,
  type Milestone,
} from '../../lib/mgmt/model';
import { todayIso } from '../../lib/labels';

const STATUS_KO: Record<(typeof MILESTONE_STATUS)[number], string> = { done: '완료', doing: '진행 중', planned: '예정', hold: '보류' };
type Kind = 'equipment' | 'products';
const newId = () => Math.random().toString(36).slice(2, 9);

export default function MgmtEditor({ onPublish }: { onPublish: (files: Record<string, string>) => void }) {
  const data = getSourceData();
  const [file, setFile] = useState<MgmtFile | null>(null);
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const [phase, setPhase] = useState<'start' | 'open'>('start');
  const [exists, setExists] = useState<boolean | null>(null);
  const [error, setError] = useState('');
  const [kind, setKind] = useState<Kind>('equipment');
  const [sel, setSel] = useState<string>('');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);

  if (exists === null) void loadEncFile().then((f) => setExists(!!f), () => setExists(false));

  const items = useMemo(() => {
    const rank = (c: string) => (c === 'developing' ? 0 : c === 'partial' ? 1 : c === 'owned' ? 2 : 3);
    if (kind === 'equipment')
      return [...data.equipmentTypes]
        .filter((e) => e.coverage !== 'na')
        .sort((a, b) => rank(a.coverage) - rank(b.coverage) || a.name.localeCompare(b.name, 'ko'))
        .map((e) => ({ id: e.id, label: `${e.abbr ? `${e.abbr} ` : ''}${e.name}`, sub: COVERAGE_LABELS[e.coverage] }));
    return data.products.map((p) => ({ id: p.id, label: p.name, sub: p.id }));
  }, [data, kind]);
  const shown = items.filter((i) => !q || `${i.label} ${i.id}`.toLowerCase().includes(q.toLowerCase())).slice(0, 200);
  const entry: MgmtEntry | undefined = file && sel ? file[kind][sel] : undefined;

  const update = (patch: Partial<MgmtEntry>) => {
    if (!file || !sel) return;
    const cur: MgmtEntry = file[kind][sel] ?? { milestones: [] };
    setFile({ ...file, [kind]: { ...file[kind], [sel]: { ...cur, ...patch, updatedAt: todayIso() } } });
    setDirty(true);
  };
  const setMs = (ms: Milestone[]) => update({ milestones: ms });

  if (phase === 'start')
    return (
      <section className="admin-feat" data-testid="admin-mgmt">
        <h2>담당·일정</h2>
        <p className="admin-feat__desc">
          기기·제품마다 <b>전력상품전략팀 담당자</b>, <b>제품 담당 팀·담당자</b>, 단계, 목표 시기, <b>개발 마일스톤</b>을 입력합니다. 저장소와 사이트가 공개라
          <b> 사내 열람 비밀번호로 암호화</b>해 올리고, 사이트에서는 그 비밀번호를 아는 사람만 '사내 정보 열기'로 봅니다(고객 보기에서는 숨김).
          개인 휴대폰 번호 같은 민감한 연락처는 넣지 마세요.
        </p>
        {exists === null ? (
          <p>확인 중…</p>
        ) : (
          <form
            className="admin-mgmt__start"
            onSubmit={async (e) => {
              e.preventDefault();
              setError('');
              setBusy(true);
              try {
                if (exists) {
                  const f = await loadEncFile();
                  setFile(MgmtFileSchema.parse(await decryptJson(f!, password)));
                } else {
                  if (password.length < MIN_PASSWORD_LEN) throw new Error(`열람 비밀번호는 ${MIN_PASSWORD_LEN}자 이상이어야 합니다`);
                  if (password !== password2) throw new Error('두 비밀번호가 다릅니다');
                  setFile(emptyMgmt());
                }
                setPhase('open');
              } catch (err) {
                setError(err instanceof Error ? err.message : String(err));
              }
              setBusy(false);
            }}
          >
            <p>{exists ? '등록된 정보가 있습니다. 사내 열람 비밀번호로 열어 편집합니다.' : `아직 등록된 정보가 없습니다. 사내 열람 비밀번호(${MIN_PASSWORD_LEN}자 이상)를 정해 새로 만듭니다 — 이 비밀번호를 담당자들에게 따로 알려 주세요.`}</p>
            <label>
              사내 열람 비밀번호 <input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} data-testid="admin-mgmt-password" />
            </label>
            {!exists && (
              <label>
                한 번 더 <input type="password" autoComplete="new-password" value={password2} onChange={(e) => setPassword2(e.target.value)} data-testid="admin-mgmt-password2" />
              </label>
            )}
            <button type="submit" className="btn btn--primary" disabled={!password || busy} data-testid="admin-mgmt-open">
              {exists ? '열기' : '새로 만들기'}
            </button>
            {error && <p className="admin-mgmt__error" role="alert">{error}</p>}
          </form>
        )}
      </section>
    );

  const count = file ? Object.keys(file.equipment).length + Object.keys(file.products).length : 0;
  return (
    <section className="admin-feat admin-mgmt" data-testid="admin-mgmt">
      <h2>
        담당·일정 <small>등록 {count}건{dirty ? ' · 반영 안 된 변경 있음' : ''}</small>
      </h2>
      <div className="admin-mgmt__grid">
        <div className="admin-mgmt__list">
          <div role="tablist" className="admin-mgmt__kinds">
            {(['equipment', 'products'] as Kind[]).map((k) => (
              <button key={k} type="button" role="tab" aria-selected={kind === k} className={kind === k ? 'is-on' : ''} onClick={() => { setKind(k); setSel(''); }}>
                {k === 'equipment' ? '기기 종류' : '제품'}
              </button>
            ))}
          </div>
          <input type="search" placeholder="이름·id 찾기" value={q} onChange={(e) => setQ(e.target.value)} data-testid="admin-mgmt-search" />
          <ul>
            {shown.map((i) => (
              <li key={i.id}>
                <button type="button" className={sel === i.id ? 'is-on' : ''} onClick={() => setSel(i.id)} data-testid={`admin-mgmt-item-${i.id}`}>
                  <span>{i.label}</span>
                  <small>
                    {i.sub}
                    {file?.[kind][i.id] ? ' · 등록됨' : ''}
                  </small>
                </button>
              </li>
            ))}
          </ul>
        </div>
        <div className="admin-mgmt__form">
          {!sel ? (
            <p>왼쪽에서 기기 종류나 제품을 고르세요. 개발 중 기기가 맨 위에 있습니다.</p>
          ) : (
            <>
              <h3>{items.find((i) => i.id === sel)?.label}</h3>
              <fieldset>
                <legend>전력상품전략팀 담당</legend>
                <label>이름 <input value={entry?.strategy?.name ?? ''} onChange={(e) => update({ strategy: e.target.value ? { name: e.target.value, team: '전력상품전략팀', contact: entry?.strategy?.contact } : undefined })} data-testid="admin-mgmt-strategy" /></label>
                <label>연락 (사내 메신저 등) <input value={entry?.strategy?.contact ?? ''} onChange={(e) => entry?.strategy && update({ strategy: { ...entry.strategy, contact: e.target.value || undefined } })} /></label>
              </fieldset>
              <fieldset>
                <legend>제품 담당</legend>
                <label>팀 <input value={entry?.productTeam?.team ?? ''} onChange={(e) => update({ productTeam: e.target.value ? { team: e.target.value, owner: entry?.productTeam?.owner } : undefined })} data-testid="admin-mgmt-team" /></label>
                <label>담당자 <input value={entry?.productTeam?.owner?.name ?? ''} onChange={(e) => entry?.productTeam && update({ productTeam: { ...entry.productTeam, owner: e.target.value ? { name: e.target.value, contact: entry.productTeam.owner?.contact } : undefined } })} /></label>
                <label>연락 <input value={entry?.productTeam?.owner?.contact ?? ''} onChange={(e) => entry?.productTeam?.owner && update({ productTeam: { ...entry.productTeam, owner: { ...entry.productTeam.owner, contact: e.target.value || undefined } } })} /></label>
              </fieldset>
              <fieldset>
                <legend>단계·시기</legend>
                <label>
                  단계
                  <select value={entry?.stage ?? ''} onChange={(e) => update({ stage: (e.target.value || undefined) as MgmtEntry['stage'] })} data-testid="admin-mgmt-stage">
                    <option value="">—</option>
                    {STAGES.map((s) => (
                      <option key={s} value={s}>{STAGE_LABEL[s]}</option>
                    ))}
                  </select>
                </label>
                <label>목표 시기 (YYYY-MM) <input value={entry?.target ?? ''} placeholder="2027-06" onChange={(e) => update({ target: e.target.value || undefined })} /></label>
                <label className="admin-mgmt__wide">메모 <input value={entry?.note ?? ''} onChange={(e) => update({ note: e.target.value || undefined })} /></label>
              </fieldset>
              <fieldset>
                <legend>개발 마일스톤</legend>
                <table className="admin-mgmt__ms">
                  <thead>
                    <tr><th>단계</th><th>목표 (YYYY-MM)</th><th>상태</th><th>완료일</th><th>메모</th><th /></tr>
                  </thead>
                  <tbody>
                    {(entry?.milestones ?? []).map((m, i, arr) => {
                      const set = (p: Partial<Milestone>) => setMs(arr.map((x, j) => (j === i ? { ...x, ...p } : x)));
                      return (
                        <tr key={m.id}>
                          <td><input value={m.label} onChange={(e) => set({ label: e.target.value })} aria-label="단계 이름" /></td>
                          <td><input value={m.date ?? ''} placeholder="2027-03" onChange={(e) => set({ date: /^\d{4}-\d{2}(-\d{2})?$/.test(e.target.value) ? e.target.value : e.target.value ? m.date : undefined })} aria-label="목표 시기" /></td>
                          <td>
                            <select value={m.status} onChange={(e) => set({ status: e.target.value as Milestone['status'] })} aria-label="상태">
                              {MILESTONE_STATUS.map((s) => (
                                <option key={s} value={s}>{STATUS_KO[s]}</option>
                              ))}
                            </select>
                          </td>
                          <td><input value={m.doneAt ?? ''} placeholder={m.status === 'done' ? '2026-11' : ''} onChange={(e) => set({ doneAt: /^\d{4}-\d{2}(-\d{2})?$/.test(e.target.value) ? e.target.value : undefined })} aria-label="완료일" /></td>
                          <td><input value={m.note ?? ''} onChange={(e) => set({ note: e.target.value || undefined })} aria-label="메모" /></td>
                          <td className="admin-mgmt__msbtns">
                            <button type="button" disabled={i === 0} onClick={() => { const n = [...arr]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; setMs(n); }} aria-label="위로">▲</button>
                            <button type="button" disabled={i === arr.length - 1} onClick={() => { const n = [...arr]; [n[i + 1], n[i]] = [n[i], n[i + 1]]; setMs(n); }} aria-label="아래로">▼</button>
                            <button type="button" onClick={() => setMs(arr.filter((_, j) => j !== i))} aria-label="지우기">✕</button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                <div className="admin-feat__btns">
                  <button type="button" className="btn btn--secondary btn--sm" onClick={() => setMs([...(entry?.milestones ?? []), { id: newId(), label: '새 단계', status: 'planned' }])} data-testid="admin-mgmt-add-ms">
                    마일스톤 추가
                  </button>
                  {!(entry?.milestones ?? []).length && (
                    <button type="button" className="btn btn--secondary btn--sm" onClick={() => setMs(MILESTONE_TEMPLATE.map((label) => ({ id: newId(), label, status: 'planned' as const })))} data-testid="admin-mgmt-template">
                      기본 틀 넣기 (착수·시제품·인증·출시)
                    </button>
                  )}
                  {entry && (
                    <button
                      type="button"
                      className="btn btn--secondary btn--sm"
                      onClick={() => {
                        if (!file || !window.confirm('이 항목의 담당·일정 정보를 모두 지울까요?')) return;
                        const next = { ...file[kind] };
                        delete next[sel];
                        setFile({ ...file, [kind]: next });
                        setDirty(true);
                      }}
                    >
                      이 항목 정보 지우기
                    </button>
                  )}
                </div>
              </fieldset>
            </>
          )}
        </div>
      </div>
      <div className="admin-mgmt__publish">
        <p className="admin-feat__desc">'사이트에 반영'을 누르면 지금 열람 비밀번호로 암호화한 파일을 올립니다. 비밀번호를 바꾸려면 아래에 새 비밀번호를 넣으세요.</p>
        <label>
          새 열람 비밀번호 (선택, {MIN_PASSWORD_LEN}자 이상) <input type="password" autoComplete="new-password" value={password2} onChange={(e) => setPassword2(e.target.value)} />
        </label>
        <button
          type="button"
          className="btn btn--primary"
          disabled={!dirty && !password2}
          data-testid="admin-mgmt-publish"
          onClick={async () => {
            setError('');
            try {
              const pw = password2 || password;
              const enc = await encryptJson(MgmtFileSchema.parse(file), pw);
              if (password2) setPassword(password2);
              setDirty(false);
              onPublish({ 'product-mgmt.enc.json': JSON.stringify(enc, null, 2) + '\n' });
            } catch (err) {
              setError(err instanceof Error ? err.message : String(err));
            }
          }}
        >
          사이트에 반영
        </button>
        {error && <p className="admin-mgmt__error" role="alert">{error}</p>}
      </div>
    </section>
  );
}
