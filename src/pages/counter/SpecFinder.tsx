/**
 * 경쟁 대응 — 사양·파일로 자사 대응 제품 찾기 (2026-12-01)
 * 경쟁사 제품 사양(종류 + 숫자)을 쓰거나 붙여 넣거나, 사양서·견적 파일(PDF·Excel·Word·CSV·TXT)을 넣으면
 * 줄(항목)마다 자사 제품·옵션 중 카탈로그 정격으로 충족하는 것을 찾고, 충족하는 제품이 없으면 '개발 필요'를 알린다.
 * 파일은 브라우저 안에서만 읽는다.
 */
import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import CoverageBadge from '../../components/common/CoverageBadge';
import { useSpecs, SPECS_ERROR_TEXT } from '../../components/compare/useSpecs';
import { useData } from '../../data/load';
import { readSpecFile, SPEC_FILE_ACCEPT } from '../../lib/counter/fileText';
import { FIELD_LABEL, analyzeSpecText, type FieldCheck, type ItemVerdict, type ProductResult, type SpecRequest, type SpecSearch } from '../../lib/counter/spec';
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
  const [query, setQuery] = useState('');
  const [file, setFile] = useState<{ name: string; status: 'reading' | 'done' | 'error'; error?: string } | null>(null);
  const [pick, setPick] = useState(0);
  const [drag, setDrag] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const items = useMemo(() => (specs.status === 'ready' && query.trim() ? analyzeSpecText(query, specs.map, data) : undefined), [specs, query, data]);
  const run = (v: string) => {
    setQ(v);
    setQuery(v);
    setPick(0);
  };
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setFile({ name: f.name, status: 'reading' });
    try {
      const text = await readSpecFile(f);
      if (!text.trim()) throw new Error('파일에서 글자를 찾지 못했습니다 (스캔 이미지 PDF는 읽을 수 없음)');
      setFile({ name: f.name, status: 'done' });
      run(text);
    } catch (e) {
      setFile({ name: f.name, status: 'error', error: e instanceof Error ? e.message : String(e) });
    }
  };

  const counts = items ? (['ok', 'unknown', 'dev', 'incomplete'] as ItemVerdict[]).map((v) => [v, items.filter((i) => i.verdict === v).length] as const) : [];
  const cur = items?.[Math.min(pick, items.length - 1)];

  return (
    <section
      className={`pg-card cnt-spec${drag ? ' is-drag' : ''}`}
      aria-labelledby="cnt-spec-h"
      data-testid="spec-finder"
      onDragOver={(e) => {
        e.preventDefault();
        setDrag(true);
      }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDrag(false);
        void onFile(e.dataTransfer.files[0]);
      }}
    >
      <h2 id="cnt-spec-h" className="cnt-spec__h">사양·파일로 자사 대응 제품 찾기</h2>
      <p className="cnt-spec__lead">
        경쟁사 제품의 종류와 사양을 쓰거나, 사양서·견적 파일을 넣으면 항목마다 카탈로그 정격으로 충족하는 자사 제품·옵션을 찾습니다. 충족하는 제품이 없으면 개발이 필요하다고 알려 드립니다. 파일은 이 브라우저 안에서만 읽습니다.
      </p>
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
          {file.status === 'reading' ? `${file.name} 읽는 중…` : file.status === 'done' ? `${file.name} 을(를) 읽어 분석했습니다.` : `${file.name}: ${file.error}`}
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

      {query.trim() && specs.status === 'loading' && <p className="cnt-muted">사양 데이터를 불러오는 중…</p>}
      {query.trim() && specs.status === 'error' && <p className="cnt-muted">{SPECS_ERROR_TEXT}</p>}

      {items && (
        <div className="cnt-spec__result" aria-live="polite" data-testid="spec-result">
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
                                ? best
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
          {cur && <SpecDetail s={cur.search} verdict={cur.verdict} />}
        </div>
      )}
    </section>
  );
}

function SpecDetail({ s, verdict }: { s: SpecSearch; verdict: ItemVerdict }) {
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
      <p className="cnt-spec__asked">
        <b>{s.equipment.map((e) => eqLabel(e)).join(', ')}</b> · {s.requests.map((r) => `${FIELD_LABEL[r.field]} ${r.text}`).join(' · ')}
      </p>
      {verdict === 'dev' ? (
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
          <b>카탈로그 정격표로는 충족 여부를 확인할 수 없습니다 — 사업부 확인이 필요합니다.</b>
          <span>{s.noSpecData.length > 0 ? `${s.noSpecData.map((e) => e.name).join(', ')}은(는) 사양 데이터가 아직 없습니다.` : '요청한 사양 항목이 정격표에 없습니다.'}</span>
        </div>
      )}
      {[
        { id: 'ok', title: '대응 가능', items: ok },
        { id: 'unknown', title: '확인 필요 (정격표에 해당 항목 없음)', items: unknown },
        { id: 'fail', title: '사양 미충족', items: fail },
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
