/**
 * 경쟁 대응 (/counter) — 경쟁사 뉴스 제목·요약이나 제품명을 넣으면 자사 대응 기기·제품을 보여 준다.
 * 주소 #/counter?q=… 로 열 수 있다 (시장 뉴스 사이트의 기사 링크용). 규칙 사전 기반 참고 결과.
 */
import { useDeferredValue, useRef, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { getData } from '../data/load';
import PageHeader from '../components/common/PageHeader';
import CoverageBadge from '../components/common/CoverageBadge';
import { eqLabel, pageTitle } from '../lib/labels';
import { COVERAGE_LABELS, LAYER_LABELS } from '../lib/schema';
import { candidateProducts } from '../lib/builder/validate';
import SpecFinder from './counter/SpecFinder';
import { RESPONSE_LABEL, adjacentRole, companionRole, competitorName, matchArticle, matchText, projectLabel, type EquipmentHit } from '../lib/counter/match';
import { currentLang, langOf, t } from '../lib/i18n';
import { articleUrlOf, slugWords, splitPasted, type Article } from '../lib/counter/article';
import { gapList } from '../lib/counter/gap';
import GapSection, { scrollToGap } from './counter/GapSection';
import SpecFit from './counter/SpecFit';
import { parseSpecs } from '../lib/counter/spec';
import { useCustomerView } from '../lib/audience';
import { withShareParams } from '../lib/share';
import { copyText } from '../lib/copyText';
import type { Coverage } from '../lib/schema';
import './pages.css';
import './CounterPage.css';
import { useFeature } from '../lib/features';

const SAMPLES = [
  'ABB Unveils Intelligent Motor to Accelerate Industrial AI Adoption',
  'Siemens advances physical AI and autonomous production technologies',
  '슈나이더 일렉트릭, 차세대 전력 배전을 위한 전력전자 제품군 공개',
  'Eaton wins hyperscale data center UPS and switchgear order',
  'Schneider Masterpact MTZ air circuit breaker',
  '효성중공업, 765kV 초고압 변압기·GIS 수주',
];
/** 영어 화면 예시 — 한국어 기사 예시 대신 같은 뜻의 영어 제목 (2026-12-02 페르소나 검토) */
const SAMPLES_EN = [
  'ABB Unveils Intelligent Motor to Accelerate Industrial AI Adoption',
  'Siemens advances physical AI and autonomous production technologies',
  'Schneider Electric unveils next-generation power electronics for power distribution',
  'Eaton wins hyperscale data center UPS and switchgear order',
  'Schneider Masterpact MTZ air circuit breaker',
  'Hyosung Heavy Industries wins 765 kV transformer and GIS order',
];
/** 언어를 바꾸면 화면을 다시 그리므로, 쓰던 글을 이 탭에 잠깐 보관 (주소 반영 전에 바꿔도 남게) */
const DRAFT_KEY = 'lse-counter-draft';
const MODE_KEY = 'lse-counter-mode';
/** 주소(?q=)에 담는 글 길이 상한 — 긴 기사 본문은 주소가 너무 길어져 링크가 깨지거나 메신저에서 잘림 (2026-12-03 영업 검토) */
export const MAX_Q_IN_URL = 300;
/** 주소에 담을 수 있는 글인가 (기사 주소는 길어도 담음) */
export const qFitsUrl = (q: string) => q.length <= MAX_Q_IN_URL || !!articleUrlOf(q);
/** 영어 문장 가운데 들어가는 프로젝트 이름은 소문자로 시작 ("this data center project") — 약어(HVDC 등)는 그대로 */
const inSentence = (label: string) => (currentLang() === 'en' && /^[A-Z][a-z]/.test(label) ? label[0].toLowerCase() + label.slice(1) : label);
/** 고객 보기에서 숨기는 커버리지 — 자사 제품이 없는 카드 (2026-12-03) */
const NO_LS_PRODUCT: readonly Coverage[] = ['missing', 'developing', 'na'];
/** 고객 보기 카드 머리 문구 — 내부 영업 말투('대응') 대신 */
function customerResp(c: Coverage): string {
  if (c === 'affiliate') return t('LS 계열사 제품');
  if (c === 'sourced') return t('LS 수배전반에 포함');
  return t('LS ELECTRIC 제품');
}
const readDraft = () => {
  try {
    return sessionStorage.getItem(DRAFT_KEY) ?? '';
  } catch {
    return '';
  }
};

export default function CounterPage() {
  const specFinder = useFeature('specFinder');
  const [params, setParams] = useSearchParams();
  const [text, setText] = useState(params.get('q') ?? readDraft());
  // 입력은 바로, 판단(사전 매칭)은 한 박자 늦게 — 긴 글(2만 자 이상)을 칠 때 글자마다 화면이 멈추던 문제 (2026-12-03 성능 검토: 4배 느린 CPU 에서 376ms/글자)
  const deferredText = useDeferredValue(text);
  const cv = useCustomerView();
  const [copyMsg, setCopyMsg] = useState('');
  // 입력 방식 탭 (2026-12-24 리디자인): 뉴스·경쟁사 제품명 / 사양·견적 파일 — 이 탭에서 고른 값 유지
  const [mode, setModeState] = useState<'news' | 'spec'>(() => {
    try {
      return sessionStorage.getItem(MODE_KEY) === 'spec' ? 'spec' : 'news';
    } catch {
      return 'news';
    }
  });
  const setMode = (m: 'news' | 'spec') => {
    setModeState(m);
    try {
      sessionStorage.setItem(MODE_KEY, m);
    } catch {
      /* 무시 */
    }
  };
  const showSpec = specFinder && mode === 'spec';
  useEffect(() => {
    try {
      sessionStorage.setItem(DRAFT_KEY, text);
    } catch {
      /* 무시 */
    }
  }, [text]);
  useEffect(() => {
    document.title = pageTitle(t('경쟁 대응'));
  }, []);
  // 입력을 주소에 담아 공유·뒤로가기 가능하게 (입력 멈춘 뒤)
  useEffect(() => {
    const timer = setTimeout(() => {
      const q = text.trim();
      // 긴 글은 주소에 담지 않음 (이 탭의 sessionStorage 에만) — 링크 복사 때 안내
      const want = q && qFitsUrl(q) ? q : '';
      if ((params.get('q') ?? '') !== want) setParams(want ? { q: want } : {}, { replace: true });
    }, 400);
    return () => clearTimeout(timer);
  }, [text, params, setParams]);
  // 주소가 바뀌어 들어오면 (뉴스 사이트 링크) 입력에 반영 — 처음 그릴 때는 건너뜀
  // (언어 전환으로 다시 그릴 때 쓰던 글(이 탭 보관분)을 빈 주소 값으로 지우던 문제, 2026-12-03)
  const firstSync = useRef(true);
  useEffect(() => {
    if (firstSync.current) {
      firstSync.current = false;
      return;
    }
    const q = params.get('q') ?? '';
    // 긴 글을 쓰는 중이라 주소에서 q 를 뺀 경우는 입력을 지우지 않음
    setText((cur) => (cur.trim() === q || (!q && !qFitsUrl(cur.trim())) ? cur : q));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.get('q')]);

  // 기사 주소면 서버 함수(/api/article)로 본문까지 받아 판단. 못 받으면 주소의 단어로만
  const url = articleUrlOf(deferredText);
  const [fetched, setFetched] = useState<{ url: string; article?: Article; error?: string } | undefined>();
  useEffect(() => {
    if (!url) return;
    if (fetched?.url === url) return;
    const ctl = new AbortController();
    // 8초 안에 못 받으면 멈추고 주소의 단어로 판단 (2026-12-03 — 느린 기사 사이트에서 '읽는 중…'이 끝나지 않음)
    let timedOut = false;
    let limit: ReturnType<typeof setTimeout> | undefined;
    const timer = setTimeout(async () => {
      setFetched({ url });
      limit = setTimeout(() => {
        timedOut = true;
        ctl.abort();
      }, 8000);
      try {
        const res = await fetch(new URL(`api/article?url=${encodeURIComponent(url)}`, document.baseURI).toString(), { signal: ctl.signal });
        const body = (await res.json().catch(() => ({}))) as Partial<Article> & { error?: string };
        if (!res.ok || (!body.title && !body.body)) setFetched({ url, error: body.error ? t(body.error) : t('본문을 받지 못했습니다 ({status}).', { status: res.status }) });
        else setFetched({ url, article: { url, title: body.title ?? '', description: body.description ?? '', body: body.body ?? '' } });
      } catch (e) {
        if (timedOut) setFetched({ url, error: t('본문을 받지 못했습니다 (시간 초과).') });
        else if ((e as Error)?.name !== 'AbortError') setFetched({ url, error: t('본문을 받지 못했습니다 (연결 실패).') });
      } finally {
        clearTimeout(limit);
      }
    }, 300);
    return () => {
      clearTimeout(timer);
      clearTimeout(limit);
      ctl.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);
  const state = url ? (fetched?.url === url ? fetched : { url }) : undefined;
  const pasted = useMemo(() => splitPasted(deferredText), [deferredText]);
  const result = useMemo(() => {
    if (state?.article) return matchArticle(`${state.article.title} ${state.article.description}`, state.article.body);
    if (url) return matchText(slugWords(url));
    return pasted.body ? matchArticle(pasted.title, pasted.body) : matchText(deferredText);
  }, [state?.article, url, pasted, deferredText]);
  // 글에 정격(A·kA·kV·kW·P…)이 있으면 찾은 기기마다 사양 검색을 함께 (2026-12-03 영업 검토) — 기사면 제목·본문에서
  const specSource = state?.article ? `${state.article.title} ${state.article.description} ${state.article.body}` : deferredText;
  const specReqs = useMemo(() => parseSpecs(specSource.slice(0, 20000)), [specSource]);
  const loading = !!url && !state?.article && !state?.error;
  const data = getData();
  const empty = !deferredText.trim();
  // 결과 묶음 (2026-11-27 사용자: 위 '대응 묶음'과 아래 묶음이 따로 놀아 헷갈림 → 번호 붙은 한 흐름으로)
  //  ① 직접 대응 — 기사 속 제품군과 같은 종류의 자사 제품
  //  ② 관련 제품 — 기사 속 제품이 자사 범위 밖일 때 함께 쓰는 자사 제품 (직접 대체품 아님)
  //  ③ 프로젝트 — 기사가 데이터센터·송배전 등 프로젝트일 때 그 계통에 들어가는 자사 제품 (위에 나온 것 제외)
  //  ④ 본문 언급 — 본문에 곁가지로 나온 제품군
  const view = useMemo(() => {
    const covRank = (c?: string) => (c === 'owned' ? 0 : c === 'partial' ? 1 : c === 'affiliate' || c === 'sourced' || c === 'developing' ? 2 : 3);
    const shown = result.hits.slice(0, 12);
    const cov = (h: EquipmentHit) => data.equipmentTypeById.get(h.eq)?.coverage;
    const name = (id: string) => data.equipmentTypeById.get(id)?.name ?? id;
    const bodyOnly = (h: EquipmentHit) => !h.adjacentTo && !!h.bodyTerms?.length && h.bodyTerms.length === h.terms.length;
    const direct = shown.filter((h) => !h.adjacentTo && !h.companionOf && !bodyOnly(h) && cov(h) !== 'na');
    const companion = shown.filter((h) => h.companionOf);
    const compNames = [...new Set(companion.map((h) => name(h.companionOf!)))].join('·');
    const outOfScope = shown.filter((h) => !h.adjacentTo && cov(h) === 'na');
    const related = shown.filter((h) => h.adjacentTo);
    const mention = shown.filter((h) => !h.companionOf && bodyOnly(h) && cov(h) !== 'na');
    const srcNames = [...new Set([...outOfScope.map((h) => h.eq), ...related.map((h) => h.adjacentTo!)].map(name))].join('·');
    const used = new Set(shown.map((h) => h.eq));
    const onlyProject = direct.length === 0 && related.length === 0;
    type Group = { id: string; title: string; desc: string; items: EquipmentHit[]; compact?: boolean; preset?: string; testId: string };
    const groups: Group[] = [
      { id: 'direct', testId: 'counter-group-direct', title: t('직접 대응 제품'), desc: t('기사에 나온 제품군과 같은 종류의 자사 제품입니다.'), items: direct },
      {
        id: 'related',
        testId: 'counter-group-related',
        title: t('{names} 관련 제품 — 직접 대체품 아님', { names: srcNames }),
        desc: t('기사 속 제품({names})은 자사 사업 범위 밖입니다. 아래는 그 제품과 함께 쓰는 자사 제품으로, 같은 현장에 함께 제안할 수 있습니다.', { names: srcNames }),
        items: related,
      },
      {
        id: 'companion',
        testId: 'counter-group-companion',
        title: t('{names} 함께 쓰는 제품', { names: compNames }),
        desc: t('기사의 {names}을(를) 구성할 때 함께 들어가는 자사 제품입니다. 같은 사업에 함께 제안할 수 있습니다.', { names: compNames }),
        items: companion,
      },
      ...result.projects.map((pj) => {
        const label = inSentence(projectLabel(pj));
        return {
        id: `project-${pj.id}`,
        testId: `counter-project-${pj.id}`,
        title: t('{label} 프로젝트로 제안할 수 있는 제품', { label }),
        desc: onlyProject
          ? t('기사에 특정 제품군은 나오지 않았지만 {label} 프로젝트로 보여, 그 계통에 들어가는 자사 제품을 보여 줍니다.', { label })
          : t('기사가 {label} 프로젝트이기도 해서, 위에 나온 것 말고 그 계통에 함께 들어가는 기기입니다. 아이콘은 자사 보유 상태입니다.', { label }),
        items: pj.equipment
          .filter((id) => data.equipmentTypeById.has(id) && !used.has(id))
          .map((id): EquipmentHit => ({ eq: id, score: 0, terms: [], project: label }))
          .filter((h) => !cv || !NO_LS_PRODUCT.includes(cov(h) ?? 'na'))
          .sort((a, b) => covRank(cov(a)) - covRank(cov(b))),
        compact: !onlyProject,
        preset: pj.preset,
        };
      }),
      { id: 'mention', testId: 'counter-group-mention', title: t('본문에 언급된 제품'), desc: t('기사 본문에 곁가지로 나온 제품군입니다. 기사 주제와 직접 관련이 없을 수 있습니다.'), items: mention },
    ]
      // 고객 보기: 자사 제품이 없는 카드(미보유·개발 중)는 빼고 LS 제품만 (2026-12-03)
      .map((g) => (cv ? { ...g, items: g.items.filter((h) => !NO_LS_PRODUCT.includes(cov(h) ?? 'na')) } : g))
      .filter((g) => g.items.length > 0);
    // 자사 대응 불가·제한 기기 상세 (2026-12-02 사용자: 불가능 제품을 좀 더 상세히) — 기사 속 → 본문 언급 → 프로젝트 구성 순
    // origin.label 은 화면 표기, article/project 는 판단용 (표기가 언어마다 달라 글자로 비교하지 않음)
    const origin = new Map<string, { label: string; article?: boolean; project?: boolean }>();
    for (const h of [...direct, ...outOfScope]) if (!origin.has(h.eq)) origin.set(h.eq, { label: t('기사 속 제품'), article: true });
    for (const h of mention) if (!origin.has(h.eq)) origin.set(h.eq, { label: t('본문 언급') });
    for (const g of groups) if (g.id.startsWith('project-')) for (const h of g.items) if (!origin.has(h.eq)) origin.set(h.eq, { label: t('{label} 프로젝트 구성', { label: h.project ?? '' }), project: true });
    const gaps = gapList([...origin.keys()]).map((d) => {
      const o = origin.get(d.eq)!;
      return { ...d, origin: o.label, fromProject: o.project, fromArticle: o.article };
    });
    const articleOk = [...direct].filter((h) => cov(h) === 'owned').length;
    const articleGap = gaps.filter((g) => g.fromArticle).length;
    return { groups, direct, outOfScope, related, srcNames, gaps, articleOk, articleGap };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result, cv]);
  const groups = view.groups;
  const CIRCLED = ['①', '②', '③', '④', '⑤', '⑥', '⑦'];

  // ── 결과 공유 (2026-12-03 영업 검토): 링크 복사 · 요약 복사 · 인쇄 ──
  const appUrl = (path: string) => withShareParams(`${window.location.origin}${window.location.pathname}${window.location.search}#${path}`);
  const qNow = text.trim();
  const longText = !!qNow && !qFitsUrl(qNow);
  const flash = (msg: string) => {
    setCopyMsg(msg);
    window.setTimeout(() => setCopyMsg((m) => (m === msg ? '' : m)), 6000);
  };
  const copyLink = async () => {
    const link = appUrl(longText || !qNow ? '/counter' : `/counter?q=${encodeURIComponent(qNow)}`);
    const ok = await copyText(link);
    if (!ok) flash(t('복사하지 못했습니다 — 주소 창의 주소를 직접 복사하세요.'));
    else flash(longText ? t('링크를 복사했습니다. 긴 글은 링크에 담지 않습니다 — 요약 복사를 쓰세요.') : t('링크를 복사했습니다.'));
  };
  const summaryText = () => {
    const lines: string[] = [];
    const title = state?.article?.title || (pasted.body ? pasted.title : qNow.split('\n')[0]).slice(0, 160);
    lines.push(`${t('경쟁 대응')} — ${title}`);
    lines.push(`${t('경쟁사')}: ${result.competitors.length ? result.competitors.map(competitorName).join(', ') : t('찾지 못함')}`);
    const groupsLine = [...view.direct.map((h) => eqLabel(data.equipmentTypeById.get(h.eq)!)), ...view.outOfScope.map((h) => data.equipmentTypeById.get(h.eq)!.name)];
    lines.push(`${t('기사 속 제품군')}: ${groupsLine.length ? groupsLine.join(', ') : t('특정 제품군 없음')}`);
    if (result.projects.length) lines.push(`${t('프로젝트')}: ${result.projects.map(projectLabel).join(', ')}`);
    lines.push('');
    lines.push(`${t('LS ELECTRIC 대응 제품')}:`);
    let n = 0;
    for (const g of groups) {
      for (const h of g.items) {
        const e = data.equipmentTypeById.get(h.eq)!;
        const prods = candidateProducts(h.eq).slice(0, 5);
        if (!prods.length) continue;
        n += 1;
        lines.push(`- ${eqLabel(e)}: ${prods.map((p) => p.name).join(', ')}`);
        lines.push(`  ${appUrl(`/equipment/${h.eq}`)}`);
      }
    }
    if (!n) lines.push(`- ${t('찾지 못함')}`);
    if (!cv && view.gaps.length) {
      lines.push('');
      lines.push(`${t('자사 대응 불가·제한')} (${t('내부용')}):`);
      for (const g of view.gaps) lines.push(`- ${data.equipmentTypeById.get(g.eq)?.name ?? g.eq} · ${g.origin}`);
    }
    lines.push('');
    lines.push(t('키워드 사전으로 자동 연결한 참고 결과입니다. 사양·대응 여부는 카탈로그와 사업부 확인이 필요합니다.'));
    return lines.join('\n');
  };
  const copySummary = async () => {
    const ok = await copyText(summaryText());
    flash(ok ? t('요약을 복사했습니다.') : t('복사하지 못했습니다.'));
  };

  return (
    <div className="pg cnt" data-testid="counter-page">
      <PageHeader
        crumbs={[]}
        className="pghead--center"
        title={t('경쟁 대응')}
        lead={cv ? t('기사나 제품 사양을 넣으면, 맞는 LS ELECTRIC 제품을 찾아 드립니다.') : t('경쟁사 기사나 제품 사양을 넣으면, 대응할 자사 제품을 찾아 드립니다.')}
      />

      {specFinder && (
        <div className="cnt-modes" role="tablist" aria-label={t('입력 방식')}>
          <button type="button" role="tab" id="cnt-tab-news" aria-selected={mode === 'news'} aria-controls="cnt-panel" className="cnt-modes__btn" onClick={() => setMode('news')} data-testid="counter-mode-news">
            {t('뉴스·경쟁사 제품명')}
          </button>
          <button type="button" role="tab" id="cnt-tab-spec" aria-selected={mode === 'spec'} aria-controls="cnt-panel" className="cnt-modes__btn" onClick={() => setMode('spec')} data-testid="counter-mode-spec">
            {t('사양·견적 파일')}
          </button>
        </div>
      )}

      <div id="cnt-panel" className="cnt-panel" role={specFinder ? 'tabpanel' : undefined} aria-labelledby={specFinder ? (showSpec ? 'cnt-tab-spec' : 'cnt-tab-news') : undefined}>
      {showSpec ? (
        <SpecFinder />
      ) : (
      <>

      <section className="pg-card cnt-input" aria-labelledby="cnt-q-label">
        <label id="cnt-q-label" htmlFor="cnt-q" className="cnt-input__label">
          {t('뉴스 기사 주소, 기사 제목·본문, 또는 경쟁사 제품명')}
        </label>
        <textarea
          id="cnt-q"
          className="cnt-input__box"
          rows={4}
          value={text}
          placeholder={t('기사 주소(https://…)를 넣으면 본문까지 읽어 판단합니다.\n또는 첫 줄에 제목, 다음 줄부터 본문을 붙여 넣으세요.')}
          onChange={(e) => setText(e.target.value)}
          data-testid="counter-input"
        />
        <div className="cnt-samples" role="group" aria-label={t('예시 기사')}>
          <span className="cnt-samples__label">{t('예시')}</span>
          {(currentLang() === 'en' ? SAMPLES_EN : SAMPLES).map((s) => (
            <button key={s} type="button" className="cnt-chip" onClick={() => setText(s)} data-testid="counter-sample" lang={langOf(s)}>
              {s.length > 40 ? `${s.slice(0, 40)}…` : s}
            </button>
          ))}
        </div>
        <p className="cnt-note m-only" role="note">
          {t('참고 결과입니다 — 실제 대응 여부·사양은 카탈로그와 사업부 확인이 필요합니다.')}
        </p>
        <p className="cnt-note m-hide" role="note">
          {t('제목에서 찾은 말을 가장 크게, 본문에서만 찾은 말은 낮은 비중으로 봅니다 (본문에서만 한 번 스친 일반어는 뺌). 키워드·경쟁사 시리즈명 사전으로 자동 연결한 참고 결과입니다. 실제 대응 가능 여부와 사양 비교는 제품 카탈로그와 사업부 확인이 필요합니다.')}
        </p>
      </section>

      {!empty && (url || pasted.body) && (
        <section className="pg-card cnt-source" aria-live="polite" data-testid="counter-source">
          {url ? (
            loading ? (
              <p className="cnt-muted">{t('기사 본문을 읽는 중…')}</p>
            ) : state?.article ? (
              <>
                <p>
                  <b>{t('기사 본문까지 읽어 판단했습니다.')}</b> <span className="cnt-muted">{t('본문 {n}자', { n: state.article.body.length.toLocaleString() })}</span>
                </p>
                <p className="cnt-source__title" data-testid="counter-article-title">{state.article.title || t('(제목 없음)')}</p>
                {state.article.description && <p className="cnt-muted cnt-source__desc">{state.article.description}</p>}
              </>
            ) : (
              <p data-testid="counter-article-error">
                <b>{t('본문을 읽지 못해 주소의 단어로만 판단했습니다.')}</b> <span className="cnt-muted">{state?.error} {t('기사 제목과 본문을 직접 붙여 넣으면 더 정확합니다.')}</span>
              </p>
            )
          ) : (
            <p>
              <b>{t('첫 줄을 제목, 나머지를 본문으로 보고 판단했습니다.')}</b> <span className="cnt-muted">{t('본문 {n}자', { n: pasted.body.length.toLocaleString() })}</span>
            </p>
          )}
        </section>
      )}

      {!empty && !loading && (
        <div className="cnt-results" aria-live="polite" data-testid="counter-results">
          <section className="pg-card cnt-summary" aria-label={t('이 기사에서 찾은 것')} data-testid="counter-summary">
            <div className="cnt-summary__top">
              <h2 className="cnt-summary__h">{t('이 기사에서 찾은 것')}</h2>
              <div className="cnt-share no-print" role="group" aria-label={t('결과 공유')} data-testid="counter-share">
                <button type="button" className="btn btn--secondary btn--sm" onClick={copyLink} data-testid="counter-copy-link">
                  {t('링크 복사')}
                </button>
                <button type="button" className="btn btn--secondary btn--sm" onClick={copySummary} data-testid="counter-copy-summary">
                  {t('요약 복사')}
                </button>
                <button type="button" className="btn btn--secondary btn--sm" onClick={() => window.print()} data-testid="counter-print">
                  {t('인쇄')}
                </button>
              </div>
            </div>
            {longText && (
              <p className="cnt-muted cnt-share__note" data-testid="counter-long-note">
                {t('긴 글은 링크에 담지 않습니다 — 요약 복사를 쓰세요.')}
              </p>
            )}
            <p className="cnt-share__msg" role="status" aria-live="polite" data-testid="counter-share-msg">
              {copyMsg}
            </p>
            <dl className="cnt-summary__dl">
              <dt>{t('경쟁사')}</dt>
              <dd>
                {result.competitors.length > 0
                  ? result.competitors.map((c) => (
                      <span key={c.id} className="cnt-tag" data-testid="counter-competitor">
                        {competitorName(c)}
                      </span>
                    ))
                  : <span className="cnt-muted">{t('찾지 못함')}</span>}
              </dd>
              <dt>{t('기사 속 제품군')}</dt>
              <dd>
                {view.direct.length + view.outOfScope.length > 0 ? (
                  <>
                    {view.direct.map((h) => eqLabel(data.equipmentTypeById.get(h.eq)!)).join(', ')}
                    {view.outOfScope.length > 0 && (
                      <span className="cnt-muted">
                        {view.direct.length ? ' · ' : ''}
                        {view.outOfScope.map((h) => data.equipmentTypeById.get(h.eq)!.name).join(', ')} ({t('자사 사업 범위 밖')})
                      </span>
                    )}
                  </>
                ) : (
                  <span className="cnt-muted">{t('특정 제품군 없음')}</span>
                )}
              </dd>
              {!cv && view.direct.length + view.outOfScope.length > 0 && (
                <>
                  <dt>{t('자사 대응')}</dt>
                  <dd data-testid="counter-verdict">
                    <span className="cnt-verdict cnt-verdict--ok">{t('가능 {n}', { n: view.articleOk })}</span>{' '}
                    <span className={`cnt-verdict ${view.articleGap ? 'cnt-verdict--gap' : ''}`}>{t('불가·제한 {n}', { n: view.articleGap })}</span>{' '}
                    {/* 아래 상세는 프로젝트 구성 기기까지 보여 줘 숫자가 달라 보였음 — 무엇이 더 들어갔는지 표시 (2026-12-02 페르소나 검토) */}
                    {view.gaps.length > view.articleGap && <span className="cnt-muted">{t('(상세는 프로젝트 구성 기기 포함 {n})', { n: view.gaps.length })} </span>}
                    {view.gaps.length > 0 && (
                      <button type="button" className="cnt-linkbtn" onClick={() => scrollToGap()}>
                        {t('불가·제한 상세 보기 ↓')}
                      </button>
                    )}
                  </dd>
                </>
              )}
              {result.projects.length > 0 && (
                <>
                  <dt>{t('프로젝트')}</dt>
                  <dd>{result.projects.map(projectLabel).join(', ')}</dd>
                </>
              )}
            </dl>
          </section>

          {groups.length === 0 ? (
            <p className="pg-card cnt-none" data-testid="counter-none">
              {view.outOfScope.length > 0 ? `${t('기사 속 제품군({names})이 자사 사업 범위 밖이고, 함께 쓰는 자사 제품도 사전에 없습니다.', { names: view.outOfScope.map((h) => data.equipmentTypeById.get(h.eq)!.name).join(', ') })} ` : ''}
              {t('대응할 제품군을 찾지 못했습니다. 제품 종류가 드러나는 말(예: 차단기, 변압기, 인버터, switchgear, UPS)이나 경쟁사 시리즈명(예: Masterpact, Emax, SINAMICS)을 넣어 보세요.')}
            </p>
          ) : (
            groups.map((g, gi) => (
            <section key={g.id} className={`cnt-group cnt-group--${g.id.startsWith('project') ? 'project' : g.id}`} aria-labelledby={`cnt-g-${g.id}`} data-testid={g.testId}>
              <div className="cnt-group__head">
                <h2 id={`cnt-g-${g.id}`} className="cnt-group__title">
                  <span className="cnt-group__no" aria-hidden="true">{CIRCLED[gi]}</span> {g.title} <span className="cnt-group__n">{g.items.length}</span>
                </h2>
                {g.preset && (
                  <Link className="btn btn--secondary btn--sm" to={`/builder?preset=${g.preset}`} data-testid="counter-open-preset">
                    {t('단선도 예시로 열기 →')}
                  </Link>
                )}
              </div>
              <p className="cnt-group__desc">{g.desc}</p>
            {g.compact ? (
              <ul className="cnt-bundle">
                {g.items.map((h) => {
                  const e = data.equipmentTypeById.get(h.eq)!;
                  const n = candidateProducts(h.eq).length;
                  return (
                    <li key={h.eq}>
                      <Link to={`/equipment/${h.eq}`} className="cnt-bundle__item" data-testid={`counter-hit-${h.eq}`}>
                        {!cv && <CoverageBadge coverage={e.coverage} variant="icon" />}
                        <span>{eqLabel(e)}</span>
                        <span className="cnt-muted">{cv ? (n ? t('제품 {n}', { n }) : customerResp(e.coverage)) : `${COVERAGE_LABELS[e.coverage]}${n ? ` · ${t('제품 {n}', { n })}` : ''}`}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : (
            <ol className="cnt-hits">
              {g.items.map((h) => {
                const e = data.equipmentTypeById.get(h.eq)!;
                const products = candidateProducts(h.eq);
                const adj = h.adjacentTo ? data.equipmentTypeById.get(h.adjacentTo) : undefined;
                const compOf = h.companionOf ? data.equipmentTypeById.get(h.companionOf) : undefined;
                // 본문에서만 찾은 제품군 — 기사 주제가 아니라 곁가지 언급일 수 있어 '대응'이라 단정하지 않음
                const bodyOnly = !adj && !!h.bodyTerms?.length && h.bodyTerms.length === h.terms.length;
                return (
                  <li key={h.eq} className={`pg-card cnt-hit cnt-hit--${cv ? 'cv' : e.coverage}${adj ? ' cnt-hit--related' : ''}`} data-testid={`counter-hit-${h.eq}`}>
                    <div className="cnt-hit__head">
                      <h3 className="cnt-hit__title">
                        <Link to={`/equipment/${h.eq}`}>{eqLabel(e)}</Link>
                      </h3>
                      {!cv && <CoverageBadge coverage={e.coverage} />}
                    </div>
                    <p className="cnt-hit__resp">
                      <b>{compOf ? t('{name} 구성 제품', { name: compOf.name }) : adj ? t('{name} 관련 자사 제품', { name: adj.name }) : bodyOnly && (e.coverage === 'owned' || e.coverage === 'partial') ? t('본문에 언급된 관련 자사 제품') : cv ? customerResp(e.coverage) : RESPONSE_LABEL[e.coverage]}</b> · {LAYER_LABELS[e.layer]}
                    </p>
                    <p className="cnt-hit__why">
                      {h.project ? (
                        <>{t('{label} 프로젝트에 들어가는 기기입니다.', { label: h.project })}</>
                      ) : compOf ? (
                        <>{t('{role} 자사 제품입니다.', { role: companionRole(compOf.id) ?? t('{name}과(와) 함께 쓰는', { name: compOf.name }) })}</>
                      ) : adj ? (
                        <>
                          {t('경쟁사 제품({name})은 자사 사업 범위 밖입니다. 이 기기는 {role} 자사 제품이라 같은 현장에 제안할 수 있습니다 (직접 대체품 아님).', {
                            name: adj.name,
                            role: adjacentRole(adj.id) ?? t('{name}과(와) 함께 쓰는', { name: adj.name }),
                          })}
                        </>
                      ) : (
                        <>
                          {h.terms.some((w) => !h.bodyTerms?.includes(w)) && <>{t('찾은 말:')} {h.terms.filter((w) => !h.bodyTerms?.includes(w)).map((w) => `'${w}'`).join(', ')}</>}
                          {h.bodyTerms?.length ? (
                            <span className={h.terms.length > h.bodyTerms.length ? 'cnt-muted' : undefined}>
                              {h.terms.length > h.bodyTerms.length ? ` · ${t('본문:')} ` : `${t('본문에서 찾은 말:')} `}
                              {h.bodyTerms.map((w) => `'${w}'`).join(', ')}
                            </span>
                          ) : null}
                        </>
                      )}
                    </p>
                    {products.length > 0 ? (
                      <ul className="cnt-products" aria-label={t('{name} 자사 제품', { name: e.name })}>
                        {products.slice(0, 8).map((p) => (
                          <li key={p.id}>
                            <Link to={`/product/${encodeURIComponent(p.id)}`} className="cnt-product" data-testid="counter-product">
                              {p.name}
                            </Link>
                          </li>
                        ))}
                        {products.length > 8 && <li className="cnt-muted">{t('외 {n}개', { n: products.length - 8 })}</li>}
                      </ul>
                    ) : (
                      <p className="cnt-muted">{e.coverage === 'owned' || e.coverage === 'partial' ? t('제품맵에 개별 제품으로 올라 있지 않습니다 (시스템·일괄 공급).') : t('고를 수 있는 자사 제품이 없습니다.')}</p>
                    )}
                    {specReqs.length > 0 && products.length > 0 && <SpecFit eq={e} requests={specReqs} customer={cv} />}
                    {!cv && e.coverage !== 'owned' && view.gaps.some((x) => x.eq === h.eq) && (
                      <p className="cnt-hit__more">
                        <button type="button" className="cnt-linkbtn" onClick={() => scrollToGap(h.eq)} data-testid="counter-gap-jump">
                          {t('대응이 안 되는 이유와 대안 보기 ↓')}
                        </button>
                      </p>
                    )}
                    {products.length >= 2 && (
                      <p className="cnt-hit__more">
                        <Link to={`/compare?type=product&ids=${products.slice(0, 3).map((p) => encodeURIComponent(p.id)).join(',')}`}>{t('사양 비교하기 →')}</Link>
                      </p>
                    )}
                  </li>
                );
              })}
            </ol>
            )}
            </section>
            ))
          )}
          {!cv && view.gaps.length > 0 && <GapSection gaps={view.gaps} />}
        </div>
      )}
      </>
      )}
      </div>
    </div>
  );
}
