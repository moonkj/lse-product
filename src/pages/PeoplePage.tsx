/**
 * 담당자별 보기 (/people, 사내 정보) — 2026-12-04 사용자: "담당자 입력하면 담당자에 해당하는 제품들을 한눈에 볼 수 있는 페이지"
 * 페르소나 3인 요구를 합침 (src/lib/mgmt/people.ts 머리말):
 *  - 이름을 넣지 않으면 담당자 전체 표 (주간 회의용, 기본 이름순 · 열 눌러 정렬, 점수·등수 없음)
 *  - 이름을 고르면 그 사람의 할 일(완료 대기 지연 · 2주 안 마감 · 열린 리스크)과 항목 표
 *  - 보안: 이름을 주소(URL)에 넣지 않음, 잠겨 있거나 고객 보기면 이름 목록을 그리지 않음, 읽기 전용(편집은 담당자 수정 화면)
 */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { getData } from '../data/load';
import { t } from '../lib/i18n';
import { useCustomerView } from '../lib/audience';
import { announce } from '../lib/announce';
import { pageTitle } from '../lib/labels';
import { CUSTOM_KIND_LABEL, HEALTH_LABEL, STAGE_LABEL, useMgmt, type CustomItem } from '../lib/mgmt/model';
import { ROLE_LABEL, collectPeople, daysLeft, delayedTotal, hasDelay, matchPeople, nextStep, pctOf, sortItems, summarize, type Person, type PersonItem } from '../lib/mgmt/people';
import { UnlockForm } from '../components/mgmt/MgmtSection';
import '../components/mgmt/mgmt.css';
import './pages.css';
import './PeoplePage.css';

const PICK_KEY = 'lse-people-pick';
type SortKey = 'name' | 'primary' | 'memberOnly' | 'delayedItems' | 'myDelayed' | 'atRisk' | 'highRisks' | 'dueSoon';

function itemName(i: PersonItem): { name: string; to: string; sub?: string } {
  const data = getData();
  if (i.ref.kind === 'custom') {
    const c = i.entry as CustomItem;
    return { name: c.name, to: `/equipment/${c.equipmentId}`, sub: `${t(CUSTOM_KIND_LABEL[c.kind])} · ${data.equipmentTypeById.get(c.equipmentId)?.name ?? c.equipmentId}` };
  }
  if (i.ref.kind === 'equipment') return { name: data.equipmentTypeById.get(i.ref.id)?.name ?? i.ref.id, to: `/equipment/${i.ref.id}` };
  return { name: data.productById.get(i.ref.id)?.name ?? i.ref.id, to: `/product/${encodeURIComponent(i.ref.id)}` };
}
const dday = (d: number) => (d === 0 ? 'D-day' : d > 0 ? `D-${d}` : `D+${-d}`);

export default function PeoplePage() {
  const customer = useCustomerView();
  const status = useMgmt((s) => s.status);
  const file = useMgmt((s) => s.data);
  const check = useMgmt((s) => s.check);
  useEffect(() => {
    void check();
  }, [check]);
  useEffect(() => {
    document.title = pageTitle(t('담당자별 보기'));
  }, []);
  const people = useMemo(() => (status === 'open' ? collectPeople(file) : []), [status, file]);
  const [pick, setPick] = useState<string | null>(() => {
    try {
      return sessionStorage.getItem(PICK_KEY);
    } catch {
      return null;
    }
  });
  useEffect(() => {
    try {
      if (pick && status === 'open') sessionStorage.setItem(PICK_KEY, pick);
      else sessionStorage.removeItem(PICK_KEY);
    } catch {
      /* 저장 불가 */
    }
  }, [pick, status]);
  // 잠그면 보던 사람도 잊음
  useEffect(() => {
    if (status !== 'open' && status !== 'unknown') setPick(null);
  }, [status]);
  // 사람을 고르거나 전체로 돌아가면 제목으로 초점 (누른 버튼이 사라지므로)
  const moved = useRef(false);
  useEffect(() => {
    if (!moved.current) return;
    document.getElementById(pick ? 'people-one-h' : 'people-all-h')?.focus();
  }, [pick]);
  const go = (k: string | null) => {
    moved.current = true;
    setPick(k);
  };

  if (customer) return <Navigate to="/" replace />;
  const person = people.find((p) => p.key === pick) ?? null;

  return (
    <div className="pg people internal-only" data-testid="people-page">
      <h1 className="people__title">
        {t('담당자별 보기')} <span className="mgmt__tag">{t('사내 정보')}</span>
      </h1>
      <p className="people__lead">{t('사람 이름으로 그 사람이 맡거나 참여한 기기·제품·개발 과제를 한눈에 봅니다. 고치기는 담당자 수정 화면에서 합니다.')}</p>
      {status === 'unknown' && <p role="status">{t('여는 중…')}</p>}
      {status === 'none' && <p className="mgmt__muted">{t('아직 등록된 담당·일정 정보가 없습니다. 관리자 화면의 담당·일정 탭에서 입력합니다.')}</p>}
      {status === 'locked' && (
        <section className="mgmt">
          <UnlockForm />
        </section>
      )}
      {status === 'open' && (
        <>
          <PersonSearch people={people} onPick={go} />
          {person ? <PersonView person={person} onBack={() => go(null)} /> : <Overview people={people} onPick={go} />}
        </>
      )}
    </div>
  );
}

/** 이름 찾기 — 콤보박스(↑↓ Enter Esc), 부분 일치·괄호 속 팀·직급 무시 */
function PersonSearch({ people, onPick }: { people: Person[]; onPick: (k: string) => void }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const id = useId();
  const list = useMemo(() => matchPeople(people, q).slice(0, 30), [people, q]);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => {
    if (!q) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => announce(t('담당자 {n}명', { n: list.length })), 500);
    return () => clearTimeout(timer.current);
  }, [q, list.length]);
  const choose = (p: Person) => {
    onPick(p.key);
    setQ('');
    setOpen(false);
    announce(t('{name} — 항목 {n}건', { name: p.name, n: p.items.length }));
  };
  return (
    <div className="people__search">
      <label htmlFor={`${id}-q`}>{t('담당자 이름')}</label>
      <input
        id={`${id}-q`}
        type="search"
        role="combobox"
        aria-expanded={open && list.length > 0}
        aria-controls={open && list.length > 0 ? `${id}-list` : undefined}
        aria-autocomplete="list"
        aria-activedescendant={open && list[active] ? `${id}-o${active}` : undefined}
        autoComplete="off"
        value={q}
        placeholder={t('예: 홍길동 — 일부만 넣어도 됩니다')}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
          setActive(0);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') (e.preventDefault(), setOpen(true), setActive((a) => Math.max(0, Math.min(a + 1, list.length - 1))));
          else if (e.key === 'ArrowUp') (e.preventDefault(), setActive((a) => Math.max(a - 1, 0)));
          else if (e.key === 'Enter' && open && list[active]) (e.preventDefault(), choose(list[active]));
          else if (e.key === 'Escape') setOpen(false);
        }}
        data-testid="people-search"
      />
      {open && list.length > 0 && (
        <ul id={`${id}-list`} role="listbox" className="people__options" aria-label={t('담당자 후보')}>
          {list.map((p, i) => (
            <li
              key={p.key}
              id={`${id}-o${i}`}
              role="option"
              aria-selected={i === active}
              className={i === active ? 'is-active' : undefined}
              onMouseDown={(e) => (e.preventDefault(), choose(p))}
              data-testid="people-option"
            >
              <b>{p.name}</b> {p.teams.length > 0 && <small>{p.teams.join(', ')}</small>} <small>· {t('항목 {n}건', { n: p.items.length })}</small>
            </li>
          ))}
        </ul>
      )}
      {open && q && list.length === 0 && <p className="mgmt__muted">{t('일치하는 담당자가 없습니다.')}</p>}
    </div>
  );
}

/** 담당자 전체 표 (주간 회의용) — 사실만, 기본 이름순 */
function Overview({ people, onPick }: { people: Person[]; onPick: (k: string) => void }) {
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'name', desc: false });
  const rows = useMemo(() => {
    const r = people.map((p) => ({ p, s: summarize(p) }));
    const v = (x: (typeof r)[number]): number | string =>
      sort.key === 'name' ? x.p.name : sort.key === 'dueSoon' ? x.s.dueSoon.length : sort.key === 'myDelayed' ? x.s.myDelayed.length : (x.s[sort.key] as number);
    return r.sort((a, b) => {
      const A = v(a);
      const B = v(b);
      const c = typeof A === 'string' ? A.localeCompare(B as string, 'ko') : (A as number) - (B as number);
      return (sort.desc ? -c : c) || a.p.name.localeCompare(b.p.name, 'ko');
    });
  }, [people, sort]);
  if (!people.length) return <p className="mgmt__muted">{t('담당자가 입력된 항목이 없습니다. 관리자 화면 담당·일정에서 전략 담당·제품 담당·참여자를 넣으면 여기에 보입니다.')}</p>;
  const cols: [SortKey, string][] = [
    ['name', '담당자'],
    ['primary', '담당'],
    ['memberOnly', '참여만'],
    ['delayedItems', '지연 항목'],
    ['myDelayed', '완료 대기'],
    ['atRisk', '주의·위험'],
    ['highRisks', '높은 리스크'],
    ['dueSoon', '2주 안 마감'],
  ];
  const total = delayedTotal(people);
  return (
    <section aria-labelledby="people-all-h">
      <h2 id="people-all-h" className="people__h" tabIndex={-1}>
        {t('담당자 전체 {n}명', { n: people.length })}
      </h2>
      <p className="mgmt__muted" data-testid="people-delayed-total">
        {t('지연 항목 전체 {n}건 (한 항목에 여러 사람이 있어도 한 번만)', { n: total })}
      </p>
      <div className="people__scroll" tabIndex={0} role="region" aria-label={t('담당자 표 (가로로 넘겨 보기)')}>
        <table className="people__table" data-testid="people-overview">
          <caption className="visually-hidden">{t('담당자별 항목 수 — 열 제목을 누르면 정렬')}</caption>
          <thead>
            <tr>
              {cols.map(([k, label]) => (
                <th key={k} scope="col" aria-sort={sort.key === k ? (sort.desc ? 'descending' : 'ascending') : 'none'}>
                  <button type="button" onClick={() => setSort((s) => ({ key: k, desc: s.key === k ? !s.desc : k !== 'name' }))}>
                    {t(label)}
                    <span aria-hidden="true">{sort.key === k ? (sort.desc ? ' ▼' : ' ▲') : ''}</span>
                  </button>
                </th>
              ))}
              <th scope="col">{t('팀')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ p, s }) => (
              <tr key={p.key}>
                <th scope="row">
                  <button type="button" className="people__name" onClick={() => onPick(p.key)} data-testid="people-row">
                    {p.name}
                  </button>
                </th>
                <td>{s.primary}</td>
                <td>{s.memberOnly}</td>
                <td className={s.delayedItems ? 'is-bad' : undefined}>{s.delayedItems ? t('{n}건 지연', { n: s.delayedItems }) : 0}</td>
                <td className={s.myDelayed.length ? 'is-bad' : undefined}>{s.myDelayed.length}</td>
                <td>{s.atRisk}</td>
                <td>{s.highRisks}</td>
                <td>{s.dueSoon.length}</td>
                <td className="people__teams">{p.teams.join(', ') || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function RoleBadges({ item }: { item: PersonItem }) {
  const kinds = [...new Set(item.roles.map((r) => r.kind))];
  return (
    <span className="people__roles">
      {kinds.map((k) => {
        const det = item.roles.filter((r) => r.kind === k && r.detail).map((r) => r.detail);
        return (
          <span key={k} className={`mgmt-chip people__role is-${k}`} title={det.join(', ') || undefined}>
            {t(ROLE_LABEL[k])}
            {k === 'member' && det.length ? ` · ${det.join(', ')}` : ''}
          </span>
        );
      })}
    </span>
  );
}

function ItemsTable({ items, caption }: { items: PersonItem[]; caption: string }) {
  return (
    <div className="people__scroll" tabIndex={0} aria-label={caption}>
      {/* 좁은 화면에서 카드로 바꿔도(display:block) 표 의미가 남게 역할을 명시 */}
      <table className="people__table people__items" role="table" data-testid="people-items">
        <caption className="visually-hidden">{caption}</caption>
        <thead role="rowgroup">
          <tr role="row">
            {['항목', '역할', '단계', '상태', '진행률', '다음 단계', '목표'].map((h) => (
              <th key={h} scope="col" role="columnheader">
                {t(h)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody role="rowgroup">
          {items.map((i) => {
            const n = itemName(i);
            const pct = pctOf(i.entry);
            const next = nextStep(i.entry);
            const late = hasDelay(i.entry);
            return (
              <tr key={`${i.ref.kind}:${i.ref.id}`} role="row" className={late ? 'is-late' : undefined}>
                <th scope="row" role="rowheader" data-label={t('항목')}>
                  <Link to={n.to}>{n.name}</Link>
                  {n.sub && <small className="people__sub">{n.sub}</small>}
                </th>
                <td role="cell" data-label={t('역할')}>
                  <RoleBadges item={i} />
                </td>
                <td role="cell" data-label={t('단계')}>
                  {i.entry.stage ? t(STAGE_LABEL[i.entry.stage]) : '—'}
                </td>
                <td role="cell" data-label={t('상태')}>
                  {i.entry.health ? <span className={`mgmt-health is-${i.entry.health}`}>{t(`${HEALTH_LABEL[i.entry.health]}@@health`)}</span> : '—'}
                  {late && <span className="mgmt-chip is-delayed">{t('지연')}</span>}
                </td>
                <td role="cell" data-label={t('진행률')}>
                  {pct === undefined ? (
                    '—'
                  ) : (
                    <span className="people__pct">
                      <span className="people__bar" aria-hidden="true">
                        <i style={{ width: `${pct}%` }} />
                      </span>
                      {pct}%
                    </span>
                  )}
                </td>
                <td role="cell" data-label={t('다음 단계')}>
                  {next ? `${next.label} (${next.date ? `${next.date} · ${dday(daysLeft(next.date))}` : t('시기 미정')})` : late ? t('지연된 단계 완료 대기') : t('모두 완료')}
                </td>
                <td role="cell" data-label={t('목표')}>
                  {i.entry.target ?? '—'}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** 한 사람 — 할 일 요약 + 담당 항목 (참여만은 접어 둠) */
function PersonView({ person, onBack }: { person: Person; onBack: () => void }) {
  const s = useMemo(() => summarize(person), [person]);
  const primary = sortItems(person.items.filter((i) => i.primary));
  const member = sortItems(person.items.filter((i) => !i.primary));
  const editLink = (i: PersonItem) => ({ pathname: '/mgmt-edit', state: { select: `${i.ref.kind}:${i.ref.id}` } });
  return (
    <section aria-labelledby="people-one-h" data-testid="people-person">
      <div className="people__head">
        <h2 id="people-one-h" className="people__h" tabIndex={-1}>
          {person.name} {person.teams.length > 0 && <small>{person.teams.join(', ')}</small>}
        </h2>
        <button type="button" className="btn btn--secondary btn--sm" onClick={onBack} data-testid="people-back">
          ← {t('담당자 전체')}
        </button>
      </div>
      <ul className="people__stats" aria-label={t('요약')}>
        <li>
          <b>{s.primary}</b> {t('담당')}
        </li>
        <li>
          <b>{s.memberOnly}</b> {t('참여만')}
        </li>
        <li className={s.delayedItems ? 'is-bad' : undefined}>
          <b>{s.delayedItems}</b> {t('지연 항목')}
        </li>
        <li className={s.myDelayed.length ? 'is-bad' : undefined}>
          <b>{s.myDelayed.length}</b> {t('완료 대기 지연')}
        </li>
        <li>
          <b>{s.dueSoon.length}</b> {t('2주 안 마감')}
        </li>
        <li className={s.highRisks ? 'is-bad' : undefined}>
          <b>{s.openRisks.length}</b> {t('열린 리스크')}
          {s.highRisks ? ` (${t('높음 {n}', { n: s.highRisks })})` : ''}
        </li>
      </ul>

      {(s.myDelayed.length > 0 || s.dueSoon.length > 0 || s.openRisks.length > 0) && (
        <div className="people__todo" data-testid="people-todo">
          <h3>{t('할 일')}</h3>
          <ul>
            {s.myDelayed.map(({ item, m, unassigned }) => (
              <li key={`d-${item.ref.kind}:${item.ref.id}-${m.id}`} className="is-bad">
                <b>{t('지연')}</b> {itemName(item).name} · {m.label} ({m.date}){unassigned ? ` · ${t('단계 담당 미지정')}` : ''} — {t('끝났으면 완료를 눌러 주세요')}{' '}
                {item.roles.some((r) => r.kind === 'editor') ? (
                  <Link to={editLink(item)}>{t('완료 누르러 가기')}</Link>
                ) : (
                  <span className="mgmt__muted">{t('수정 권한 없음 — 관리자에게 요청')}</span>
                )}
              </li>
            ))}
            {s.dueSoon.map(({ item, m, days }) => (
              <li key={`s-${item.ref.kind}:${item.ref.id}-${m.id}`}>
                <b>{dday(days)}</b> {itemName(item).name} · {m.label} ({m.date})
              </li>
            ))}
            {s.openRisks.map(({ item, r }) => (
              <li key={`r-${item.ref.kind}:${item.ref.id}-${r.id}`} className={r.level === 'high' ? 'is-bad' : undefined}>
                <b>{t('리스크')}</b> {itemName(item).name} · {r.text}
                {r.due ? ` (${t('기한 {d}', { d: r.due })})` : ''}
              </li>
            ))}
          </ul>
        </div>
      )}

      <h3 className="people__h3">{t('담당 항목 {n}건', { n: primary.length })}</h3>
      {primary.length ? (
        <ItemsTable items={primary} caption={t('{name} 담당 항목', { name: person.name })} />
      ) : (
        <p className="mgmt__muted">{t('담당으로 지정된 항목이 없습니다.')}</p>
      )}
      {member.length > 0 && (
        <details className="people__member">
          <summary>{t('참여만 하는 항목 {n}건', { n: member.length })}</summary>
          <ItemsTable items={member} caption={t('{name} 참여 항목', { name: person.name })} />
        </details>
      )}
      {primary.some((i) => !i.roles.some((r) => r.kind === 'editor')) && (
        <p className="mgmt__muted">{t('수정 권한이 없는 담당 항목이 있습니다 — 직접 고치려면 관리자에게 담당 지정과 수정 코드를 요청하세요.')}</p>
      )}
    </section>
  );
}
