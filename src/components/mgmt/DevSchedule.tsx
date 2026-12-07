/**
 * 개발 일정 한눈에 (사내 정보, 2026-12-03) — 마일스톤이 있는 기기·제품을 한 표로: 단계, 담당, 마일스톤 진행, 다음 단계, 지연 표시.
 * 라인업 현황 화면 '개발 중' 묶음 아래에 놓는다. 고객 보기에선 숨김. 잠겨 있으면 '사내 정보 열기'.
 */
import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { getData } from '../../data/load';
import { t } from '../../lib/i18n';
import { useMgmtHidden } from '../../lib/mgmt/visibility';
import { CUSTOM_KIND_LABEL, nextMilestone, progressOf, shownStatus, useMgmt, type MgmtEntry } from '../../lib/mgmt/model';
import { HealthBadges, MilestoneTimeline } from './MgmtSection';
import MgmtSection from './MgmtSection';
import './mgmt.css';

export default function DevSchedule() {
  const customer = useMgmtHidden();
  const status = useMgmt((s) => s.status);
  const file = useMgmt((s) => s.data);
  const check = useMgmt((s) => s.check);
  useEffect(() => {
    void check();
  }, [check]);
  if (customer || status === 'unknown' || status === 'none') return null;
  if (status === 'locked') return <MgmtSection />;
  const data = getData();
  const rows: { key: string; name: string; to: string; e: MgmtEntry; kind?: string }[] = [];
  for (const [id, e] of Object.entries(file?.equipment ?? {}))
    if (e.milestones.length) rows.push({ key: `e:${id}`, name: data.equipmentTypeById.get(id)?.name ?? id, to: `/equipment/${id}`, e });
  for (const [id, e] of Object.entries(file?.products ?? {}))
    if (e.milestones.length) rows.push({ key: `p:${id}`, name: data.productById.get(id)?.name ?? id, to: `/product/${encodeURIComponent(id)}`, e });
  // 직접 추가한 신규 기기·개발 과제 (2026-12-04) — 그 기기 종류 화면으로
  for (const [id, c] of Object.entries(file?.custom ?? {}))
    rows.push({ key: `c:${id}`, name: `${c.name} · ${data.equipmentTypeById.get(c.equipmentId)?.name ?? c.equipmentId}`, to: `/equipment/${c.equipmentId}`, e: c, kind: CUSTOM_KIND_LABEL[c.kind] });
  const delayed = rows.filter((r) => r.e.milestones.some((m) => shownStatus(m) === 'delayed')).length;
  return (
    <section className="mgmt mgmt--schedule internal-only" aria-labelledby="mgmt-sch-h" data-testid="dev-schedule">
      <h3 id="mgmt-sch-h" className="mgmt__h">
        {t('개발 일정')} <span className="mgmt__tag">{t('사내 정보')}</span>
        {delayed > 0 && <span className="mgmt-chip is-delayed">{t('지연 {n}', { n: delayed })}</span>}
        <Link to="/people" className="mgmt__edit" data-testid="dev-schedule-people">
          👥 {t('담당자별 보기')}
        </Link>
      </h3>
      {rows.length === 0 ? (
        <p className="mgmt__muted">{t('마일스톤이 등록된 항목이 없습니다. 관리자 화면의 담당·일정 탭에서 입력합니다.')}</p>
      ) : (
        <ul className="mgmt-sch">
          {rows.map((r) => {
            const n = nextMilestone(r.e);
            const p = progressOf(r.e);
            return (
              <li key={r.key} className="mgmt-sch__row">
                <div className="mgmt-sch__head">
                  <Link to={r.to}>{r.name}</Link>
                  {r.kind && <span className="mgmt-chip">{t(r.kind)}</span>}
                  <HealthBadges entry={r.e} />
                  {p !== undefined && <span className="mgmt__muted">{Math.round(p * 100)}%</span>}
                  {n && <span className="mgmt__muted">{t('다음: {label} ({date})', { label: n.label, date: n.date ?? t('시기 미정') })}</span>}
                  <span className="mgmt__muted mgmt-sch__owner">
                    {[r.e.strategy?.name, r.e.productTeam?.team].filter(Boolean).join(' · ')}
                  </span>
                </div>
                <MilestoneTimeline milestones={r.e.milestones} compact />
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
