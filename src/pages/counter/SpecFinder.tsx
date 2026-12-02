/**
 * 경쟁 대응 — 사양·파일로 자사 대응 제품 찾기 (2026-12-01)
 * 경쟁사 제품 사양(종류 + 숫자)을 쓰거나 붙여 넣거나, 사양서·견적 파일(PDF·Excel·Word·CSV·TXT)을 넣으면
 * 줄(항목)마다 자사 제품·옵션 중 카탈로그 정격으로 충족하는 것을 찾고, 충족하는 제품이 없으면 '개발 필요'를 알린다.
 * 파일은 브라우저 안에서만 읽는다.
 */
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import CoverageBadge from '../../components/common/CoverageBadge';
import { useSpecs, SPECS_ERROR_TEXT } from '../../components/compare/useSpecs';
import { resolveProducts, useData } from '../../data/load';
import { readSpecFile, SPEC_FILE_ACCEPT } from '../../lib/counter/fileText';
import { FIELD_LABEL, analyzeSpecText, ownFromTitle, type DocTrace, type OwnCatalog, type FieldCheck, type ItemVerdict, type ProductResult, type SpecAnalysis, type SpecRequest, type SpecSearch } from '../../lib/counter/spec';
import { eqLabel } from '../../lib/labels';
import './SpecFinder.css';

const EXAMPLES = ['MCCB 3P 250A 50kA', 'ACB 4000A 100kA', 'VCB 24kV 630A 25kA', '인버터 37kW', 'ELCB 30mA', 'ACB 8000A'];
const LIST_EXAMPLE = 'ACB 4P 4000A 100kA 2EA\nMCCB 3P 250A 50kA 12EA\nVCB 24kV 630A 25kA 3EA\nELCB 2P 30mA 20EA\nACB 8000A 1EA';

const VERDICT_TEXT: Record<ItemVerdict, string> = { ok: '대응 가능', unknown: '확인 필요', dev: '개발 필요', incomplete: '종류·사양 부족' };

function checkText(c: FieldCheck, req: SpecRequest) {
  const label = FIELD_LABEL[c.field];
  if (c.verdict === 'unknown') return `${label} ${req.text}: 카탈로그 정격표에 없음 (확인 필요)`;
  return `${label} ${req.text}: ${c.verdict === 'ok' ? '충족' : '미충족'} (${c.have})`;
}

export default function SpecFinder() {
  const data = useData();
  const specs = useSpecs('counter-spec');
  const [q, setQ] = useState('');
  // 분석할 글: 직접 쓴 글 또는 파일 글자 (파일 글자는 입력창에 넣지 않음 — 큰 파일이 입력창을 무겁게 해 화면이 멈추던 문제)
  const [source, setSource] = useState<{ text: string; from: 'typed' | 'file'; name?: string } | null>(null);
  const [file, setFile] = useState<{ name: string; status: 'reading' | 'done' | 'error'; error?: string; lines?: number; pages?: number; readPages?: number; chars?: number } | null>(null);
  const [pick, setPick] = useState(0);
  const [drag, setDrag] = useState(false);
  const [analysis, setAnalysis] = useState<SpecAnalysis | null>(null);
  const [busy, setBusy] = useState(false);
  // 글자 정보가 없는 PDF인데 파일명에 자사 제품명이 있을 때 (2026-12-02)
  const [titleOwn, setTitleOwn] = useState<OwnCatalog | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // 분석은 '분석 중…'을 먼저 그린 뒤 다음 틱에 (긴 파일에서 화면이 굳어 보이지 않게)
  useEffect(() => {
    if (!source?.text.trim() || specs.status !== 'ready') {
      setAnalysis(null);
      return;
    }
    setBusy(true);
    const t = setTimeout(() => {
      setAnalysis(analyzeSpecText(source.text, specs.map, data, { title: source.name }));
      setPick(0);
      setBusy(false);
    }, 30);
    return () => clearTimeout(t);
  }, [source, specs, data]);

  const run = (v: string) => {
    setQ(v);
    setFile(null);
    setSource({ text: v, from: 'typed' });
    setTitleOwn(null);
  };
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setFile({ name: f.name, status: 'reading' });
    setTitleOwn(null);
    try {
      const { text, pages, readPages } = await readSpecFile(f);
      const title = f.name.replace(/\.[a-z0-9]+$/i, '').replace(/[_%]+/g, ' ');
      if (!text.trim()) {
        // 스캔·그림 PDF — 사양 숫자는 못 읽지만 파일명에 자사 제품명이 있으면 그 제품을 보여 줌
        const own = ownFromTitle(title, data);
        if (own) {
          setFile({ name: f.name, status: 'done', lines: 0 });
          setSource(null);
          setTitleOwn(own);
          return;
        }
        throw new Error('파일에 글자 정보가 없습니다 — 스캔본이거나 글자를 그림으로 바꾼 PDF라 읽을 수 없습니다. 글자를 선택·복사할 수 있는 PDF나 Excel·Word 파일을 넣어 주세요');
      }
      setFile({ name: f.name, status: 'done', lines: text.split('\n').length, pages, readPages, chars: text.length });
      setQ('');
      setSource({ text, from: 'file', name: title });
    } catch (e) {
      setFile({ name: f.name, status: 'error', error: e instanceof Error ? e.message : String(e) });
    }
  };

  const items = analysis?.items;
  const counts = items ? (['ok', 'unknown', 'dev', 'incomplete'] as ItemVerdict[]).map((v) => [v, items.filter((i) => i.verdict === v).length] as const) : [];
  const cur = items?.[Math.min(pick, items.length - 1)];

  return (
    <section
      className={`pg-card cnt-spec${drag ? ' is-drag' : ''}`}
      aria-labelledby="cnt-spec-h"
      data-testid="spec-finder"
      onDragOver={(e) => {
        e.preventDefault();
        if (!drag) setDrag(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrag(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDrag(false);
        void onFile(e.dataTransfer.files[0]);
      }}
    >
      <h2 id="cnt-spec-h" className="cnt-spec__h">사양·파일로 자사 대응 제품 찾기</h2>
      <p className="cnt-spec__lead">경쟁사 제품의 종류와 사양을 쓰거나 사양서·견적 파일을 넣으면, 그 사양을 충족하는 자사 제품·옵션을 찾습니다. 충족하는 제품이 없으면 개발이 필요하다고 알려 드립니다.</p>
      <ol className="cnt-spec__how" aria-label="분석 방법" data-testid="spec-how">
        <li>
          <b>① 제품 종류</b> 글에서 제품 종류를 찾습니다 (ACB·MCCB·VCB·인버터·소프트 스타터 등 경쟁 대응 사전).
        </li>
        <li>
          <b>② 사양 숫자</b> 정격전류(A)·차단전류(kA)·전압(V·kV)·극수(P)·출력(kW)·용량(kVA)·감도(mA)를 읽습니다.
        </li>
        <li>
          <b>③ 비교</b> 자사 제품·옵션의 카탈로그 정격표와 비교해 대응 가능 / 확인 필요(정격표에 그 항목 없음) / 미충족으로 나눕니다.
        </li>
        <li>
          <b>여러 줄·파일</b> 줄마다 제품 종류와 숫자가 함께 있으면 견적 목록으로 보고 줄마다, 아니면 사양서·카탈로그 한 부로 보고 가장 많이 나온 제품 종류와 문서에 나온 최대 정격으로 판단합니다. 파일은 이 브라우저 안에서만 읽습니다.
        </li>
      </ol>
      <form
        className="cnt-spec__form"
        onSubmit={(e) => {
          e.preventDefault();
          run(q);
        }}
      >
        <label htmlFor="cnt-spec-q" className="visually-hidden">
          제품 종류와 사양 (여러 줄 가능)
        </label>
        <textarea
          id="cnt-spec-q"
          className="cnt-spec__input"
          rows={3}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) run(q);
          }}
          placeholder={'예: MCCB 3P 250A 50kA\n여러 제품이면 한 줄에 하나씩 (견적·사양 목록 붙여 넣기)'}
          data-testid="spec-input"
        />
        <div className="cnt-spec__actions">
          <button type="submit" className="cnt-spec__go" data-testid="spec-go">
            분석
          </button>
          <button type="button" className="cnt-spec__file" onClick={() => fileRef.current?.click()} data-testid="spec-file-btn">
            파일 넣기
          </button>
          <input
            ref={fileRef}
            type="file"
            accept={SPEC_FILE_ACCEPT}
            hidden
            onChange={(e) => {
              void onFile(e.target.files?.[0]);
              e.target.value = '';
            }}
            data-testid="spec-file"
          />
        </div>
      </form>
      <p className="cnt-spec__filehint">PDF · Excel(.xlsx) · Word(.docx) · CSV · TXT — 이 상자에 끌어다 놓아도 됩니다. 스캔 이미지 PDF는 글자를 읽을 수 없습니다.</p>
      {file && (
        <p className={`cnt-spec__filestate cnt-spec__filestate--${file.status}`} role="status" data-testid="spec-file-state">
          {file.status === 'reading' ? `${file.name} 읽는 중…` : file.status === 'done' ? (titleOwn ? `파일: ${file.name} — 글자 정보가 없는 PDF(스캔·그림)라 파일명으로 판단했습니다.` : `파일: ${file.name} (${file.pages ? `${file.pages}쪽 중 ${file.readPages}쪽, ` : ''}${file.lines?.toLocaleString()}줄 · ${file.chars?.toLocaleString()}자) 을(를) 읽었습니다.`) : `${file.name}: ${file.error}`}
        </p>
      )}
      <div className="cnt-samples" role="group" aria-label="사양 예시">
        <span className="cnt-samples__label">예시</span>
        {EXAMPLES.map((s) => (
          <button key={s} type="button" className="cnt-chip" onClick={() => run(s)} data-testid="spec-sample">
            {s}
          </button>
        ))}
        <button type="button" className="cnt-chip" onClick={() => run(LIST_EXAMPLE)} data-testid="spec-sample-list">
          견적 목록 예시 (5줄)
        </button>
      </div>

      {source && specs.status === 'loading' && <p className="cnt-muted">사양 데이터를 불러오는 중…</p>}
      {source && specs.status === 'error' && <p className="cnt-muted">{SPECS_ERROR_TEXT}</p>}
      {busy && (
        <p className="cnt-muted" role="status" data-testid="spec-busy">
          분석 중…
        </p>
      )}

      {titleOwn && (
        <div className="cnt-spec__result" aria-live="polite" data-testid="spec-title-own">
          <OwnCatalogBlock own={titleOwn} note={`파일명에 자사 제품명(${titleOwn.key.toUpperCase()})이 있어 자사 ${titleOwn.eq.name} 자료로 보입니다. 글자를 읽을 수 없는 PDF라 사양 숫자는 비교하지 못했습니다 — 사양을 비교하려면 글자를 선택할 수 있는 카탈로그 PDF를 넣거나 사양을 직접 입력해 주세요.`} />
        </div>
      )}

      {analysis && items && !busy && (
        <div className="cnt-spec__result" aria-live="polite" data-testid="spec-result">
          {analysis.mode !== 'single' && (
            <p className="cnt-spec__mode" data-testid="spec-mode">
              {analysis.mode === 'list' ? (
                <>
                  <b>견적·사양 목록으로 판단</b> — 전체 {analysis.lineCount.toLocaleString()}줄 중 제품 종류와 사양 숫자가 함께 있는 {items.length}줄을 항목마다 분석했습니다.
                </>
              ) : (
                <>
                  <b>사양서·카탈로그 한 부로 판단</b> — 전체 {analysis.lineCount.toLocaleString()}줄. 주 제품: {analysis.why ?? '찾지 못함'}. 사양은 문서에 나온 최대 정격으로 비교했습니다.
                </>
              )}
            </p>
          )}
          {items.length > 1 && (
            <>
              <p className="cnt-spec__sum" data-testid="spec-summary">
                <b>{items.length}개 항목 분석</b>
                {counts
                  .filter(([, n]) => n > 0)
                  .map(([v, n]) => (
                    <span key={v} className={`cnt-spec__pill cnt-spec__pill--${v}`}>
                      {VERDICT_TEXT[v]} {n}
                    </span>
                  ))}
              </p>
              <div className="cnt-spec__tablewrap">
                <table className="cnt-spec__table" data-testid="spec-table">
                  <thead>
                    <tr>
                      <th scope="col">항목</th>
                      <th scope="col">판정</th>
                      <th scope="col">자사 제품</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((it, i) => {
                      const best = it.search.results[0];
                      return (
                        <tr key={i} className={i === pick ? 'is-picked' : undefined}>
                          <td>
                            <button type="button" className="cnt-spec__rowbtn" onClick={() => setPick(i)} aria-pressed={i === pick} data-testid={`spec-item-${i}`}>
                              {it.line}
                            </button>
                          </td>
                          <td>
                            <span className={`cnt-spec__pill cnt-spec__pill--${it.verdict}`}>{VERDICT_TEXT[it.verdict]}</span>
                          </td>
                          <td className="cnt-spec__best">
                            {it.verdict === 'ok'
                              ? it.search.results
                                  .filter((r) => r.verdict === 'ok')
                                  .slice(0, 3)
                                  .map((r) => r.product.name)
                                  .join(' · ')
                              : it.verdict === 'dev'
                                ? it.search.notInLineup.length > 0
                                  ? `${it.search.notInLineup.map((k) => k.label).join(', ')} — 자사 라인업에 없음`
                                  : best
                                  ? `가장 가까운: ${best.product.name}`
                                  : '자사 보유 제품 없음'
                                : best?.product.name ?? '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <h3 className="cnt-spec__detailh">선택한 항목: {cur?.line}</h3>
            </>
          )}
          {analysis.mode === 'document' && analysis.trace && <TraceBlock trace={analysis.trace} lineCount={analysis.lineCount} file={file} />}
          {cur && <SpecDetail s={cur.search} verdict={cur.verdict} own={analysis.mode === 'document' ? analysis.own : undefined} />}
        </div>
      )}
    </section>
  );
}

/** 문서 분석 과정 — 무엇을 읽고 어떻게 판단했는지 (2026-12-02 사용자: 상세 분석 없이 바로 판단하는 것 같음) */
function TraceBlock({ trace, lineCount, file }: { trace: DocTrace; lineCount: number; file: { pages?: number; readPages?: number; chars?: number } | null }) {
  const top = trace.candidates[0];
  const no = (n: number) => ['①', '②', '③', '④', '⑤'][n];
  const hasModels = trace.models.length > 0;
  return (
    <details className="cnt-spec__trace" open data-testid="spec-trace">
      <summary>분석 과정 — 무엇을 읽고 어떻게 판단했는지</summary>
      <ol className="cnt-spec__steps">
        <li>
          <b>① 읽은 범위</b>
          <span>
            {file?.pages ? `${file.pages}쪽 중 앞 ${file.readPages}쪽 · ` : ''}
            {lineCount.toLocaleString()}줄{file?.chars ? ` · ${file.chars.toLocaleString()}자` : ''}. 제품 종류와 사양 숫자가 함께 있는 줄이 적어 견적 목록이 아니라 사양서·카탈로그 한 부로 봤습니다.
          </span>
        </li>
        <li>
          <b>② 제품 종류 후보</b>
          {trace.candidates.length === 0 ? (
            <span>찾은 제품 종류가 없습니다.</span>
          ) : (
            <div className="cnt-spec__twrap">
              <table className="cnt-spec__ttable" data-testid="spec-trace-cands">
                <thead>
                  <tr>
                    <th scope="col">후보</th>
                    <th scope="col">점수</th>
                    <th scope="col">근거</th>
                    <th scope="col">찾은 말</th>
                  </tr>
                </thead>
                <tbody>
                  {trace.candidates.map((c, i) => (
                    <tr key={c.eq.id} className={i === 0 ? 'is-top' : undefined}>
                      <td>
                        {i === 0 ? '▶ ' : ''}
                        {eqLabel(c.eq)} <CoverageBadge coverage={c.eq.coverage} variant="icon" />
                      </td>
                      <td>{c.score.toLocaleString()}</td>
                      <td>
                        {c.via.join(' · ')}
                        {c.lines ? ` (${c.lines}줄)` : ''}
                      </td>
                      <td>{c.terms.map((t) => `'${t}'`).join(', ') || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <span className="cnt-muted">
            점수: 파일명의 자사 제품명 300 · 표지의 자사 제품명 100 · 파일명의 제품 종류 30 · 표지(앞 10줄) 한 줄 3 · 본문 한 줄 1.
            {top ? ` 가장 높은 ${top.eq.name}을(를) 주 제품으로 골랐습니다.` : ''}
          </span>
        </li>
        {hasModels && (
          <li>
            <b>③ 문서에서 찾은 자사 제품명</b>
            <span data-testid="spec-trace-models">{trace.models.map((m) => `${m.name} (${m.where})`).join(' · ')}</span>
          </li>
        )}
        <li>
          <b>{no(hasModels ? 3 : 2)} 읽은 사양</b>
          {trace.specs.length === 0 ? (
            <span>비교할 사양 숫자를 찾지 못했습니다.</span>
          ) : (
            <ul className="cnt-spec__tspecs" data-testid="spec-trace-specs">
              {trace.specs.map((sp) => (
                <li key={sp.field}>
                  <b>
                    {FIELD_LABEL[sp.field]} {sp.text}
                  </b>{' '}
                  <span className="cnt-muted">
                    ({sp.rated ? '정격 표기 줄의 최대값' : '문서 최대값'} · 문서에서 읽은 값 {sp.count}개, {sp.min}~{sp.text})
                  </span>
                  {sp.line && <q className="cnt-spec__tline">{sp.line.length > 120 ? `${sp.line.slice(0, 120)}…` : sp.line}</q>}
                </li>
              ))}
            </ul>
          )}
          {trace.skipped > 0 && <span className="cnt-muted">시험·절연·주파수·온도처럼 정격이 아닌 숫자가 있는 {trace.skipped}줄은 뺐습니다.</span>}
        </li>
        <li>
          <b>{no(hasModels ? 4 : 3)} 자사 자료 여부</b>
          <span>
            {trace.ownSignals.length
              ? `${trace.ownSignals.join(' · ')} — 자사 카탈로그·매뉴얼 판단 근거`
              : '자사 제품명·회사명을 찾지 못해 경쟁사·고객 사양으로 보고 자사 제품 사양과 비교했습니다.'}
          </span>
        </li>
      </ol>
    </details>
  );
}

/** 자사 카탈로그·매뉴얼 — 그 자사 제품이 곧 대응 제품 */
function OwnCatalogBlock({ own, note }: { own: OwnCatalog; note: string }) {
  return (
    <div className="cnt-spec__verdict cnt-spec__verdict--ok" role="status" data-testid="spec-own">
      <b>
        자사 제품 자료로 판단 — 자사 대응 제품 {own.products.length}개 ({eqLabel(own.eq)})
      </b>
      <span>{note}</span>
      <ul className="cnt-products" aria-label="자사 대응 제품">
        {own.products.slice(0, 12).map((p) => (
          <li key={p.id}>
            <Link to={`/product/${encodeURIComponent(p.id)}`} className="cnt-product" data-testid="spec-own-product">
              {p.name}
            </Link>
          </li>
        ))}
        {own.products.length > 12 && <li className="cnt-muted">외 {own.products.length - 12}개</li>}
      </ul>
    </div>
  );
}

function SpecDetail({ s, verdict, own }: { s: SpecSearch; verdict: ItemVerdict; own?: OwnCatalog }) {
  const data = useData();
  if (s.notInLineup.length > 0) return <NotInLineupDetail s={s} />;
  const ok = s.results.filter((r) => r.verdict === 'ok');
  const unknown = s.results.filter((r) => r.verdict === 'unknown');
  const fail = s.results.filter((r) => r.verdict === 'fail');
  const notOwned = s.equipment.filter((e) => e.coverage !== 'owned' && e.coverage !== 'partial');
  if (s.equipment.length === 0) return <p className="cnt-spec__msg">제품 종류를 찾지 못했습니다. MCCB·ACB·VCB·인버터·ELCB처럼 제품 종류를 함께 넣어 주세요.</p>;
  if (s.requests.length === 0)
    return (
      <p className="cnt-spec__msg">
        {s.equipment.map((e) => eqLabel(e)).join(', ')} — 사양 숫자를 함께 넣어 주세요 (예: 250A, 50kA, 24kV, 3P, 37kW).
      </p>
    );
  return (
    <div className="cnt-spec__detail" data-testid="spec-detail">
      <dl className="cnt-spec__read" data-testid="spec-read">
        <dt>읽은 제품 종류</dt>
        <dd>
          {s.equipment.map((e) => (
            <span key={e.id}>
              <b>{eqLabel(e)}</b>
              {s.found[e.id]?.length ? <span className="cnt-muted"> (찾은 말: {s.found[e.id].slice(0, 3).map((t) => `'${t}'`).join(', ')})</span> : null}{' '}
            </span>
          ))}
        </dd>
        <dt>읽은 사양</dt>
        <dd>{s.requests.map((r) => `${FIELD_LABEL[r.field]} ${r.text}`).join(' · ')}</dd>
      </dl>
      {own ? (
        <OwnCatalogBlock
          own={own}
          note={`${own.by === 'brand' ? `문서 앞쪽에 자사 회사명(${own.key})이 있고 주 제품이 자사 보유 제품군(${own.eq.name})이라` : `파일명·표지에 자사 제품명(${own.key.toUpperCase()})이 있어`} 자사 카탈로그·매뉴얼로 봤습니다.${own.named ? '' : ` 문서에 나온 개별 모델명을 찾지 못해 ${own.eq.name}의 자사 제품 전체를 보여 줍니다.`} 아래 사양 비교는 문서에 나온 최대 정격을 등록된 개별 모델과 맞춰 본 참고입니다.`}
        />
      ) : verdict === 'dev' ? (
        <div className="cnt-spec__verdict cnt-spec__verdict--dev" role="status" data-testid="spec-dev-needed">
          <b>현재 자사 라인업으로는 이 사양에 대응할 수 없습니다 — 개발이 필요합니다.</b>
          <span>
            {notOwned.length > 0 && `${notOwned.map((e) => e.name).join(', ')}은(는) 자사 보유 제품이 없습니다. `}
            {fail.length > 0 &&
              `가장 가까운 제품: ${fail[0].product.name}${fail[0].options[0]?.variantLabel ? ` (${fail[0].options[0].variantLabel})` : ''} — ${fail[0].options[0].checks
                .filter((c) => c.verdict === 'fail')
                .map((c) => `${FIELD_LABEL[c.field]} ${c.have}`)
                .join(', ')}.`}
          </span>
        </div>
      ) : verdict === 'ok' ? (
        <div className="cnt-spec__verdict cnt-spec__verdict--ok" role="status" data-testid="spec-ok">
          <b>자사 대응 가능 제품 {ok.length}개</b>
          <span>카탈로그 대표 정격 기준입니다. 세부 사양(인증·외형·부속)은 사업부 확인이 필요합니다.</span>
        </div>
      ) : (
        <div className="cnt-spec__verdict cnt-spec__verdict--unknown" role="status" data-testid="spec-unknown">
          <b>
            {fail.length > 0 && unknown.length === 0
              ? '등록된 자사 제품 사양으로는 이 범위를 다 충족하지 못합니다 — 사업부 확인이 필요합니다.'
              : '카탈로그 정격표로는 충족 여부를 확인할 수 없습니다 — 사업부 확인이 필요합니다.'}
          </b>
          <span>
            {fail.length > 0 && unknown.length === 0 && `가장 가까운 제품: ${fail[0].product.name}${fail[0].options[0]?.variantLabel ? ` (${fail[0].options[0].variantLabel})` : ''} — ${fail[0].options[0].checks.filter((c) => c.verdict === 'fail').map((c) => `${FIELD_LABEL[c.field]} ${c.have}`).join(', ')}. `}
            {s.unspecified.length > 0
              ? `사양 데이터가 없는 자사 제품: ${s.unspecified.slice(0, 5).map((p) => p.name).join(', ')}${s.unspecified.length > 5 ? ` 외 ${s.unspecified.length - 5}개` : ''} — 이 제품들의 정격을 확인해 보세요.`
              : s.noSpecData.length > 0
                ? `${s.noSpecData.map((e) => e.name).join(', ')}은(는) 사양 데이터가 아직 없습니다.`
                : '요청한 사양 항목이 정격표에 없습니다.'}
          </span>
        </div>
      )}
      {!own && s.results.length === 0 && verdict !== 'dev' && s.equipment.some((e) => e.coverage === 'owned' || e.coverage === 'partial') && (
        <div className="cnt-spec__group" data-testid="spec-family">
          <h3>이 제품군의 자사 제품 — 정격을 직접 확인해 보세요</h3>
          <ul className="cnt-products">
            {s.equipment
              .flatMap((e) => resolveProducts(e, data))
              .slice(0, 12)
              .map((p) => (
                <li key={p.id}>
                  <Link to={`/product/${encodeURIComponent(p.id)}`} className="cnt-product">
                    {p.name}
                  </Link>
                </li>
              ))}
          </ul>
        </div>
      )}
      {[
        { id: 'ok', title: '대응 가능', items: ok },
        { id: 'unknown', title: '확인 필요 (정격표에 해당 항목 없음)', items: unknown },
        { id: 'fail', title: own ? '등록 모델과 문서 최대 정격 비교 (참고)' : '사양 미충족', items: fail },
      ]
        .filter((g) => g.items.length > 0)
        .map((g) => (
          <div key={g.id} className={`cnt-spec__group cnt-spec__group--${g.id}`} data-testid={`spec-group-${g.id}`}>
            <h3>
              {g.title} <small>{g.items.length}</small>
            </h3>
            <ul>
              {g.items.slice(0, 8).map((r) => (
                <SpecRow key={r.product.id} r={r} requests={s.requests} />
              ))}
            </ul>
          </div>
        ))}
      {s.noSpecData.length > 0 && verdict !== 'dev' && (
        <p className="cnt-muted">
          사양 데이터가 없는 기기:{' '}
          {s.noSpecData.map((e) => (
            <span key={e.id} className="cnt-spec__nodata">
              <Link to={`/equipment/${e.id}`}>{e.name}</Link> <CoverageBadge coverage={e.coverage} />
            </span>
          ))}
        </p>
      )}
    </div>
  );
}

/** 입력 제품이 자사 라인업에 없는 종류 (정류기 등) */
function NotInLineupDetail({ s }: { s: SpecSearch }) {
  const names = s.notInLineup.map((k) => k.label).join(', ');
  return (
    <div className="cnt-spec__detail" data-testid="spec-detail">
      <p className="cnt-spec__asked">
        <b>{names}</b>
        {s.requests.length > 0 && <> · {s.requests.map((r) => `${FIELD_LABEL[r.field]} ${r.text}`).join(' · ')}</>}
      </p>
      <div className="cnt-spec__verdict cnt-spec__verdict--dev" role="status" data-testid="spec-dev-needed">
        <b>{names}은(는) 자사 라인업에 없는 제품입니다 — 개발이 필요합니다.</b>
        <span>같은 사양 숫자를 가진 다른 자사 제품이 있어도 기능이 다른 제품이라 대체할 수 없습니다.</span>
      </div>
      {s.equipment.length > 0 && (
        <p className="cnt-muted" data-testid="spec-incidental">
          참고 — 문서에 함께 나온 자사 제품군(대응 제품 아님): {s.equipment.map((e) => (
            <span key={e.id} className="cnt-spec__nodata">
              <Link to={`/equipment/${e.id}`}>{e.name}</Link> <CoverageBadge coverage={e.coverage} />
            </span>
          ))}
        </p>
      )}
    </div>
  );
}

function SpecRow({ r, requests }: { r: ProductResult; requests: SpecRequest[] }) {
  const best = r.options[0];
  const okOpts = r.options.filter((o) => o.verdict === 'ok');
  const to = `/product/${r.product.id}${(okOpts[0] ?? best).variantId ? `?opt=${(okOpts[0] ?? best).variantId}` : ''}`;
  return (
    <li className="cnt-spec__row" data-testid={`spec-row-${r.product.id}`}>
      <Link to={to} className="cnt-spec__name">
        {r.product.name}
      </Link>
      {okOpts.length > 0 && okOpts[0].variantLabel && (
        <span className="cnt-spec__opts">
          충족 옵션: {okOpts.slice(0, 4).map((o) => o.variantLabel).join(' · ')}
          {okOpts.length > 4 ? ` 외 ${okOpts.length - 4}` : ''}
        </span>
      )}
      {!okOpts.length && best.variantLabel && <span className="cnt-spec__opts">가장 가까운 옵션: {best.variantLabel}</span>}
      <span className="cnt-spec__checks">{best.checks.map((c, i) => checkText(c, requests[i])).join(' · ')}</span>
    </li>
  );
}
