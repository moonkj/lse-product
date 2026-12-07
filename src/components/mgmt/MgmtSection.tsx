/**
 * 담당·일정 (사내 정보) — 전력상품전략팀 담당자, 제품 담당 팀, 단계, 개발 마일스톤 (2026-12-03)
 * 2026-12-04: 상세 항목(진행 상태·우선순위·개요·목표 사양·대상 고객·경쟁 제품·참여자·이슈·자료)과
 * 기기 종류 아래에 직접 추가한 기기·개발 과제를 함께 보여 줌.
 * 고객 보기에선 숨김(internal-only). 암호화 파일이 있으면 '사내 정보 열기'(열람 비밀번호) 뒤에 보임.
 */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { t } from '../../lib/i18n';
import { useMgmtHidden } from '../../lib/mgmt/visibility';
import {
  CUSTOM_KIND_LABEL,
  HEALTH_LABEL,
  PRIORITY_LABEL,
  STAGE_LABEL,
  customUnder,
  entryFor,
  liveMilestones,
  nextMilestone,
  progressOf,
  shownStatus,
  useMgmt,
  type CustomItem,
  type Milestone,
  type MgmtEntry,
  type ShownStatus,
} from '../../lib/mgmt/model';
import './mgmt.css';

const STATUS_LABEL: Record<ShownStatus, string> = { done: '완료', doing: '진행 중', planned: '예정', hold: '보류', delayed: '지연' };

export function MilestoneTimeline({ milestones, compact = false }: { milestones: Milestone[]; compact?: boolean }) {
  if (!milestones.length) return <p className="mgmt__muted">{t('등록된 마일스톤이 없습니다.')}</p>;
  return (
    <ol className={`mgmt-tl${compact ? ' mgmt-tl--compact' : ''}`} data-testid="mgmt-timeline">
      {liveMilestones(milestones).map((m) => {
        const s = shownStatus(m);
        const when = m.status === 'done' && m.doneAt ? m.doneAt : m.start && m.date ? `${m.start} → ${m.date}` : (m.date ?? t('시기 미정'));
        return (
          <li key={m.id} className={`mgmt-tl__step is-${s}`}>
            <span className="mgmt-tl__dot" aria-hidden="true" />
            <span className="mgmt-tl__label">{m.label}</span>
            <span className="mgmt-tl__meta">
              {when} · <b>{t(STATUS_LABEL[s])}</b>
              {m.progress !== undefined && m.status !== 'done' ? ` · ${m.progress}%` : ''}
              {s === 'delayed' && <span className="mgmt-tl__warn"> · {t('완료 처리 안 됨')}</span>}
            </span>
            {m.progress !== undefined && m.status !== 'done' && (
              <span className="mgmt-tl__bar" aria-hidden="true">
                <i style={{ width: `${m.progress}%` }} />
              </span>
            )}
            {!compact && m.owner && <span className="mgmt-tl__note">{t('담당 {name}', { name: m.owner })}</span>}
            {!compact && m.deliverable && <span className="mgmt-tl__note">{t('산출물: {d}', { d: m.deliverable })}</span>}
            {!compact && m.note && <span className="mgmt-tl__note">{m.note}</span>}
          </li>
        );
      })}
    </ol>
  );
}

/** 목록용 한 줄: 다음 마일스톤·진행률 */
export function NextMilestoneChip({ entry }: { entry?: MgmtEntry }) {
  const n = entry ? nextMilestone({ ...entry, milestones: liveMilestones(entry.milestones) }) : undefined;
  const p = progressOf(entry);
  if (!entry || (!n && p === undefined)) return null;
  const s = n ? shownStatus(n) : 'done';
  return (
    <span className={`mgmt-chip internal-only is-${s}`} data-testid="mgmt-next">
      {n ? t('다음: {label} ({date})', { label: n.label, date: n.date ?? t('시기 미정') }) : t('마일스톤 모두 완료')}
      {p !== undefined && ` · ${Math.round(p * 100)}%`}
    </span>
  );
}

/** 진행 상태 신호등·우선순위 배지 */
export function HealthBadges({ entry }: { entry: MgmtEntry }) {
  return (
    <>
      {entry.health && <span className={`mgmt-health is-${entry.health}`}>{t(`${HEALTH_LABEL[entry.health]}@@health`)}</span>}
      {entry.priority && <span className="mgmt-chip">{t('우선순위 {p}', { p: t(PRIORITY_LABEL[entry.priority]) })}</span>}
      {entry.stage && <span className="mgmt-chip">{t(STAGE_LABEL[entry.stage])}</span>}
    </>
  );
}

/** 개발 진행도 막대 (직접 넣은 값 또는 마일스톤 계산) */
export function ProgressBar({ value, manual }: { value: number; manual?: boolean }) {
  const pct = Math.round(value * 100);
  return (
    <div className="mgmt-progress" data-testid="mgmt-progress">
      <span className="mgmt-progress__label">{t('개발 진행도')}</span>
      <span className="mgmt-progress__bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={t('개발 진행도')}>
        <span style={{ width: `${pct}%` }} />
      </span>
      <b>{pct}%</b>
      {!manual && <span className="mgmt__muted">{t('마일스톤 기준')}</span>}
    </div>
  );
}

const person = (p?: { name: string; contact?: string }) => (p ? `${p.name}${p.contact ? ` · ${p.contact}` : ''}` : t('미지정'));

/** 한 항목의 담당·일정 상세 (상세 패널·기기·제품 화면·관리자 미리 보기 공용) */
export function EntryView({ entry, headingLevel = 4 }: { entry: MgmtEntry; headingLevel?: 4 | 5 }) {
  const H = `h${headingLevel}` as 'h4' | 'h5';
  const openRisks = entry.risks.filter((r) => r.status === 'open');
  return (
    <div className="mgmt-entry" data-testid="mgmt-entry">
      {(entry.health || entry.priority || entry.stage) && (
        <p className="mgmt-entry__badges">
          <HealthBadges entry={entry} />
        </p>
      )}
      {entry.summary && <p className="mgmt-entry__summary">{entry.summary}</p>}
      {progressOf(entry) !== undefined && <ProgressBar value={progressOf(entry)!} manual={entry.progress !== undefined} />}
      <dl className="mgmt__dl">
        <dt>{t('전력상품전략팀 담당')}</dt>
        <dd>{person(entry.strategy)}</dd>
        <dt>{t('제품 담당')}</dt>
        <dd>{entry.productTeam ? `${entry.productTeam.team}${entry.productTeam.owner ? ` · ${person(entry.productTeam.owner)}` : ''}` : t('미지정')}</dd>
        {entry.target && (
          <>
            <dt>{t('목표 시기')}</dt>
            <dd>{entry.target}</dd>
          </>
        )}
        {entry.goals && (
          <>
            <dt>{t('개발 목표·목표 사양')}</dt>
            <dd className="mgmt__pre">{entry.goals}</dd>
          </>
        )}
        {entry.customers && (
          <>
            <dt>{t('대상 고객·프로젝트')}</dt>
            <dd>{entry.customers}</dd>
          </>
        )}
        {entry.competitors && (
          <>
            <dt>{t('경쟁 제품')}</dt>
            <dd>{entry.competitors}</dd>
          </>
        )}
        {entry.members.length > 0 && (
          <>
            <dt>{t('참여자')}</dt>
            <dd>
              <ul className="mgmt__people">
                {entry.members.map((m, i) => (
                  <li key={`${m.name}-${i}`}>
                    <b>{m.name}</b>
                    {m.role ? ` · ${m.role}` : ''}
                    {m.team ? ` · ${m.team}` : ''}
                    {m.contact ? ` · ${m.contact}` : ''}
                  </li>
                ))}
              </ul>
            </dd>
          </>
        )}
      </dl>
      {entry.milestones.length > 0 && (
        <>
          <H className="mgmt__sub">{t('개발 일정')}</H>
          <MilestoneTimeline milestones={entry.milestones} />
        </>
      )}
      {openRisks.length > 0 && (
        <>
          <H className="mgmt__sub">{t('이슈·위험 {n}', { n: openRisks.length })}</H>
          <ul className="mgmt__risks">
            {openRisks.map((r) => (
              <li key={r.id} className={`is-${r.level}`}>
                <span className="mgmt-chip">{t(PRIORITY_LABEL[r.level])}</span> {r.text}
                {r.owner && <span className="mgmt__muted"> · {r.owner}</span>}
                {r.due && <span className="mgmt__muted"> · {t('기한 {d}', { d: r.due })}</span>}
              </li>
            ))}
          </ul>
        </>
      )}
      {entry.links.length > 0 && (
        <>
          <H className="mgmt__sub">{t('관련 자료')}</H>
          <ul className="mgmt__links">
            {entry.links.map((l, i) => (
              <li key={`${l.url}-${i}`}>
                {/^https?:\/\//.test(l.url) ? (
                  <a href={l.url} target="_blank" rel="noopener noreferrer">
                    {l.label}
                  </a>
                ) : (
                  <span>
                    {l.label} — {l.url}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {entry.note && <p className="mgmt__note">{entry.note}</p>}
      {entry.updatedAt && <p className="mgmt__muted">{t('갱신 {date}{by}', { date: entry.updatedAt, by: entry.updatedBy ? ` · ${entry.updatedBy}` : '' })}</p>}
    </div>
  );
}

/** 기기 종류 아래 직접 추가한 기기·개발 과제 카드 */
function CustomCard({ item }: { item: CustomItem }) {
  return (
    <details className="mgmt-custom" data-testid="mgmt-custom">
      <summary>
        <b>{item.name}</b>
        {item.abbr && <span className="mgmt__muted"> {item.abbr}</span>}
        <span className="mgmt-chip">{t(CUSTOM_KIND_LABEL[item.kind])}</span>
        <HealthBadges entry={item} />
        <NextMilestoneChip entry={item} />
      </summary>
      <EntryView entry={item} headingLevel={5} />
    </details>
  );
}

export function UnlockForm() {
  const unlock = useMgmt((s) => s.unlock);
  const error = useMgmt((s) => s.error);
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="mgmt__unlock"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        await unlock(pw);
        setBusy(false);
        setPw('');
      }}
    >
      <label>
        <span>{t('사내 열람 비밀번호')}</span>
        <input type="password" autoComplete="off" value={pw} onChange={(e) => setPw(e.target.value)} data-testid="mgmt-password" />
      </label>
      <button type="submit" className="btn btn--secondary btn--sm" disabled={!pw || busy} data-testid="mgmt-unlock">
        {busy ? t('여는 중…') : t('사내 정보 열기')}
      </button>
      {error && (
        <span className="mgmt__error" role="alert">
          {t(error)}
        </span>
      )}
    </form>
  );
}

/** 기기·제품 화면용 섹션 */
/** select: 담당자 수정 화면에서 바로 고를 항목 ('products:P01062' 처럼). 2026-12-04 사용자: 담당·일정은 제품 정보에서 보고, 담당자 수정 버튼으로 바로 고침 */
/** onlyWithEntry: 연 상태에서 이 항목 정보(또는 신규 기기)가 있을 때만 — 자사 제품이 있는 기기에도 기기 단위 일정이 있으면 보이게 (2026-12-07 SST) */
export default function MgmtSection({
  equipmentId,
  productId,
  showEmpty = false,
  select,
  onlyWithEntry = false,
}: {
  equipmentId?: string;
  productId?: string;
  showEmpty?: boolean;
  select?: string;
  onlyWithEntry?: boolean;
}) {
  const customer = useMgmtHidden();
  const status = useMgmt((s) => s.status);
  const data = useMgmt((s) => s.data);
  const check = useMgmt((s) => s.check);
  useEffect(() => {
    void check();
  }, [check]);
  // 아직 등록된 정보가 없으면 기기 화면(showEmpty)에서만 안내 — 상세 패널마다 같은 안내가 뜨지 않게
  if (customer || status === 'unknown' || (status === 'none' && !showEmpty)) return null;
  const { entry, from } = entryFor(data, { equipmentId, productId });
  // 제품 화면에서는 직접 추가한 기기 목록을 보이지 않음 (기기 종류 화면·상세 패널에서)
  const customs = equipmentId && !productId ? customUnder(data, equipmentId) : [];
  if (onlyWithEntry && (status !== 'open' || (!entry && customs.length === 0))) return null;
  return (
    <section className="mgmt internal-only" aria-labelledby="mgmt-h" data-testid="mgmt-section">
      <h3 id="mgmt-h" className="mgmt__h">
        {t('담당·일정')} <span className="mgmt__tag">{t('사내 정보')}</span>
        {status === 'open' && (
          <Link to="/mgmt-edit" state={select ? { select } : undefined} className="mgmt__edit" data-testid="mgmt-owner-edit" title={t('관리자에게 받은 수정 코드로 맡은 항목을 직접 고칩니다')}>
            ✏️ {t('담당자 수정')}
          </Link>
        )}
        {status === 'open' && (
          <Link to="/people" className="mgmt__edit" data-testid="mgmt-people-link">
            👥 {t('담당자별 보기')}
          </Link>
        )}
      </h3>
      {status === 'none' && <p className="mgmt__muted">{t('아직 등록된 담당·일정 정보가 없습니다. 관리자 화면의 담당·일정 탭에서 입력합니다.')}</p>}
      {status === 'locked' && <UnlockForm />}
      {status === 'open' && (
        <>
          {entry ? (
            <>
              {from === 'equipment' && productId && <p className="mgmt__muted">{t('이 제품의 기기 종류 정보입니다.')}</p>}
              <EntryView entry={entry} />
            </>
          ) : (
            customs.length === 0 && (
              <p className="mgmt__muted">
                {t('이 항목의 담당·일정 정보가 아직 없습니다.')}
              </p>
            )
          )}
          {customs.length > 0 && (
            <>
              <h4 className="mgmt__sub">{t('이 기기 종류의 신규 기기·개발 과제 {n}', { n: customs.length })}</h4>
              <div className="mgmt-customs">
                {customs.map(([id, c]) => (
                  <CustomCard key={id} item={c} />
                ))}
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}

/** 목록·경쟁 대응용: 그 기기(제품)의 다음 마일스톤 — 열려 있을 때만 (잠겨 있거나 없으면 아무것도 안 그림) */
export function NextMilestoneFor({ equipmentId, productId }: { equipmentId?: string; productId?: string }) {
  const customer = useMgmtHidden();
  const data = useMgmt((s) => s.data);
  const check = useMgmt((s) => s.check);
  useEffect(() => {
    void check();
  }, [check]);
  if (customer) return null;
  return <NextMilestoneChip entry={entryFor(data, { equipmentId, productId }).entry} />;
}
