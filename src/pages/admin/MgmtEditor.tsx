/**
 * 관리자 '담당·일정' (2026-12-03, 2026-12-04 개편)
 *  - 기기 종류 · 제품 · 직접 추가한 신규 기기/개발 과제 마다 담당자, 참여자, 단계·진행 상태·우선순위, 개요·목표 사양·대상 고객·경쟁 제품,
 *    마일스톤(시작·목표·상태·진행률·담당·산출물), 이슈·위험, 관련 자료를 입력
 *  - 기기 종류 아래에 데이터에 없는 '신규 기기'나 '개발 과제'를 추가 (2026-12-04 사용자: 기기 종류에 기기도 추가)
 *  - 저장소·사이트가 공개라 '사내 열람 비밀번호'로 암호화해 src/data/product-mgmt.enc.json 으로 올린다 (평문은 어디에도 저장하지 않음)
 * 관리자 화면은 운영 담당 전용 — 한국어만.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { getSourceData } from '../../data/load';
import { COVERAGE_LABELS } from '../../lib/schema';
import { MIN_PASSWORD_LEN, type AnyEncFile } from '../../lib/mgmt/crypto';
import { encryptFull, encryptPatch, keysFor, partKey, type MgmtPatch } from '../../lib/mgmt/parts';
import { editorIdOf, fetchLatest, makeCode, publishMgmt } from '../../lib/mgmt/remote';
import type { PublishResult } from '../../lib/admin/publish';
import PublishDialog from './PublishDialog';
import { accountEditorId, accountSession, adminCodes, adminSession, ownerSession } from '../../lib/admin/session';
import {
  CUSTOM_KIND,
  CUSTOM_KIND_LABEL,
  HEALTH,
  HEALTH_LABEL,
  MILESTONE_STATUS,
  PRIORITY,
  PRIORITY_LABEL,
  STAGES,
  STAGE_LABEL,
  emptyMgmt,
  loadEncFile,
  nextMilestone,
  liveMilestones,
  shownStatus,
  progressOf,
  weightedProgress,
  type CustomItem,
  type MgmtEntry,
  type MgmtFile,
  type Milestone,
} from '../../lib/mgmt/model';
import { EntryView } from '../../components/mgmt/MgmtSection';
import { authReady, useAuth } from '../../lib/auth';
import { forgetCode, forgetPassword, hasDraft, openWith, rememberCode, rememberPassword, rememberedCode, rememberedPassword, saveDraft } from '../../lib/mgmt/local';
import { eqLabel, todayIso } from '../../lib/labels';
import ProjectImport from './ProjectImport';
import '../../components/mgmt/mgmt.css';

const STATUS_KO: Record<(typeof MILESTONE_STATUS)[number], string> = {
  done: '완료',
  doing: '진행 중',
  planned: '예정',
  hold: '보류',
};
const TEMPLATE_BASIC = ['개발 착수', '시제품', '인증·시험', '양산·출시'];
const TEMPLATE_DETAIL = ['기획·사양 확정', '설계', '시제품 제작', '신뢰성 시험', '인증', '양산 준비', '출시'];
const ROLE_HINTS = ['개발 PM', '설계', '시험·품질', '인증', '생산', '영업', '마케팅', '구매'];
const SECTIONS = [
  ['basic', '기본 정보'],
  ['people', '담당·참여자'],
  ['schedule', '일정·마일스톤'],
  ['risks', '이슈·위험'],
  ['links', '자료·메모'],
  ['preview', '미리 보기'],
] as const;
type SectionId = (typeof SECTIONS)[number][0];
type Kind = 'equipment' | 'products';
type Sel = { kind: 'equipment' | 'products' | 'custom'; id: string } | null;
type Filter = 'all' | 'registered' | 'developing' | 'delayed';
const newId = () => Math.random().toString(36).slice(2, 9);
/** 제품 담당자 id — 소문자·숫자 12자 (수정 코드 앞부분) */
const newEditorId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('');
const YM = /^\d{4}-\d{2}(-\d{2})?$/;
const ymOrUndef = (v: string) => (YM.test(v) ? v : undefined);
const isDelayed = (e?: MgmtEntry) => !!e?.milestones.some((m) => shownStatus(m) === 'delayed');
const blank = (): MgmtEntry => ({
  milestones: [],
  members: [],
  risks: [],
  links: [],
});

/**
 * mode 'owner' (2026-12-04 사용자: "관리자도 되고 제품 담당자도"): 사이트의 '담당자 수정'(#/mgmt-edit)에서 수정 코드로 들어온 제품 담당자 —
 * 관리자가 맡긴 항목만 목록에 보이고 고칠 수 있음. 항목 추가·지우기, 열람 비밀번호 바꾸기, 담당 지정은 관리자만.
 */
export default function MgmtEditor({ mode = 'admin' }: { mode?: 'admin' | 'owner' }) {
  const owner = mode === 'owner';
  const slot = owner ? 'owner' : 'admin';
  const data = getSourceData();
  const [file, setFile] = useState<MgmtFile | null>(null);
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const [phase, setPhase] = useState<'start' | 'open'>('start');
  const [exists, setExists] = useState<boolean | null>(null);
  const [error, setError] = useState('');
  const [kind, setKind] = useState<Kind>('equipment');
  const [sel, setSel] = useState<Sel>(null);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [section, setSection] = useState<SectionId>('basic');
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [adding, setAdding] = useState<{
    equipmentId: string;
    name: string;
    abbr: string;
    kind: CustomItem['kind'];
  } | null>(null);

  const [remember, setRemember] = useState(true);
  const [remembered, setRemembered] = useState(() => !!rememberedPassword());
  const [notice, setNotice] = useState('');
  const [newPw, setNewPw] = useState('');
  const [newPw2, setNewPw2] = useState('');
  const [pwMsg, setPwMsg] = useState('');
  const tried = useRef(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importMsg, setImportMsg] = useState('');
  // 반영본(저장소 최신) · 편집을 시작한 기준 · 열람 비밀번호를 바꿔 통째로 올려야 하는지
  const [pub, setPub] = useState<AnyEncFile | null>(null);
  const [base, setBase] = useState<MgmtFile | null>(null);
  const [rekey, setRekey] = useState(false);
  const [publishing, setPublishing] = useState(false);
  // 제품 담당자
  const [code, setCode] = useState(() => (owner ? (rememberedCode() ?? '') : ''));
  const [myKeys, setMyKeys] = useState<Set<string>>(new Set());
  // 로그인 켜짐 + 2레벨(과제 담당) + 담당자 연결 → 수정 코드 없이 계정으로 (2026-12-08)
  const authUser = useAuth((st) => (st.status === 'on' ? st.user : null));
  const acct = owner && authUser?.level === 2 && authUser.editorId ? authUser.editorId : null;
  const myId = owner ? (acct ?? editorIdOf(code)) : null;
  const can = (k: 'equipment' | 'products' | 'custom', id: string) => !owner || myKeys.has(partKey(k, id));
  // 관리자: 담당자 관리
  const [newEditor, setNewEditor] = useState('');
  const [codePw, setCodePw] = useState('');
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [codeMsg, setCodeMsg] = useState('');
  // 제품 담당자: 서버가 열람 비밀번호를 주지 않을 때만 직접 묻기
  const [needPw, setNeedPw] = useState(false);
  useEffect(() => {
    setImportOpen(false);
    setImportMsg('');
  }, [sel?.kind, sel?.id]);

  // 반영된 파일이 있는지 + 이 PC에 기억한 비밀번호가 있으면 묻지 않고 바로 열기 (2026-12-04)
  useEffect(() => {
    if (tried.current) return;
    tried.current = true;
    void (async () => {
      const pub = await loadPublished();
      setPub(pub);
      // 2026-12-04: 관리자는 입장 때, 담당자는 수정 코드로 서버에서 열람 비밀번호를 받아 묻지 않고 열기
      let pw = rememberedPassword();
      let fromServer = false;
      if (!owner) {
        const s = adminSession();
        if (s?.view) [pw, fromServer] = [s.view, true];
        if (s?.view && !pub && !hasDraft(slot)) {
          setPassword(s.view);
          setFile(emptyMgmt());
          setPhase('open');
          setExists(false);
          return;
        }
      } else if ((await authReady(), accountEditorId()) || editorIdOf(code)) {
        const r = accountEditorId() ? await accountSession() : await ownerSession(code);
        if (r.ok && r.view) [pw, fromServer] = [r.view, true];
        else if (r.ok) setNeedPw(true);
        else {
          pw = null;
          setError(r.error);
        }
      }
      if (pw && (!owner || accountEditorId() || editorIdOf(code))) {
        try {
          const r = await openWith(pw, pub, slot);
          if (owner && !ownerReady(pub, r.file)) throw new Error('owner');
          setPassword(pw);
          setFile(r.file);
          setBase(r.base);
          setDirty(r.dirty);
          if (r.newerElsewhere)
            setNotice('다른 곳에서 더 최근에 사이트에 반영한 내용이 있습니다. 지금 보이는 것은 이 PC에서 작성 중인 내용입니다 — 반영하면 그 내용을 덮어씁니다.');
          setPhase('open');
        } catch (err) {
          if (fromServer && !(err instanceof Error && err.message === 'owner')) {
            setNeedPw(true);
            setError(
              '서버에 등록한 사내 열람 비밀번호로 열리지 않습니다(관리자 화면에서 바꿨다면 Cloudflare의 MGMT_VIEW_PASSWORD도 같이 바꿔야 함). 지금 열람 비밀번호를 직접 넣어 주세요.',
            );
          } else if (!(err instanceof Error && err.message === 'owner')) {
            forgetPassword();
            setRemembered(false);
            setError('이 PC에 기억한 비밀번호로 열리지 않습니다(다른 곳에서 바꿨을 수 있음). 지금 열람 비밀번호를 넣어 주세요.');
          }
        }
      }
      setExists(!!pub || hasDraft(slot));
    })();
  }, []);

  // 작성 중인 내용은 이 PC에 암호화해 저장 — 다시 들어와도 이어서 (반영 전에도)
  useEffect(() => {
    if (phase !== 'open' || !file || !password) return;
    const h = setTimeout(() => void saveDraft(file, password, dirty, base, slot).catch(() => undefined), 600);
    return () => clearTimeout(h);
  }, [phase, file, password, dirty, base, slot]);

  // 담당자별 보기의 '완료 누르러 가기' → 그 항목을 골라 일정 화면으로 (2026-12-04)
  const loc = useLocation();
  const nav = useNavigate();
  const want = (loc.state as { select?: string } | null)?.select;
  useEffect(() => {
    if (phase !== 'open' || !want || !file) return;
    const i = want.indexOf(':');
    const k = want.slice(0, i) as 'equipment' | 'products' | 'custom';
    const id = want.slice(i + 1);
    nav('.', { replace: true, state: null }); // 새로 고침·뒤로 가기 때 또 고르지 않게
    if (!can(k, id)) {
      setNotice('그 항목은 이 수정 코드로 맡은 항목이 아닙니다 — 관리자에게 담당 지정을 요청하세요.');
      return;
    }
    setKind(k === 'custom' ? 'equipment' : k);
    setSel({ kind: k, id });
    setSection('schedule');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, want]);

  // 관리자: 담당자별 수정 코드를 늘 보여 줌 (2026-12-04 사용자: 한 번 받으면 사라져 안 보임) — 코드는 서명이라 언제 받아도 같음
  const edKey = owner ? '' : (file?.editors.map((x) => x.id).join(',') ?? '');
  useEffect(() => {
    if (phase !== 'open' || !edKey || !adminSession()) return;
    const missing = edKey.split(',').filter((id) => !codes[id]);
    if (!missing.length) return;
    void adminCodes(missing).then((r) => (r.ok ? setCodes((c) => ({ ...c, ...r.codes })) : setCodeMsg(r.error)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edKey, phase]);

  /** 저장소 최신본 (배포 전이라도) — 서버에 못 닿으면 사이트에 들어 있는 것 */
  async function loadPublished(): Promise<AnyEncFile | null> {
    const latest = await fetchLatest();
    return latest !== undefined ? latest : await loadEncFile().catch(() => null);
  }

  /** 제품 담당자: 새 형식 반영본에서 이 코드의 담당자에게 맡긴 항목이 있어야 열림 */
  function ownerReady(p: AnyEncFile | null, f: MgmtFile): boolean {
    const id = accountEditorId() ?? editorIdOf(code);
    setError('');
    if (!id) return (setError('수정 코드 형식이 맞지 않습니다 — 관리자에게 받은 코드를 그대로 붙여 넣으세요'), false);
    if (!p || p.v !== 2) return (setError('아직 제품 담당자 수정을 쓸 수 없습니다 — 관리자가 먼저 한 번 사이트에 반영해야 합니다'), false);
    const keys = keysFor(p, id);
    if (!keys.size || !f.editors.some((x) => x.id === id)) return (setError('이 수정 코드로 맡은 항목이 없습니다 — 관리자에게 담당 지정을 요청하세요'), false);
    setMyKeys(keys);
    return true;
  }

  /** 사이트에 반영 — 처음·v1·열람 비밀번호를 바꿨으면 통째로, 아니면 바뀐 항목만 (다른 사람이 고친 항목을 덮어쓰지 않음) */
  async function send(secret: string, message: string): Promise<PublishResult> {
    const session = adminSession();
    if (!file) return { ok: false, error: '열린 내용이 없습니다' };
    try {
      let payload: { full: Awaited<ReturnType<typeof encryptFull>> } | { patch: MgmtPatch };
      if (!owner && (!pub || pub.v !== 2 || rekey)) payload = { full: await encryptFull(file, password) };
      else {
        if (!pub || pub.v !== 2) return { ok: false, error: '관리자가 먼저 한 번 사이트에 반영해야 합니다' };
        const patch = await encryptPatch(base, file, password, pub.kdf, { withEditors: !owner });
        if (!patch) return { ok: false, error: '반영할 변경이 없습니다' };
        if (owner) {
          const extra = Object.keys(patch.parts).filter((k) => !myKeys.has(k));
          if (extra.length) return { ok: false, error: '맡지 않은 항목이 바뀌어 있습니다 — 새로 고친 뒤 다시 해 주세요' };
        }
        payload = { patch };
      }
      const r = acct
        ? await publishMgmt({ account: true }, payload, message, '/api/mgmt')
        : await publishMgmt(owner ? { code: secret || code } : session ? { token: session.token } : { password: secret }, payload, message);
      if (r.ok) {
        const now = new Date().toISOString();
        setPub('full' in payload ? payload.full : ({ ...(pub as AnyEncFile), updatedAt: now } as AnyEncFile));
        setBase(file);
        setRekey(false);
        setDirty(false);
        setNotice('');
        if (owner && !acct && secret !== code) setCode(secret);
      }
      return r;
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  // 이름에 약어가 들어 있으면 또 붙이지 않음 ('DC-DC DC-DC 컨버터' 방지)
  const eqName = (id: string) => {
    const e = data.equipmentTypeById.get(id);
    return e ? eqLabel(e) : id;
  };
  const entryOf = (s: Sel): MgmtEntry | undefined => (!file || !s ? undefined : s.kind === 'custom' ? file.custom[s.id] : file[s.kind][s.id]);
  const entry = entryOf(sel);

  // 왼쪽 목록
  const list = useMemo(() => {
    const rank = (c: string) => (c === 'developing' ? 0 : c === 'partial' ? 1 : c === 'owned' ? 2 : 3);
    const keep = (e?: MgmtEntry, developing = false) =>
      filter === 'all' || (filter === 'registered' && !!e) || (filter === 'developing' && (developing || e?.stage === 'development')) || (filter === 'delayed' && isDelayed(e));
    const match = (s: string) => !q || s.toLowerCase().includes(q.toLowerCase());
    if (kind === 'equipment') {
      return [...data.equipmentTypes]
        .filter((e) => e.coverage !== 'na')
        .sort((a, b) => rank(a.coverage) - rank(b.coverage) || a.name.localeCompare(b.name, 'ko'))
        .map((e) => {
          const customs = Object.entries(file?.custom ?? {}).filter(([cid, c]) => c.equipmentId === e.id && can('custom', cid) && match(`${c.name} ${c.abbr ?? ''}`) && keep(c));
          const selfOk = can('equipment', e.id) && match(`${e.abbr ?? ''} ${e.name} ${e.id}`) && keep(file?.equipment[e.id], e.coverage === 'developing');
          return {
            id: e.id,
            label: eqName(e.id),
            sub: COVERAGE_LABELS[e.coverage],
            entry: file?.equipment[e.id],
            customs,
            locked: !can('equipment', e.id),
            show: selfOk || customs.length > 0,
          };
        })
        .filter((r) => r.show);
    }
    return data.products
      .filter((p) => can('products', p.id) && match(`${p.name} ${p.id}`) && keep(file?.products[p.id]))
      .slice(0, 300)
      .map((p) => ({
        id: p.id,
        label: p.name,
        sub: p.id,
        entry: file?.products[p.id],
        customs: [] as [string, CustomItem][],
        locked: false,
        show: true,
      }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, kind, file, q, filter, myKeys, owner]);

  const counts = useMemo(() => {
    const all = file ? [...Object.values(file.equipment), ...Object.values(file.products), ...Object.values(file.custom)] : [];
    return {
      total: all.length,
      delayed: all.filter(isDelayed).length,
      custom: file ? Object.keys(file.custom).length : 0,
    };
  }, [file]);

  const update = (patch: Partial<MgmtEntry> & Partial<Pick<CustomItem, 'name' | 'abbr' | 'kind' | 'equipmentId'>>) => {
    if (!file || !sel) return;
    if (sel.kind === 'custom') {
      const cur = file.custom[sel.id];
      setFile({
        ...file,
        custom: {
          ...file.custom,
          [sel.id]: { ...cur, ...patch, updatedAt: todayIso() },
        },
      });
    } else {
      const cur: MgmtEntry = file[sel.kind][sel.id] ?? blank();
      setFile({
        ...file,
        [sel.kind]: {
          ...file[sel.kind],
          [sel.id]: { ...cur, ...patch, updatedAt: todayIso() },
        },
      });
    }
    setDirty(true);
  };
  const setMs = (ms: Milestone[]) => update({ milestones: ms });
  const e = entry ?? blank();

  if (phase === 'start')
    return (
      <section className="admin-feat" data-testid="admin-mgmt">
        <h2>{owner ? '담당·일정 — 제품 담당자 수정' : '담당·일정'}</h2>
        {owner && (
          <p className="admin-feat__desc">
            관리자가 맡긴 기기·제품의 담당·일정을 직접 고칩니다. 관리자에게 받은 <b>수정 코드</b>를 넣으세요. 맡은 항목만 보이고 고칠 수 있으며, '사이트에 반영'을 누르면 약 4분 뒤
            모두에게 보입니다.
          </p>
        )}
        {!owner && (
          <p className="admin-feat__desc">
            기기 종류·제품마다, 그리고 기기 종류 아래에 직접 추가한 <b>신규 기기·개발 과제</b>마다 <b>전력상품전략팀 담당자</b>, <b>제품 담당 팀·참여자</b>, 단계·진행 상태,{' '}
            <b>개발 마일스톤</b>, 이슈·위험, 관련 자료를 입력합니다. 저장소와 사이트가 공개라 <b>사내 열람 비밀번호로 암호화</b>해 올리고, 사이트에서는 그 비밀번호를 아는 사람만
            '사내 정보 열기'로 봅니다(고객 보기에서는 숨김). 개인 휴대폰 번호 같은 민감한 연락처는 넣지 마세요.
          </p>
        )}
        {exists === null ? (
          <p>여는 중…</p>
        ) : (
          <form
            className="admin-mgmt__start"
            onSubmit={async (ev) => {
              ev.preventDefault();
              setError('');
              setBusy(true);
              try {
                let pw = password;
                if (owner) {
                  const sr = acct ? await accountSession() : await ownerSession(code);
                  if (!sr.ok) throw new Error(sr.error);
                  if (!pw && sr.view) pw = sr.view;
                  if (!pw) {
                    setNeedPw(true);
                    throw new Error('사내 열람 비밀번호도 넣어 주세요 (서버에 아직 등록되지 않음)');
                  }
                }
                if (exists) {
                  const p = await loadPublished();
                  setPub(p);
                  const r = await openWith(pw, p, slot);
                  if (owner && !ownerReady(p, r.file)) {
                    setBusy(false);
                    return;
                  }
                  if (owner && !acct && remember) rememberCode(code.trim());
                  setPassword(pw);
                  setFile(r.file);
                  setBase(r.base);
                  setDirty(r.dirty);
                } else if (owner) {
                  throw new Error('아직 등록된 담당·일정 정보가 없습니다 — 관리자가 먼저 입력해야 합니다');
                } else {
                  if (password.length < MIN_PASSWORD_LEN) throw new Error(`열람 비밀번호는 ${MIN_PASSWORD_LEN}자 이상이어야 합니다`);
                  if (password !== password2) throw new Error('두 비밀번호가 다릅니다');
                  setFile(emptyMgmt());
                }
                setPassword2('');
                if (remember && password) {
                  rememberPassword(password);
                  setRemembered(true);
                }
                setPhase('open');
              } catch (err) {
                setError(err instanceof Error ? err.message : String(err));
              }
              setBusy(false);
            }}
          >
            <p>
              {acct
                ? '로그인한 과제 담당 계정으로 맡은 항목을 엽니다.'
                : owner
                ? '수정 코드를 넣고 열기를 누르세요. 이 PC에서 기억하면 다음부터는 바로 열립니다.'
                : exists
                  ? '등록된 정보가 있습니다. 사내 열람 비밀번호로 열어 편집합니다 — 한 번 넣고 이 PC에서 기억하면 다음부터는 바로 열립니다.'
                  : `아직 등록된 정보가 없습니다. 사내 열람 비밀번호(${MIN_PASSWORD_LEN}자 이상)를 정해 새로 만듭니다 — 이 비밀번호를 담당자들에게 따로 알려 주세요.`}
            </p>
            {(!owner || needPw) && (
              <label>
                사내 열람 비밀번호{' '}
                <input type="password" autoComplete="new-password" value={password} onChange={(ev) => setPassword(ev.target.value)} data-testid="admin-mgmt-password" />
              </label>
            )}
            {owner && !acct && (
              <label>
                수정 코드{' '}
                <input type="password" autoComplete="off" value={code} onChange={(ev) => setCode(ev.target.value)} placeholder="관리자에게 받은 코드" data-testid="owner-code" />
              </label>
            )}
            {!exists && !owner && (
              <label>
                한 번 더 <input type="password" autoComplete="new-password" value={password2} onChange={(ev) => setPassword2(ev.target.value)} data-testid="admin-mgmt-password2" />
              </label>
            )}
            <label className="admin-mgmt__remember">
              <input type="checkbox" checked={remember} onChange={(ev) => setRemember(ev.target.checked)} data-testid="admin-mgmt-remember" /> 이 PC에서 기억
              {owner ? '(수정 코드)' : ''} — 다음부터 묻지 않음 (여럿이 쓰는 PC에서는 끄세요)
            </label>
            <button type="submit" className="btn btn--primary" disabled={busy || (owner ? (!acct && !code.trim()) || (needPw && !password) : !password)} data-testid="admin-mgmt-open">
              {exists ? '열기' : '새로 만들기'}
            </button>
            {error && (
              <p className="admin-mgmt__error" role="alert">
                {error}
              </p>
            )}
          </form>
        )}
      </section>
    );

  /** 관리자: 제품 담당자 추가·지우기, 수정 코드 받기 */
  function editorsBox() {
    const eds = file?.editors ?? [];
    const assigned = (id: string) =>
      file ? [...Object.values(file.equipment), ...Object.values(file.products), ...Object.values(file.custom)].filter((x) => x.editorIds?.includes(id)).length : 0;
    return (
      <details className="admin-mgmt__pw" data-testid="admin-mgmt-editors">
        <summary>제품 담당자 {eds.length}명</summary>
        <div className="admin-mgmt__pwbox">
          <p className="admin-feat__desc">
            담당자를 추가하고 각 항목의 '2. 담당·참여자'에서 고칠 수 있는 담당자를 고른 뒤 사이트에 반영하세요. 담당자에게는 <b>수정 코드</b>와 열람 비밀번호를 사내 메신저로 따로
            전합니다(수정 코드만 있으면 됨 — 열람 비밀번호는 서버가 알아서 넣음). 담당자는 사이트의 담당·일정 영역에서 '✏️ 담당자 수정'으로 맡은 항목만 고칩니다. 코드는 늘 여기
            보입니다. 막으려면 담당자를 지우고 반영하세요. 관리자 비밀번호를 바꾸면 모든 수정 코드가 바뀝니다.
          </p>
          <ul className="admin-mgmt__editors">
            {eds.map((ed) => (
              <li key={ed.id}>
                <b>{ed.name}</b> <small>맡은 항목 {assigned(ed.id)}개</small>{' '}
                {codes[ed.id] ? (
                  <>
                    <code data-testid={`admin-mgmt-code-${ed.id}`}>{codes[ed.id]}</code>{' '}
                    <button type="button" className="btn btn--secondary btn--sm" onClick={() => void navigator.clipboard?.writeText(codes[ed.id])}>
                      복사
                    </button>
                  </>
                ) : adminSession() ? (
                  <small>수정 코드 불러오는 중…</small>
                ) : (
                  <button
                    type="button"
                    className="btn btn--secondary btn--sm"
                    disabled={!codePw}
                    onClick={async () => {
                      setCodeMsg('');
                      const r = await makeCode(codePw, ed.id);
                      if (r.ok) setCodes((c) => ({ ...c, [ed.id]: r.code }));
                      else setCodeMsg(r.error);
                    }}
                    data-testid={`admin-mgmt-getcode-${ed.id}`}
                  >
                    수정 코드 받기
                  </button>
                )}{' '}
                <button
                  type="button"
                  className="btn btn--secondary btn--sm admin-mgmt__danger"
                  onClick={() => {
                    if (!file || !window.confirm(`${ed.name} 담당자를 지울까요? 반영하면 이 담당자의 수정 코드로는 더 고칠 수 없습니다.`)) return;
                    const strip = <T extends MgmtEntry>(rec: Record<string, T>) =>
                      Object.fromEntries(Object.entries(rec).map(([k, v]) => [k, v.editorIds?.includes(ed.id) ? { ...v, editorIds: v.editorIds.filter((x) => x !== ed.id) } : v]));
                    setFile({ ...file, editors: eds.filter((x) => x.id !== ed.id), equipment: strip(file.equipment), products: strip(file.products), custom: strip(file.custom) });
                    setDirty(true);
                  }}
                >
                  지우기
                </button>
              </li>
            ))}
          </ul>
          <form
            onSubmit={(ev) => {
              ev.preventDefault();
              if (!file || !newEditor.trim()) return;
              setFile({ ...file, editors: [...eds, { id: newEditorId(), name: newEditor.trim() }] });
              setNewEditor('');
              setDirty(true);
            }}
          >
            <label>
              담당자 이름·팀 <input value={newEditor} onChange={(ev) => setNewEditor(ev.target.value)} placeholder="예: 홍길동 (SST 개발팀)" data-testid="admin-mgmt-editor-name" />
            </label>
            <button type="submit" className="btn btn--secondary btn--sm" disabled={!newEditor.trim()} data-testid="admin-mgmt-editor-add">
              담당자 추가
            </button>
          </form>
          {eds.length > 0 && !adminSession() && (
            <label>
              관리자 비밀번호 (수정 코드 받기용){' '}
              <input type="password" autoComplete="off" value={codePw} onChange={(ev) => setCodePw(ev.target.value)} data-testid="admin-mgmt-codepw" />
            </label>
          )}
          {codeMsg && (
            <p className="admin-mgmt__error" role="alert">
              {codeMsg}
            </p>
          )}
        </div>
      </details>
    );
  }

  const selTitle =
    sel?.kind === 'custom' && file?.custom[sel.id]
      ? `${file.custom[sel.id].name} — ${CUSTOM_KIND_LABEL[file.custom[sel.id].kind]} · ${eqName(file.custom[sel.id].equipmentId)}`
      : sel?.kind === 'equipment'
        ? eqName(sel.id)
        : sel?.kind === 'products'
          ? (data.productById.get(sel.id)?.name ?? sel.id)
          : '';

  return (
    <section className="admin-feat admin-mgmt" data-testid="admin-mgmt">
      <div className="admin-mgmt__top">
        <h2>담당·일정</h2>
        <span className="admin-mgmt__stat">등록 {counts.total}건</span>
        {counts.custom > 0 && <span className="admin-mgmt__stat">직접 추가 {counts.custom}건</span>}
        {counts.delayed > 0 && <span className="admin-mgmt__stat is-bad">지연 {counts.delayed}건</span>}
        {dirty && <span className="admin-mgmt__stat is-dirty">반영 안 된 변경 있음</span>}
        <div className="admin-mgmt__publish">
          {notice && (
            <p className="admin-mgmt__error" role="status">
              {notice}
            </p>
          )}
          <span
            className="admin-mgmt__saved"
            title="입력한 내용은 이 PC에 암호화해 자동 저장됩니다. '사이트에 반영'을 누르면 열람 비밀번호로 암호화한 파일을 올립니다(배포 약 4분)."
          >
            이 PC에 자동 저장됨
          </span>
          <button
            type="button"
            className="btn btn--primary"
            disabled={!dirty}
            data-testid="admin-mgmt-publish"
            onClick={() => {
              setError('');
              setPublishing(true);
            }}
          >
            {dirty ? '사이트에 반영' : '반영할 변경 없음'}
          </button>
          {error && (
            <p className="admin-mgmt__error" role="alert">
              {error}
            </p>
          )}

          {publishing && (
            <PublishDialog
              files={{ 'product-mgmt.enc.json': '' }}
              defaultMessage={owner ? '담당·일정 갱신 (제품 담당자)' : '담당·일정 갱신 (암호화)'}
              passwordLabel={owner ? '수정 코드' : '관리자 비밀번호'}
              initialPassword={owner ? code : ''}
              askSecret={owner ? !acct && !code.trim() : !adminSession()}
              hideMessage={owner}
              send={send}
              onClose={() => setPublishing(false)}
            />
          )}
          {owner && myId && (
            <span className="admin-mgmt__stat">
              {file?.editors.find((x) => x.id === myId)?.name ?? '제품 담당자'} · 맡은 항목 {myKeys.size}개
            </span>
          )}
          {owner && !acct && (
            <button
              type="button"
              className="btn btn--secondary btn--sm"
              onClick={() => {
                forgetCode();
                setCode('');
                setFile(null);
                setPhase('start');
              }}
              data-testid="owner-forget"
            >
              수정 코드 잊기
            </button>
          )}
          {!owner && editorsBox()}
          {!owner && (
            <details className="admin-mgmt__pw" data-testid="admin-mgmt-pw">
              <summary>열람 비밀번호 바꾸기 · 이 PC 기억 {remembered ? '켜짐' : '꺼짐'}</summary>
              <div className="admin-mgmt__pwbox">
                <form
                  onSubmit={(ev) => {
                    ev.preventDefault();
                    setPwMsg('');
                    if (newPw.length < MIN_PASSWORD_LEN) return setPwMsg(`새 비밀번호는 ${MIN_PASSWORD_LEN}자 이상이어야 합니다`);
                    if (newPw !== newPw2) return setPwMsg('두 비밀번호가 다릅니다');
                    setPassword(newPw);
                    setRekey(true);
                    if (remembered) rememberPassword(newPw);
                    setNewPw('');
                    setNewPw2('');
                    setDirty(true);
                    setPwMsg("바꿨습니다. '사이트에 반영'을 눌러야 사이트에 적용되고, 그 뒤 담당자들에게 새 비밀번호를 사내 채널로 알려 주세요.");
                  }}
                >
                  <label>
                    새 열람 비밀번호 ({MIN_PASSWORD_LEN}자 이상){' '}
                    <input type="password" autoComplete="new-password" value={newPw} onChange={(ev) => setNewPw(ev.target.value)} data-testid="admin-mgmt-newpw" />
                  </label>
                  <label>
                    한 번 더 <input type="password" autoComplete="new-password" value={newPw2} onChange={(ev) => setNewPw2(ev.target.value)} data-testid="admin-mgmt-newpw2" />
                  </label>
                  <button type="submit" className="btn btn--secondary btn--sm" disabled={!newPw} data-testid="admin-mgmt-changepw">
                    비밀번호 바꾸기
                  </button>
                </form>
                {pwMsg && (
                  <p className="admin-feat__desc" role="status">
                    {pwMsg}
                  </p>
                )}
                <p className="admin-feat__desc">
                  {remembered ? (
                    <>
                      이 PC(브라우저)에 비밀번호가 기억되어 있어 관리자 화면과 사이트의 '사내 정보'가 묻지 않고 열립니다.{' '}
                      <button
                        type="button"
                        className="btn btn--secondary btn--sm"
                        onClick={() => {
                          forgetPassword();
                          setRemembered(false);
                        }}
                        data-testid="admin-mgmt-forget"
                      >
                        이 PC에서 잊기
                      </button>
                    </>
                  ) : (
                    <>
                      이 PC에 비밀번호를 기억하지 않습니다. 들어올 때마다 묻습니다.{' '}
                      <button
                        type="button"
                        className="btn btn--secondary btn--sm"
                        onClick={() => {
                          rememberPassword(password);
                          setRemembered(true);
                        }}
                      >
                        이 PC에서 기억
                      </button>
                    </>
                  )}
                </p>
              </div>
            </details>
          )}
        </div>
      </div>
      <div className="admin-mgmt__grid">
        {/* ── 왼쪽: 목록 ── */}
        <div className="admin-mgmt__list">
          <div role="tablist" className="admin-mgmt__kinds">
            {(['equipment', 'products'] as Kind[]).map((k) => (
              <button key={k} type="button" role="tab" aria-selected={kind === k} className={kind === k ? 'is-on' : ''} onClick={() => setKind(k)}>
                {k === 'equipment' ? '기기 종류' : '제품'}
              </button>
            ))}
          </div>
          <input type="search" placeholder="이름·약어·id 찾기" value={q} onChange={(ev) => setQ(ev.target.value)} data-testid="admin-mgmt-search" />
          <div className="admin-mgmt__filters" role="group" aria-label="목록 거르기">
            {(
              [
                ['all', '전체'],
                ['registered', '등록됨'],
                ['developing', '개발 중'],
                ['delayed', '지연'],
              ] as [Filter, string][]
            ).map(([f, label]) => (
              <button key={f} type="button" aria-pressed={filter === f} className={filter === f ? 'is-on' : ''} onClick={() => setFilter(f)}>
                {label}
              </button>
            ))}
          </div>
          <ul>
            {list.map((i) => (
              <li key={i.id}>
                <button
                  type="button"
                  className={sel?.kind === kind && sel.id === i.id ? 'is-on' : ''}
                  disabled={i.locked}
                  title={i.locked ? '맡은 항목이 아닙니다 (아래 신규 기기·과제만 고칠 수 있음)' : undefined}
                  onClick={() => {
                    setSel({ kind, id: i.id });
                    setAdding(null);
                  }}
                  data-testid={`admin-mgmt-item-${i.id}`}
                >
                  <span>
                    {i.label}
                    {i.entry && <span className="admin-mgmt__dot" title="등록됨" />}
                    {isDelayed(i.entry) && <span className="admin-mgmt__dot is-bad" title="지연" />}
                  </span>
                  <small>
                    {i.sub}
                    {i.entry ? ` · ${i.entry.stage ? STAGE_LABEL[i.entry.stage] : '등록됨'}` : ''}
                  </small>
                </button>
                {i.customs.length > 0 && (
                  <ul className="admin-mgmt__children">
                    {i.customs.map(([cid, c]) => (
                      <li key={cid}>
                        <button
                          type="button"
                          className={sel?.kind === 'custom' && sel.id === cid ? 'is-on' : ''}
                          onClick={() => {
                            setSel({ kind: 'custom', id: cid });
                            setAdding(null);
                          }}
                          data-testid={`admin-mgmt-custom-${cid}`}
                        >
                          <span>
                            ↳ {c.name}
                            {isDelayed(c) && <span className="admin-mgmt__dot is-bad" title="지연" />}
                          </span>
                          <small>{CUSTOM_KIND_LABEL[c.kind]}</small>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
            {list.length === 0 && <li className="admin-mgmt__empty">조건에 맞는 항목이 없습니다.</li>}
          </ul>
        </div>

        {/* ── 오른쪽: 편집 ── */}
        <div className="admin-mgmt__form">
          {adding ? (
            <form
              className="admin-mgmt__card"
              onSubmit={(ev) => {
                ev.preventDefault();
                if (!file || !adding.name.trim()) return;
                const id = `c-${newId()}`;
                const item: CustomItem = {
                  ...blank(),
                  name: adding.name.trim(),
                  abbr: adding.abbr.trim() || undefined,
                  kind: adding.kind,
                  equipmentId: adding.equipmentId,
                  stage: 'development',
                  updatedAt: todayIso(),
                };
                setFile({ ...file, custom: { ...file.custom, [id]: item } });
                setDirty(true);
                setSel({ kind: 'custom', id });
                setAdding(null);
                setSection('basic');
              }}
              data-testid="admin-mgmt-add-form"
            >
              <h3>신규 기기·개발 과제 추가</h3>
              <p className="admin-feat__desc">
                데이터에 아직 없는 기기(예: 차세대 모델)나 개발 과제를 기존 기기 종류 아래에 붙여 담당·일정을 관리합니다. 사이트에서는 그 기기 종류의 '담당·일정'과 라인업 현황
                '개발 일정'에 나옵니다.
              </p>
              <div className="admin-mgmt__fields">
                <label>
                  기기 종류
                  <select value={adding.equipmentId} onChange={(ev) => setAdding({ ...adding, equipmentId: ev.target.value })}>
                    {data.equipmentTypes
                      .filter((x) => x.coverage !== 'na')
                      .map((x) => (
                        <option key={x.id} value={x.id}>
                          {eqName(x.id)}
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  종류
                  <select
                    value={adding.kind}
                    onChange={(ev) =>
                      setAdding({
                        ...adding,
                        kind: ev.target.value as CustomItem['kind'],
                      })
                    }
                  >
                    {CUSTOM_KIND.map((k) => (
                      <option key={k} value={k}>
                        {CUSTOM_KIND_LABEL[k]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="admin-mgmt__wide">
                  이름{' '}
                  <input
                    value={adding.name}
                    placeholder="예: 2세대 반도체 차단기 (DC 1.5kV)"
                    onChange={(ev) => setAdding({ ...adding, name: ev.target.value })}
                    data-testid="admin-mgmt-add-name"
                    autoFocus
                  />
                </label>
                <label>
                  약어·모델명 (선택) <input value={adding.abbr} placeholder="예: SSCB-G2" onChange={(ev) => setAdding({ ...adding, abbr: ev.target.value })} />
                </label>
              </div>
              <div className="admin-feat__btns">
                <button type="submit" className="btn btn--primary btn--sm" disabled={!adding.name.trim()} data-testid="admin-mgmt-add-submit">
                  추가하고 편집
                </button>
                <button type="button" className="btn btn--secondary btn--sm" onClick={() => setAdding(null)}>
                  취소
                </button>
              </div>
            </form>
          ) : !sel ? (
            <div className="admin-mgmt__card">
              <p>{owner ? `왼쪽에서 맡은 항목을 고르세요 (${myKeys.size}개).` : '왼쪽에서 기기 종류나 제품을 고르세요. 개발 중 기기가 맨 위에 있습니다.'}</p>
              {!owner && (
                <button
                  type="button"
                  className="btn btn--secondary btn--sm"
                  onClick={() =>
                    setAdding({
                      equipmentId: list[0]?.id ?? data.equipmentTypes[0].id,
                      name: '',
                      abbr: '',
                      kind: 'device',
                    })
                  }
                  data-testid="admin-mgmt-add"
                >
                  ＋ 신규 기기·개발 과제 추가
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="admin-mgmt__head">
                <h3>{selTitle}</h3>
                {entry && <EntryBadges entry={entry} />}
                {sel.kind === 'equipment' && !owner && (
                  <button
                    type="button"
                    className="btn btn--secondary btn--sm"
                    onClick={() =>
                      setAdding({
                        equipmentId: sel.id,
                        name: '',
                        abbr: '',
                        kind: 'device',
                      })
                    }
                    data-testid="admin-mgmt-add-under"
                  >
                    ＋ 이 기기 종류에 신규 기기·과제 추가
                  </button>
                )}
                <button type="button" className="btn btn--secondary btn--sm" aria-pressed={importOpen} onClick={() => setImportOpen(!importOpen)} data-testid="admin-mgmt-import">
                  📄 파일로 채우기 (과제요약서 등)
                </button>
              </div>
              {importMsg && !importOpen && (
                <p className="admin-mgmt__hint admin-import__done" role="status">
                  {importMsg}
                </p>
              )}
              {importOpen ? (
                <ProjectImport
                  entry={e}
                  customName={sel.kind === 'custom' ? file?.custom[sel.id]?.name : undefined}
                  onClose={() => setImportOpen(false)}
                  onApply={(patch, what) => {
                    update(patch);
                    setImportOpen(false);
                    setImportMsg(`파일에서 넣었습니다: ${what}. 각 단계에서 확인·수정하세요.`);
                    setSection(patch.milestones ? 'schedule' : 'basic');
                  }}
                />
              ) : (
                <>
                  <nav className="admin-mgmt__sections" aria-label="입력 단계">
                    {SECTIONS.map(([id, label], i) => (
                      <button
                        key={id}
                        type="button"
                        aria-current={section === id ? 'step' : undefined}
                        className={section === id ? 'is-on' : ''}
                        onClick={() => setSection(id)}
                        data-testid={`admin-mgmt-sec-${id}`}
                      >
                        <span className="admin-mgmt__secno">{i + 1}</span> {label}
                        {id === 'schedule' && e.milestones.length > 0 && <small> {e.milestones.length}</small>}
                        {id === 'risks' && e.risks.filter((r) => r.status === 'open').length > 0 && <small> {e.risks.filter((r) => r.status === 'open').length}</small>}
                      </button>
                    ))}
                  </nav>

                  {section === 'basic' && (
                    <div className="admin-mgmt__card">
                      {sel.kind === 'custom' && file?.custom[sel.id] && (
                        <fieldset>
                          <legend>신규 기기·과제</legend>
                          <label className="admin-mgmt__wide">
                            이름 <input value={file.custom[sel.id].name} onChange={(ev) => ev.target.value && update({ name: ev.target.value })} />
                          </label>
                          <label>
                            약어·모델명 <input value={file.custom[sel.id].abbr ?? ''} onChange={(ev) => update({ abbr: ev.target.value || undefined })} />
                          </label>
                          <label>
                            종류
                            <select
                              value={file.custom[sel.id].kind}
                              onChange={(ev) =>
                                update({
                                  kind: ev.target.value as CustomItem['kind'],
                                })
                              }
                            >
                              {CUSTOM_KIND.map((k) => (
                                <option key={k} value={k}>
                                  {CUSTOM_KIND_LABEL[k]}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label>
                            기기 종류
                            <select value={file.custom[sel.id].equipmentId} onChange={(ev) => update({ equipmentId: ev.target.value })}>
                              {data.equipmentTypes
                                .filter((x) => x.coverage !== 'na')
                                .map((x) => (
                                  <option key={x.id} value={x.id}>
                                    {eqName(x.id)}
                                  </option>
                                ))}
                            </select>
                          </label>
                        </fieldset>
                      )}
                      <fieldset>
                        <legend>제품 단계·상태</legend>
                        <p className="admin-mgmt__hint admin-mgmt__wide">
                          제품 단계는 이 제품이 지금 어디쯤인지 하나만 고릅니다. 개발 중에 거칠 세부 일정(시제품·인증 등)은 3. 일정·마일스톤에서 넣습니다.
                        </p>
                        <div className="admin-mgmt__radio admin-mgmt__wide" role="radiogroup" aria-label="제품 단계">
                          <span>제품 단계</span>
                          {STAGES.map((st) => (
                            <button
                              key={st}
                              type="button"
                              role="radio"
                              aria-checked={e.stage === st}
                              className={`admin-mgmt__seg${e.stage === st ? ' is-picked' : ''}`}
                              onClick={() => update({ stage: e.stage === st ? undefined : st })}
                              data-testid={`admin-mgmt-stage-${st}`}
                            >
                              {STAGE_LABEL[st]}
                            </button>
                          ))}
                        </div>
                        <div className="admin-mgmt__radio" role="radiogroup" aria-label="진행 상태">
                          <span>진행 상태</span>
                          {HEALTH.map((h) => (
                            <button
                              key={h}
                              type="button"
                              role="radio"
                              aria-checked={e.health === h}
                              className={`mgmt-health is-${h}${e.health === h ? ' is-picked' : ''}`}
                              onClick={() => update({ health: e.health === h ? undefined : h })}
                              data-testid={`admin-mgmt-health-${h}`}
                            >
                              {HEALTH_LABEL[h]}
                            </button>
                          ))}
                        </div>
                        <label>
                          우선순위
                          <select
                            value={e.priority ?? ''}
                            onChange={(ev) =>
                              update({
                                priority: (ev.target.value || undefined) as MgmtEntry['priority'],
                              })
                            }
                          >
                            <option value="">—</option>
                            {PRIORITY.map((p) => (
                              <option key={p} value={p}>
                                {PRIORITY_LABEL[p]}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label>
                          목표 시기 <input type="month" value={(e.target ?? '').slice(0, 7)} onChange={(ev) => update({ target: ev.target.value || undefined })} />
                        </label>
                        <div className="admin-mgmt__progress admin-mgmt__wide">
                          <span>개발 진행도</span>
                          <input
                            type="range"
                            min={0}
                            max={100}
                            step={5}
                            value={e.progress ?? Math.round((weightedProgress(e) ?? 0) * 100)}
                            disabled={e.progress === undefined}
                            onChange={(ev) => update({ progress: Number(ev.target.value) })}
                            aria-label="개발 진행도"
                          />
                          <input
                            type="number"
                            min={0}
                            max={100}
                            value={e.progress ?? ''}
                            placeholder={weightedProgress(e) !== undefined ? String(Math.round(weightedProgress(e)! * 100)) : '—'}
                            onChange={(ev) =>
                              update({
                                progress: ev.target.value === '' ? undefined : Math.max(0, Math.min(100, Number(ev.target.value))),
                              })
                            }
                            data-testid="admin-mgmt-progress"
                            aria-label="개발 진행도 (%)"
                          />
                          <span>%</span>
                          <label className="admin-mgmt__check">
                            <input
                              type="checkbox"
                              checked={e.progress === undefined}
                              onChange={(ev) =>
                                update({
                                  progress: ev.target.checked ? undefined : Math.round((weightedProgress(e) ?? 0) * 100),
                                })
                              }
                              data-testid="admin-mgmt-progress-auto"
                            />{' '}
                            마일스톤으로 자동 계산
                          </label>
                        </div>
                      </fieldset>
                      <fieldset>
                        <legend>내용</legend>
                        <label className="admin-mgmt__wide">
                          개요 (무엇을 왜)
                          <textarea
                            rows={2}
                            value={e.summary ?? ''}
                            placeholder="예: 데이터센터 800V DC 배전용 반도체 차단기 — 고장전류를 수 µs 안에 차단"
                            onChange={(ev) => update({ summary: ev.target.value || undefined })}
                            data-testid="admin-mgmt-summary"
                          />
                        </label>
                        <label className="admin-mgmt__wide">
                          개발 목표·목표 사양
                          <textarea
                            rows={3}
                            value={e.goals ?? ''}
                            placeholder={'예:\n- 정격 DC 1500V / 400A\n- 차단 시간 10µs 이하\n- IEC 60947-2 인증'}
                            onChange={(ev) => update({ goals: ev.target.value || undefined })}
                          />
                        </label>
                        <label className="admin-mgmt__wide">
                          대상 고객·적용 프로젝트{' '}
                          <input
                            value={e.customers ?? ''}
                            placeholder="예: 하이퍼스케일 데이터센터, ESS 사업자"
                            onChange={(ev) => update({ customers: ev.target.value || undefined })}
                          />
                        </label>
                        <label className="admin-mgmt__wide">
                          경쟁 제품·비교 대상{' '}
                          <input value={e.competitors ?? ''} placeholder="예: ABB SACE Infinitus" onChange={(ev) => update({ competitors: ev.target.value || undefined })} />
                        </label>
                      </fieldset>
                    </div>
                  )}

                  {section === 'people' && (
                    <div className="admin-mgmt__card">
                      <fieldset>
                        <legend>전력상품전략팀 담당</legend>
                        <label>
                          이름{' '}
                          <input
                            value={e.strategy?.name ?? ''}
                            onChange={(ev) =>
                              update({
                                strategy: ev.target.value
                                  ? {
                                      name: ev.target.value,
                                      team: '전력상품전략팀',
                                      contact: e.strategy?.contact,
                                    }
                                  : undefined,
                              })
                            }
                            data-testid="admin-mgmt-strategy"
                          />
                        </label>
                        <label>
                          연락 (사내 메신저 등){' '}
                          <input
                            value={e.strategy?.contact ?? ''}
                            disabled={!e.strategy}
                            onChange={(ev) =>
                              e.strategy &&
                              update({
                                strategy: {
                                  ...e.strategy,
                                  contact: ev.target.value || undefined,
                                },
                              })
                            }
                          />
                        </label>
                      </fieldset>
                      <fieldset>
                        <legend>제품 담당</legend>
                        <label>
                          팀{' '}
                          <input
                            value={e.productTeam?.team ?? ''}
                            onChange={(ev) =>
                              update({
                                productTeam: ev.target.value
                                  ? {
                                      team: ev.target.value,
                                      owner: e.productTeam?.owner,
                                    }
                                  : undefined,
                              })
                            }
                            data-testid="admin-mgmt-team"
                          />
                        </label>
                        <label>
                          담당자{' '}
                          <input
                            value={e.productTeam?.owner?.name ?? ''}
                            disabled={!e.productTeam}
                            onChange={(ev) =>
                              e.productTeam &&
                              update({
                                productTeam: {
                                  ...e.productTeam,
                                  owner: ev.target.value
                                    ? {
                                        name: ev.target.value,
                                        contact: e.productTeam.owner?.contact,
                                      }
                                    : undefined,
                                },
                              })
                            }
                          />
                        </label>
                        <label>
                          연락{' '}
                          <input
                            value={e.productTeam?.owner?.contact ?? ''}
                            disabled={!e.productTeam?.owner}
                            onChange={(ev) =>
                              e.productTeam?.owner &&
                              update({
                                productTeam: {
                                  ...e.productTeam,
                                  owner: {
                                    ...e.productTeam.owner,
                                    contact: ev.target.value || undefined,
                                  },
                                },
                              })
                            }
                          />
                        </label>
                      </fieldset>
                      <fieldset>
                        <legend>참여자 (역할별)</legend>
                        <datalist id="mgmt-roles">
                          {ROLE_HINTS.map((r) => (
                            <option key={r} value={r} />
                          ))}
                        </datalist>
                        <table className="admin-mgmt__ms">
                          <thead>
                            <tr>
                              <th>이름</th>
                              <th>역할</th>
                              <th>팀</th>
                              <th>연락</th>
                              <th />
                            </tr>
                          </thead>
                          <tbody>
                            {e.members.map((m, i, arr) => {
                              const set = (p: Partial<typeof m>) =>
                                update({
                                  members: arr.map((x, j) => (j === i ? { ...x, ...p } : x)),
                                });
                              return (
                                <tr key={i}>
                                  <td>
                                    <input value={m.name} onChange={(ev) => set({ name: ev.target.value || ' ' })} aria-label="이름" />
                                  </td>
                                  <td>
                                    <input list="mgmt-roles" value={m.role ?? ''} onChange={(ev) => set({ role: ev.target.value || undefined })} aria-label="역할" />
                                  </td>
                                  <td>
                                    <input value={m.team ?? ''} onChange={(ev) => set({ team: ev.target.value || undefined })} aria-label="팀" />
                                  </td>
                                  <td>
                                    <input
                                      value={m.contact ?? ''}
                                      onChange={(ev) =>
                                        set({
                                          contact: ev.target.value || undefined,
                                        })
                                      }
                                      aria-label="연락"
                                    />
                                  </td>
                                  <td className="admin-mgmt__msbtns">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        update({
                                          members: arr.filter((_, j) => j !== i),
                                        })
                                      }
                                      aria-label="지우기"
                                    >
                                      ✕
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                        <button
                          type="button"
                          className="btn btn--secondary btn--sm"
                          onClick={() =>
                            update({
                              members: [...e.members, { name: '새 참여자' }],
                            })
                          }
                          data-testid="admin-mgmt-add-member"
                        >
                          참여자 추가
                        </button>
                      </fieldset>
                      {!owner && (
                        <fieldset data-testid="admin-mgmt-assign">
                          <legend>이 항목을 고칠 수 있는 제품 담당자</legend>
                          {file && file.editors.length > 0 ? (
                            file.editors.map((ed) => (
                              <label key={ed.id} className="admin-mgmt__check">
                                <input
                                  type="checkbox"
                                  checked={(e.editorIds ?? []).includes(ed.id)}
                                  onChange={(ev) => update({ editorIds: ev.target.checked ? [...(e.editorIds ?? []), ed.id] : (e.editorIds ?? []).filter((x) => x !== ed.id) })}
                                  data-testid={`admin-mgmt-assign-${ed.id}`}
                                />{' '}
                                {ed.name}
                              </label>
                            ))
                          ) : (
                            <p className="admin-mgmt__hint admin-mgmt__wide">
                              위쪽 '제품 담당자'에서 담당자를 먼저 추가하세요. 지정한 담당자는 사이트에서 수정 코드로 이 항목만 고칠 수 있습니다.
                            </p>
                          )}
                        </fieldset>
                      )}
                    </div>
                  )}

                  {section === 'schedule' && (
                    <div className="admin-mgmt__card">
                      <fieldset>
                        <legend>개발 마일스톤</legend>
                        <p className="admin-mgmt__hint admin-mgmt__wide">
                          마일스톤은 개발 중에 거칠 세부 일정입니다(시제품, 인증 등). 제품 단계 <b>{e.stage ? STAGE_LABEL[e.stage] : '미지정'}</b> · 개발 진행도{' '}
                          <b>{progressOf(e) !== undefined ? `${Math.round(progressOf(e)! * 100)}%` : '—'}</b>
                          {e.progress === undefined ? ' (마일스톤 진행률로 자동 계산)' : ' (기본 정보에서 직접 입력)'}
                        </p>
                        <datalist id="mgmt-ms-labels">
                          {[...new Set([...TEMPLATE_BASIC, ...TEMPLATE_DETAIL])].map((l) => (
                            <option key={l} value={l} />
                          ))}
                        </datalist>
                        <div className="admin-mgmt__mslist">
                          {e.milestones.map((m, i, arr) => {
                            const set = (p: Partial<Milestone>) => setMs(arr.map((x, j) => (j === i ? { ...x, ...p } : x)));
                            const s = shownStatus(m);
                            const live = liveMilestones(arr)[i];
                            return (
                              <div key={m.id} className={`admin-mgmt__msrow is-${s}`} data-testid="admin-mgmt-ms-row">
                                <span className="admin-mgmt__msno">{i + 1}</span>
                                <label className="admin-mgmt__wide2">
                                  마일스톤 이름 <input list="mgmt-ms-labels" value={m.label} onChange={(ev) => set({ label: ev.target.value || ' ' })} />
                                </label>
                                <label>
                                  시작 <input type="month" value={(m.start ?? '').slice(0, 7)} onChange={(ev) => set({ start: ymOrUndef(ev.target.value) })} />
                                </label>
                                <label>
                                  목표 <input type="month" value={(m.date ?? '').slice(0, 7)} onChange={(ev) => set({ date: ymOrUndef(ev.target.value) })} />
                                </label>
                                <label>
                                  상태
                                  <select
                                    value={m.status}
                                    onChange={(ev) =>
                                      set({
                                        status: ev.target.value as Milestone['status'],
                                        ...(ev.target.value === 'done' && !m.doneAt ? { doneAt: todayIso().slice(0, 7) } : {}),
                                      })
                                    }
                                  >
                                    {MILESTONE_STATUS.map((st) => (
                                      <option key={st} value={st}>
                                        {STATUS_KO[st]}
                                      </option>
                                    ))}
                                  </select>
                                </label>
                                <label>
                                  진행률 {live.progress ?? 0}%{m.status !== 'done' && !m.progressManual && live.progress !== undefined ? ' (날짜 기준 자동)' : ''}
                                  <input
                                    type="range"
                                    min={0}
                                    max={100}
                                    step={5}
                                    value={live.progress ?? 0}
                                    disabled={m.status === 'done' || !m.progressManual}
                                    onChange={(ev) => set({ progress: Number(ev.target.value) })}
                                    data-testid="admin-mgmt-ms-progress"
                                  />
                                </label>
                                {m.status !== 'done' && (
                                  <label className="admin-mgmt__check">
                                    <input
                                      type="checkbox"
                                      checked={!!m.progressManual}
                                      onChange={(ev) =>
                                        set(ev.target.checked ? { progressManual: true, progress: live.progress ?? 0 } : { progressManual: undefined, progress: undefined })
                                      }
                                    />{' '}
                                    직접 입력
                                  </label>
                                )}
                                {m.status === 'done' ? (
                                  <button
                                    type="button"
                                    className="btn btn--secondary btn--sm"
                                    onClick={() => set({ status: 'doing', doneAt: undefined })}
                                    data-testid="admin-mgmt-ms-undone"
                                  >
                                    완료 취소
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    className="btn btn--sm btn--primary"
                                    onClick={() => set({ status: 'done', doneAt: m.doneAt ?? todayIso().slice(0, 7) })}
                                    data-testid="admin-mgmt-ms-done"
                                  >
                                    ✓ 완료
                                  </button>
                                )}
                                {m.status === 'done' && (
                                  <label>
                                    완료 <input type="month" value={(m.doneAt ?? '').slice(0, 7)} onChange={(ev) => set({ doneAt: ymOrUndef(ev.target.value) })} />
                                  </label>
                                )}
                                <label>
                                  담당 <input value={m.owner ?? ''} onChange={(ev) => set({ owner: ev.target.value || undefined })} />
                                </label>
                                <label className="admin-mgmt__wide2">
                                  산출물{' '}
                                  <input
                                    value={m.deliverable ?? ''}
                                    placeholder="예: 시제품 3대, KC 인증서"
                                    onChange={(ev) =>
                                      set({
                                        deliverable: ev.target.value || undefined,
                                      })
                                    }
                                  />
                                </label>
                                <label className="admin-mgmt__wide2">
                                  메모 <input value={m.note ?? ''} onChange={(ev) => set({ note: ev.target.value || undefined })} />
                                </label>
                                {s === 'delayed' && <span className="admin-mgmt__stat is-bad">목표 시기 지남 — 끝났으면 '완료'를 누르세요 (안 누르면 지연으로 보임)</span>}
                                <span className="admin-mgmt__msbtns">
                                  <button
                                    type="button"
                                    disabled={i === 0}
                                    onClick={() => {
                                      const n = [...arr];
                                      [n[i - 1], n[i]] = [n[i], n[i - 1]];
                                      setMs(n);
                                    }}
                                    aria-label="위로"
                                  >
                                    ▲
                                  </button>
                                  <button
                                    type="button"
                                    disabled={i === arr.length - 1}
                                    onClick={() => {
                                      const n = [...arr];
                                      [n[i + 1], n[i]] = [n[i], n[i + 1]];
                                      setMs(n);
                                    }}
                                    aria-label="아래로"
                                  >
                                    ▼
                                  </button>
                                  <button type="button" onClick={() => setMs(arr.filter((_, j) => j !== i))} aria-label="지우기">
                                    ✕
                                  </button>
                                </span>
                              </div>
                            );
                          })}
                        </div>
                        <div className="admin-feat__btns">
                          <button
                            type="button"
                            className="btn btn--secondary btn--sm"
                            onClick={() =>
                              setMs([
                                ...e.milestones,
                                {
                                  id: newId(),
                                  label: '새 마일스톤',
                                  status: 'planned',
                                },
                              ])
                            }
                            data-testid="admin-mgmt-add-ms"
                          >
                            마일스톤 추가
                          </button>
                          {e.milestones.length === 0 && (
                            <>
                              <button
                                type="button"
                                className="btn btn--secondary btn--sm"
                                onClick={() =>
                                  setMs(
                                    TEMPLATE_BASIC.map((label) => ({
                                      id: newId(),
                                      label,
                                      status: 'planned' as const,
                                    })),
                                  )
                                }
                                data-testid="admin-mgmt-template"
                              >
                                기본 틀 (착수·시제품·인증·출시)
                              </button>
                              <button
                                type="button"
                                className="btn btn--secondary btn--sm"
                                onClick={() =>
                                  setMs(
                                    TEMPLATE_DETAIL.map((label) => ({
                                      id: newId(),
                                      label,
                                      status: 'planned' as const,
                                    })),
                                  )
                                }
                                data-testid="admin-mgmt-template-detail"
                              >
                                상세 틀 (7개)
                              </button>
                            </>
                          )}
                        </div>
                      </fieldset>
                      {e.milestones.length > 0 && (
                        <div className="mgmt">
                          <b>미리 보기</b>
                          <MilestonePreview entry={e} />
                        </div>
                      )}
                    </div>
                  )}

                  {section === 'risks' && (
                    <div className="admin-mgmt__card">
                      <fieldset>
                        <legend>이슈·위험</legend>
                        <table className="admin-mgmt__ms">
                          <thead>
                            <tr>
                              <th>내용</th>
                              <th>심각도</th>
                              <th>상태</th>
                              <th>담당</th>
                              <th>기한</th>
                              <th />
                            </tr>
                          </thead>
                          <tbody>
                            {e.risks.map((r, i, arr) => {
                              const set = (p: Partial<typeof r>) =>
                                update({
                                  risks: arr.map((x, j) => (j === i ? { ...x, ...p } : x)),
                                });
                              return (
                                <tr key={r.id}>
                                  <td>
                                    <input value={r.text} onChange={(ev) => set({ text: ev.target.value || ' ' })} aria-label="내용" />
                                  </td>
                                  <td>
                                    <select
                                      value={r.level}
                                      onChange={(ev) =>
                                        set({
                                          level: ev.target.value as typeof r.level,
                                        })
                                      }
                                      aria-label="심각도"
                                    >
                                      {PRIORITY.map((p) => (
                                        <option key={p} value={p}>
                                          {PRIORITY_LABEL[p]}
                                        </option>
                                      ))}
                                    </select>
                                  </td>
                                  <td>
                                    <select
                                      value={r.status}
                                      onChange={(ev) =>
                                        set({
                                          status: ev.target.value as typeof r.status,
                                        })
                                      }
                                      aria-label="상태"
                                    >
                                      <option value="open">진행 중</option>
                                      <option value="closed">해결</option>
                                    </select>
                                  </td>
                                  <td>
                                    <input value={r.owner ?? ''} onChange={(ev) => set({ owner: ev.target.value || undefined })} aria-label="담당" />
                                  </td>
                                  <td>
                                    <input type="month" value={(r.due ?? '').slice(0, 7)} onChange={(ev) => set({ due: ev.target.value || undefined })} aria-label="기한" />
                                  </td>
                                  <td className="admin-mgmt__msbtns">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        update({
                                          risks: arr.filter((_, j) => j !== i),
                                        })
                                      }
                                      aria-label="지우기"
                                    >
                                      ✕
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                        <button
                          type="button"
                          className="btn btn--secondary btn--sm"
                          onClick={() =>
                            update({
                              risks: [
                                ...e.risks,
                                {
                                  id: newId(),
                                  text: '새 이슈',
                                  level: 'mid',
                                  status: 'open',
                                },
                              ],
                            })
                          }
                          data-testid="admin-mgmt-add-risk"
                        >
                          이슈 추가
                        </button>
                      </fieldset>
                    </div>
                  )}

                  {section === 'links' && (
                    <div className="admin-mgmt__card">
                      <fieldset>
                        <legend>관련 자료 (사내 문서 위치·링크)</legend>
                        <table className="admin-mgmt__ms">
                          <thead>
                            <tr>
                              <th>이름</th>
                              <th>주소 또는 위치</th>
                              <th />
                            </tr>
                          </thead>
                          <tbody>
                            {e.links.map((l, i, arr) => {
                              const set = (p: Partial<typeof l>) =>
                                update({
                                  links: arr.map((x, j) => (j === i ? { ...x, ...p } : x)),
                                });
                              return (
                                <tr key={i}>
                                  <td>
                                    <input value={l.label} onChange={(ev) => set({ label: ev.target.value || ' ' })} aria-label="이름" />
                                  </td>
                                  <td>
                                    <input
                                      value={l.url}
                                      placeholder="https://… 또는 사내 드라이브 경로"
                                      onChange={(ev) => set({ url: ev.target.value || ' ' })}
                                      aria-label="주소"
                                    />
                                  </td>
                                  <td className="admin-mgmt__msbtns">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        update({
                                          links: arr.filter((_, j) => j !== i),
                                        })
                                      }
                                      aria-label="지우기"
                                    >
                                      ✕
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                        <button
                          type="button"
                          className="btn btn--secondary btn--sm"
                          onClick={() =>
                            update({
                              links: [...e.links, { label: '새 자료', url: ' ' }],
                            })
                          }
                          data-testid="admin-mgmt-add-link"
                        >
                          자료 추가
                        </button>
                      </fieldset>
                      <fieldset>
                        <legend>메모</legend>
                        <label className="admin-mgmt__wide">
                          <textarea rows={4} value={e.note ?? ''} onChange={(ev) => update({ note: ev.target.value || undefined })} aria-label="메모" />
                        </label>
                      </fieldset>
                    </div>
                  )}

                  {section === 'preview' && (
                    <div className="admin-mgmt__card">
                      <p className="admin-feat__desc">사이트의 '담당·일정'에 이렇게 보입니다 (열람 비밀번호로 연 사람에게만, 심플 보기에서는 숨김).</p>
                      <div className="mgmt" data-testid="admin-mgmt-preview">
                        <EntryView entry={e} />
                      </div>
                    </div>
                  )}

                  <div className="admin-mgmt__foot">
                    <button
                      type="button"
                      className="btn btn--secondary btn--sm"
                      disabled={section === SECTIONS[0][0]}
                      onClick={() => setSection(SECTIONS[Math.max(0, SECTIONS.findIndex(([id]) => id === section) - 1)][0])}
                    >
                      ← 이전
                    </button>
                    <button
                      type="button"
                      className="btn btn--secondary btn--sm"
                      disabled={section === 'preview'}
                      onClick={() => setSection(SECTIONS[Math.min(SECTIONS.length - 1, SECTIONS.findIndex(([id]) => id === section) + 1)][0])}
                      data-testid="admin-mgmt-next"
                    >
                      다음 →
                    </button>
                    {(entry || sel.kind === 'custom') && !owner && (
                      <button
                        type="button"
                        className="btn btn--secondary btn--sm admin-mgmt__danger"
                        onClick={() => {
                          if (!file || !window.confirm(sel.kind === 'custom' ? '이 신규 기기·과제를 지울까요?' : '이 항목의 담당·일정 정보를 모두 지울까요?')) return;
                          if (sel.kind === 'custom') {
                            const next = { ...file.custom };
                            delete next[sel.id];
                            setFile({ ...file, custom: next });
                            setSel(null);
                          } else {
                            const next = { ...file[sel.kind] };
                            delete next[sel.id];
                            setFile({ ...file, [sel.kind]: next });
                          }
                          setDirty(true);
                        }}
                      >
                        {sel.kind === 'custom' ? '이 기기·과제 지우기' : '이 항목 정보 지우기'}
                      </button>
                    )}
                  </div>
                </>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
}

function EntryBadges({ entry }: { entry: MgmtEntry }) {
  const n = nextMilestone(entry);
  return (
    <span className="admin-mgmt__badges">
      {entry.stage && <span className="mgmt-chip">{STAGE_LABEL[entry.stage]}</span>}
      {entry.health && <span className={`mgmt-health is-${entry.health}`}>{HEALTH_LABEL[entry.health]}</span>}
      {n && <span className="mgmt-chip">다음: {n.label}</span>}
      {isDelayed(entry) && <span className="mgmt-chip is-delayed">지연</span>}
    </span>
  );
}

function MilestonePreview({ entry }: { entry: MgmtEntry }) {
  return (
    <EntryView
      entry={{
        ...entry,
        summary: undefined,
        goals: undefined,
        customers: undefined,
        competitors: undefined,
        members: [],
        risks: [],
        links: [],
        note: undefined,
        strategy: undefined,
        productTeam: undefined,
        target: undefined,
        health: undefined,
        priority: undefined,
        stage: undefined,
        updatedAt: undefined,
      }}
    />
  );
}
