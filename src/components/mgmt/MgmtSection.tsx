/**
 * 담당·일정 (사내 정보) — 전력상품전략팀 담당자, 제품 담당 팀, 단계, 개발 마일스톤 (2026-12-03)
 * 고객 보기에선 숨김(internal-only). 암호화 파일이 있으면 '사내 정보 열기'(열람 비밀번호) 뒤에 보임.
 */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { t } from '../../lib/i18n';
import { useCustomerView } from '../../lib/audience';
import { STAGE_LABEL, entryFor, nextMilestone, progressOf, shownStatus, useMgmt, type Milestone, type MgmtEntry, type ShownStatus } from '../../lib/mgmt/model';
import './mgmt.css';

const STATUS_LABEL: Record<ShownStatus, string> = { done: '완료', doing: '진행 중', planned: '예정', hold: '보류', delayed: '지연' };

export function MilestoneTimeline({ milestones, compact = false }: { milestones: Milestone[]; compact?: boolean }) {
  if (!milestones.length) return <p className="mgmt__muted">{t('등록된 마일스톤이 없습니다.')}</p>;
  return (
    <ol className={`mgmt-tl${compact ? ' mgmt-tl--compact' : ''}`} data-testid="mgmt-timeline">
      {milestones.map((m) => {
        const s = shownStatus(m);
        return (
          <li key={m.id} className={`mgmt-tl__step is-${s}`}>
            <span className="mgmt-tl__dot" aria-hidden="true" />
            <span className="mgmt-tl__label">{m.label}</span>
            <span className="mgmt-tl__meta">
              {m.status === 'done' && m.doneAt ? m.doneAt : m.date ?? t('시기 미정')} · <b>{t(STATUS_LABEL[s])}</b>
            </span>
            {!compact && m.note && <span className="mgmt-tl__note">{m.note}</span>}
          </li>
        );
      })}
    </ol>
  );
}

/** 목록용 한 줄: 다음 마일스톤·진행률 */
export function NextMilestoneChip({ entry }: { entry?: MgmtEntry }) {
  const n = nextMilestone(entry);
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

function UnlockForm() {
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
export default function MgmtSection({ equipmentId, productId, showEmpty = false }: { equipmentId?: string; productId?: string; showEmpty?: boolean }) {
  const customer = useCustomerView();
  const status = useMgmt((s) => s.status);
  const data = useMgmt((s) => s.data);
  const check = useMgmt((s) => s.check);
  useEffect(() => {
    void check();
  }, [check]);
  // 아직 등록된 정보가 없으면 기기 화면(showEmpty)에서만 안내 — 상세 패널마다 같은 안내가 뜨지 않게
  if (customer || status === 'unknown' || (status === 'none' && !showEmpty)) return null;
  const { entry, from } = entryFor(data, { equipmentId, productId });
  return (
    <section className="mgmt internal-only" aria-labelledby="mgmt-h" data-testid="mgmt-section">
      <h3 id="mgmt-h" className="mgmt__h">
        {t('담당·일정')} <span className="mgmt__tag">{t('사내 정보')}</span>
      </h3>
      {status === 'none' && <p className="mgmt__muted">{t('아직 등록된 담당·일정 정보가 없습니다. 관리자 화면의 담당·일정 탭에서 입력합니다.')}</p>}
      {status === 'locked' && <UnlockForm />}
      {status === 'open' &&
        (entry ? (
          <>
            {from === 'equipment' && productId && <p className="mgmt__muted">{t('이 제품의 기기 종류 정보입니다.')}</p>}
            <dl className="mgmt__dl">
              <dt>{t('전력상품전략팀 담당')}</dt>
              <dd>{entry.strategy ? `${entry.strategy.name}${entry.strategy.contact ? ` · ${entry.strategy.contact}` : ''}` : t('미지정')}</dd>
              <dt>{t('제품 담당')}</dt>
              <dd>
                {entry.productTeam
                  ? `${entry.productTeam.team}${entry.productTeam.owner ? ` · ${entry.productTeam.owner.name}${entry.productTeam.owner.contact ? ` (${entry.productTeam.owner.contact})` : ''}` : ''}`
                  : t('미지정')}
              </dd>
              {entry.stage && (
                <>
                  <dt>{t('단계')}</dt>
                  <dd>{t(STAGE_LABEL[entry.stage])}</dd>
                </>
              )}
              {entry.target && (
                <>
                  <dt>{t('목표 시기')}</dt>
                  <dd>{entry.target}</dd>
                </>
              )}
            </dl>
            {entry.milestones.length > 0 && (
              <>
                <h4 className="mgmt__sub">{t('개발 일정')}</h4>
                <MilestoneTimeline milestones={entry.milestones} />
              </>
            )}
            {entry.note && <p className="mgmt__note">{entry.note}</p>}
            {entry.updatedAt && <p className="mgmt__muted">{t('갱신 {date}{by}', { date: entry.updatedAt, by: entry.updatedBy ? ` · ${entry.updatedBy}` : '' })}</p>}
          </>
        ) : (
          <p className="mgmt__muted">
            {t('이 항목의 담당·일정 정보가 아직 없습니다.')} <Link to="/admin">{t('관리자 화면에서 입력')}</Link>
          </p>
        ))}
    </section>
  );
}

/** 목록·경쟁 대응용: 그 기기(제품)의 다음 마일스톤 — 열려 있을 때만 (잠겨 있거나 없으면 아무것도 안 그림) */
export function NextMilestoneFor({ equipmentId, productId }: { equipmentId?: string; productId?: string }) {
  const customer = useCustomerView();
  const data = useMgmt((s) => s.data);
  const check = useMgmt((s) => s.check);
  useEffect(() => {
    void check();
  }, [check]);
  if (customer) return null;
  return <NextMilestoneChip entry={entryFor(data, { equipmentId, productId }).entry} />;
}
