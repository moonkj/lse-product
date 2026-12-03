/**
 * 반 안 구성 편집기 (분전반·저압 배전반·MCC·특고압 수배전반) — 2026-11-26
 * 위: 반 안 결선도 (주차단기 → 모선 → 분기 회로, 수량만큼 차단기를 하나씩). 아래: 회로표 — 회로명·기기·제품·프레임·정격전류·극수·부하·상·수량.
 * 저압반은 상(R·S·T)별 부하·설비불평형률을 보여 주고 '상 자동 배분'으로 고르게 나눈다.
 * 분기 회로가 주차단기보다 크거나, 고른 정격이 제품·프레임 범위 밖이면 이유와 고치기.
 */
import { useEffect, useRef, useState } from 'react';
import { getData, type SpecsMap } from '../../data/load';
import { announce } from '../../lib/announce';
import { candidateProducts } from '../../lib/builder/validate';
import { eqName, panelTypeById, voltageLabel, type DNode, type Diagram, type PanelItem } from '../../lib/draw/model';
import { addItems, balanceNode, fillProducts, moveItem, removeItem, setItemQty, splitItem, updateItem, updateNode } from '../../lib/draw/ops';
import { NO_LOAD_EQ, PHASES, UNBALANCE_LIMIT, circuitAmps, downstreamKW, isThreePhase, phaseSummary } from '../../lib/draw/load';
import { CABLE_SIZES, cableTableBasis, recommendCable, voltageDrop } from '../../lib/draw/cable';
import { scBasisText } from '../../lib/draw/sc';
import { VDROP_LIMITS, cumulativeFeederDrop, vdLimitFor, vdLimitLabel } from '../../lib/draw/feeder';
import { shortCircuitAt } from '../../lib/draw/sc';
import { printHtml, scheduleCsv, scheduleHtml } from '../../lib/draw/schedule';
import { downloadText } from '../../lib/pages/catalog';
import { todayIso } from '../../lib/labels';
import { itemKA, kaText } from '../../lib/draw/ratings';
import { POLED_EQ, RATED_EQ, ampsOptions, itemSpecText, variantFor, variantOptions } from '../../lib/draw/ratings';
import type { DFix, DIssue } from '../../lib/draw/validate';
import { t } from '../../lib/i18n';

interface Props {
  d: Diagram;
  n: DNode;
  specs?: SpecsMap;
  issues: DIssue[];
  onCommit: (d: Diagram, say?: string) => void;
  onApply: (f: DFix, say?: string) => void;
  onClose: () => void;
}

const abbr = (eq: string) => getData().equipmentTypeById.get(eq)?.abbr ?? eqName(eq);

export default function PanelEditor({ d, n, specs, issues, onCommit, onApply, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const pt = panelTypeById(n.eq)!;
  const items = n.items ?? [];
  const mainIdx = items.findIndex((i) => pt.main.includes(i.eq));
  const branchEqs = pt.accepts.filter((a) => !pt.main.includes(a) || pt.id === 'panelboard' || pt.id === 'mcc');
  const [addEq, setAddEq] = useState(branchEqs.find((e) => RATED_EQ.has(e) && !pt.main.includes(e)) ?? branchEqs[0]);
  const [addCount, setAddCount] = useState(1);
  const list = issues.filter((i) => i.node === n.id && i.severity !== 'info');
  const lowV = n.v === '0.38' || n.v === '0.22';
  const ps = phaseSummary(items, mainIdx >= 0 ? items[mainIdx].id : undefined);
  const maxKW = Math.max(ps.kW.R, ps.kW.S, ps.kW.T, 0.0001);
  const scInfo = lowV ? shortCircuitAt(d, n.id) : undefined;
  const isc = scInfo?.kind === 'ok' ? scInfo.ka : undefined;
  const feederVd = lowV ? cumulativeFeederDrop(d, n.id) : 0;
  // 직접 고른 값이 없으면 KEC 232.3.9 기본(고압 수전 8% · 저압 수전 5%) — 검토 규칙과 같은 기준 (2026-12-03)
  const vdLimit = vdLimitFor(d);
  const sldRef = useRef<HTMLDivElement>(null);
  const fileBase = `${t('회로표')}_${(n.label ?? pt.label).replace(/[\\/:*?"<>|\s]+/g, '_')}_${todayIso()}`;

  useEffect(() => {
    const dlg = ref.current;
    if (dlg && !dlg.open) dlg.showModal?.();
  }, []);

  const set = (it: PanelItem, patch: Partial<PanelItem>) => onCommit(updateItem(d, n.id, it.id, patch));
  const fillThis = () => {
    const filled = fillProducts(d, specs);
    const mine = filled.nodes.find((x) => x.id === n.id);
    if (mine) onCommit(updateNode(d, n.id, { product: mine.product, items: mine.items }), t('이 반의 비어 있는 제품·정격을 채웠습니다'));
  };

  return (
    <dialog ref={ref} className="pnl" aria-labelledby="pnl-title" onClose={onClose} data-testid="panel-editor">
      <div className="pnl__head">
        <div>
          <h2 id="pnl-title" className="pnl__title">
            {n.label ?? pt.label} <small>{t('반 안 구성')}</small>
          </h2>
          <p className="pnl__meta">
            {pt.label} · {voltageLabel(n.v)} · {t('{kinds}종 {count}개', { kinds: items.length, count: items.reduce((s, i) => s + (i.qty ?? 1), 0) })}
            {isc ? (
              <>
                {' '}
                · <span data-testid="panel-isc">{t('예상 단락전류 약 {ka}kA', { ka: isc.toLocaleString('ko-KR', { maximumFractionDigits: 1 }) })}{scInfo?.kind === 'ok' && scInfo.feeders ? ` ${t('(피더 전선 반영)')}` : ''}</span>
              </>
            ) : scInfo?.kind === 'missing' ? (
              <>
                {' '}
                · <span data-testid="panel-isc-missing">{t('단락전류: 이 반으로 오는 선에 피더 전선 굵기·길이를 넣으면 계산합니다')}</span>
              </>
            ) : null}
          </p>
        </div>
        <div className="pnl__head-actions">
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            onClick={() => {
              downloadText(`${fileBase}.csv`, scheduleCsv(d, specs, todayIso(), [n]), 'text/csv;charset=utf-8');
              announce(t('회로표 CSV를 내려받았습니다'));
            }}
            data-testid="panel-csv"
          >
            {t('회로표 CSV')}
          </button>
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            onClick={() => {
              const svg = sldRef.current?.querySelector('svg')?.outerHTML ?? '';
              printHtml(scheduleHtml(d, n, specs, todayIso(), svg), 'panel-print-frame');
              announce(t('회로표 인쇄 창을 열었습니다'));
            }}
            data-testid="panel-print"
          >
            {t('회로표 인쇄')}
          </button>
          <button type="button" className="btn btn--secondary btn--sm" onClick={fillThis} disabled={!specs} data-testid="panel-fill">
            {t('이 반 제품·정격 채우기')}
          </button>
          <button type="button" className="pnl__close" onClick={() => ref.current?.close()} aria-label={t('반 안 구성 닫기')} data-testid="panel-close">
            ×
          </button>
        </div>
      </div>

      <div className="pnl__body">
        <section className="pnl__sld" aria-label={t('반 안 결선도')} ref={sldRef}>
          <InnerDiagram items={items} mainIdx={mainIdx} specs={specs} voltage={voltageLabel(n.v)} issues={issues.filter((i) => i.node === n.id && i.severity !== 'info')} />
        </section>

        {lowV && (
          <section className="pnl__phase" aria-label={t('상별 부하')} data-testid="panel-phase">
            <div className="pnl__phase-bars">
              {PHASES.map((ph) => (
                <div key={ph} className="pnl__phase-row">
                  <b>{t('{ph}상', { ph })}</b>
                  <span className="pnl__phase-bar">
                    <span style={{ width: `${(ps.kW[ph] / maxKW) * 100}%` }} className={`pnl__phase-fill pnl__phase-fill--${ph}`} />
                  </span>
                  <span className="pnl__phase-val">{ps.kW[ph].toLocaleString('ko-KR', { maximumFractionDigits: 1 })}kW</span>
                </div>
              ))}
            </div>
            <dl className="pnl__phase-sum">
              <div>
                <dt>{t('총 부하')}</dt>
                <dd>{ps.totalKW.toLocaleString('ko-KR', { maximumFractionDigits: 1 })}kW</dd>
              </div>
              <div>
                <dt>{t('최대 상 전류')}</dt>
                <dd>{ps.maxPhaseA ? `${Math.round(ps.maxPhaseA)}A` : '—'}</dd>
              </div>
              {(() => {
                const all = downstreamKW(d, n.id);
                return all > ps.totalKW * (n.demand ?? 1) + 1e-9 ? (
                  <div>
                    <dt>{t('아래쪽 포함')}</dt>
                    <dd data-testid="panel-downstream">{all.toLocaleString('ko-KR', { maximumFractionDigits: 1 })}kW</dd>
                  </div>
                ) : null;
              })()}
              <div>
                <dt>
                  <label htmlFor={`pnl-demand-${n.id}`}>{t('수용률')}</label>
                </dt>
                <dd>
                  <input
                    id={`pnl-demand-${n.id}`}
                    type="number"
                    className="pnl__demand"
                    min={0.1}
                    max={1}
                    step={0.05}
                    value={n.demand ?? 1}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      onCommit(updateNode(d, n.id, { demand: v > 0 && v < 1 ? Math.max(0.1, v) : undefined }));
                    }}
                    data-testid="panel-demand"
                  />
                </dd>
              </div>
              <div className={ps.unbalance > UNBALANCE_LIMIT ? 'is-warn' : undefined}>
                <dt>{t('설비불평형률')}</dt>
                <dd data-testid="panel-unbalance">{ps.counted ? `${Math.round(ps.unbalance)}%` : '—'}</dd>
              </div>
            </dl>
            <button type="button" className="btn btn--secondary btn--sm" onClick={() => onCommit(balanceNode(d, n.id), t('단상 회로를 상에 고르게 나눴습니다'))} disabled={!ps.counted} data-testid="panel-balance">
              {t('상 자동 배분')}
            </button>
            {!ps.counted && <p className="pnl__hint">{t('회로마다 부하(kW)를 적으면 상별 부하와 불평형률을 계산합니다 (역률 0.9 가정). 전동기 회로는 보호 차단기(MMS·MCCB)에만 적습니다.')}</p>}
            <div className="pnl__vd">
              <label>
                {t('전압강하 기준 (단선도 전체)')}
                <select value={d.vdLimit ?? 0} onChange={(e) => onCommit({ ...d, vdLimit: Number(e.target.value) || undefined, updatedAt: new Date().toISOString() })} data-testid="panel-vdlimit">
                  <option value={0}>{t('자동 (KEC 기본 {p}%)', { p: vdLimitFor({ ...d, vdLimit: undefined }) })}</option>
                  {VDROP_LIMITS.map((x) => (
                    <option key={x.pct} value={x.pct}>
                      {x.label}
                    </option>
                  ))}
                </select>
              </label>
              <span className="pnl__hint" data-testid="panel-calc-basis">{vdLimitLabel(d)} · {scBasisText()} · {cableTableBasis()}</span>
              <span data-testid="panel-feeder-vd">{feederVd ? t('이 반까지 간선 전압강하 약 {pct}% (회로표의 강하는 간선 포함)', { pct: feederVd.toFixed(1) }) : t('선(피더)에 전선 굵기·길이를 넣으면 간선 전압강하도 더해 계산합니다')}</span>
              <span className="pnl__hint">{t('* 표시는 부하를 적지 않아 차단기 정격 전류로 계산한 값입니다.')}</span>
            </div>
          </section>
        )}

        {list.length > 0 && (
          <ul className="bld-issues pnl__issues" data-testid="panel-issues">
            {list.map((i) => (
              <li key={i.key} className={`bld-issue bld-issue--${i.severity}`} data-rule={i.rule}>
                <span className="bld-issue__icon" aria-hidden="true">
                  {i.severity === 'error' ? '⛔' : '⚠'}
                </span>
                <span className="visually-hidden">{i.severity === 'error' ? t('규칙에 맞지 않음: ') : t('확인 필요: ')}</span>
                <span className="bld-issue__msg">{i.message}</span>
                {i.fix && (
                  <span className="bld-issue__actions">
                    <button type="button" className="bld-fix" onClick={() => onApply(i.fix!.fix, t('제안대로 고쳤습니다: {label}', { label: i.fix!.label }))} data-testid="panel-fix">
                      {i.fix.label}
                    </button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}

        <div className="pnl__tablewrap">
          <table className="pnl__table" data-testid="panel-table">
            <caption className="visually-hidden">{t('회로표')}</caption>
            <thead>
              <tr>
                <th scope="col">No</th>
                <th scope="col">{t('회로명')}</th>
                <th scope="col">{t('기기')}</th>
                <th scope="col">{t('제품')}</th>
                <th scope="col">{t('프레임·형식')}</th>
                <th scope="col">{t('정격전류')}</th>
                <th scope="col">{t('극수@@column')}</th>
                {lowV && <th scope="col">{t('부하(kW)')}</th>}
                {lowV && <th scope="col">{t('상')}</th>}
                {lowV && <th scope="col">{t('차단용량')}</th>}
                {lowV && <th scope="col">{t('전선(SQ)')}</th>}
                {lowV && <th scope="col">{t('길이(m)')}</th>}
                {lowV && <th scope="col">{t('전압강하')}</th>}
                <th scope="col">{t('수량')}</th>
                <th scope="col">
                  <span className="visually-hidden">{t('순서·빼기')}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((it, idx) => {
                const isMain = idx === mainIdx;
                const products = candidateProducts(it.eq);
                const variants = variantOptions(it.product, specs);
                const rated = RATED_EQ.has(it.eq);
                // 정격은 제품 전체 범위에서 고르고, 고른 정격을 못 내는 프레임이면 맞는 프레임으로 바뀐다
                const amps = rated ? ampsOptions(it.product, undefined, specs) : [];
                const own = issues.filter((i) => i.node === n.id && i.item === it.id && i.severity !== 'info');
                const bad = own.some((i) => i.severity === 'error') ? 'error' : own.length ? 'warn' : undefined;
                const branchNo = items.slice(0, idx + 1).filter((_x, k) => k !== mainIdx).length;
                return (
                  <tr key={it.id} className={`${isMain ? 'is-main' : ''}${bad ? ` is-${bad}` : ''}`} data-testid={`panel-row-${idx}`}>
                    <td className="pnl__no">{isMain ? <span className="drw-item__tag">{t('주')}</span> : branchNo}</td>
                    <td>
                      <input
                        aria-label={t('{n}행 회로명', { n: idx + 1 })}
                        value={it.name ?? ''}
                        placeholder={isMain ? t('주차단기') : t('회로명')}
                        maxLength={30}
                        onChange={(e) => set(it, { name: e.target.value || undefined })}
                        data-testid="panel-name"
                      />
                    </td>
                    <td>
                      <select aria-label={t('{n}행 기기', { n: idx + 1 })} value={it.eq} onChange={(e) => set(it, { eq: e.target.value, product: undefined, variant: undefined })} data-testid="panel-eq">
                        {[...new Set([it.eq, ...pt.accepts])].map((id) => (
                          <option key={id} value={id}>
                            {eqName(id)}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      {products.length ? (
                        <select
                          aria-label={t('{n}행 제품', { n: idx + 1 })}
                          value={it.product ?? ''}
                          onChange={(e) => {
                            const product = e.target.value || undefined;
                            set(it, { product, variant: product ? variantFor(product, it.amps, specs)?.id : undefined });
                          }}
                          data-testid="panel-product"
                        >
                          <option value="">{t('(제품 고르기)')}</option>
                          {products.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="pnl__none">{t('자사 제품 없음')}</span>
                      )}
                    </td>
                    <td>
                      {variants.length ? (
                        <select aria-label={t('{n}행 프레임', { n: idx + 1 })} value={it.variant ?? ''} onChange={(e) => set(it, { variant: e.target.value || undefined })} data-testid="panel-variant">
                          <option value="">{t('(프레임 고르기)')}</option>
                          {variants.map((v) => (
                            <option key={v.id} value={v.id}>
                              {v.label}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="pnl__none">{it.product ? t('정보 없음') : '—'}</span>
                      )}
                    </td>
                    <td>
                      {rated ? (
                        <select
                          aria-label={t('{n}행 정격전류', { n: idx + 1 })}
                          value={it.amps ?? ''}
                          onChange={(e) => {
                            const a = Number(e.target.value) || undefined;
                            // 프레임이 그 정격을 못 내면 맞는 프레임으로 같이 바꾼다
                            const v = a && it.product && it.variant && !ampsOptions(it.product, it.variant, specs).includes(a) ? variantFor(it.product, a, specs)?.id : it.variant;
                            set(it, { amps: a, variant: v ?? it.variant });
                          }}
                          data-testid="panel-amps"
                        >
                          <option value="">(A)</option>
                          {[...new Set([...(it.amps && !amps.includes(it.amps) ? [it.amps] : []), ...amps])].sort((a, b) => a - b).map((a) => (
                            <option key={a} value={a}>
                              {a}A
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="pnl__none">—</span>
                      )}
                    </td>
                    <td>
                      {POLED_EQ.has(it.eq) ? (
                        <select aria-label={t('{n}행 극수', { n: idx + 1 })} value={it.poles ?? ''} onChange={(e) => set(it, { poles: (Number(e.target.value) || undefined) as PanelItem['poles'] })} data-testid="panel-poles">
                          <option value="">-</option>
                          {[1, 2, 3, 4].map((p) => (
                            <option key={p} value={p}>
                              {p}P
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="pnl__none">—</span>
                      )}
                    </td>
                    {lowV && (
                      <td>
                        {isMain || NO_LOAD_EQ.has(it.eq) ? (
                          <span className="pnl__none" title={NO_LOAD_EQ.has(it.eq) ? t('부하는 이 회로의 보호 차단기(MMS·MCCB 등)에 적습니다') : undefined}>
                            —
                          </span>
                        ) : (
                          <input
                            type="number"
                            className="pnl__kw"
                            min={0}
                            step={0.1}
                            aria-label={t('{n}행 부하 kW', { n: idx + 1 })}
                            value={it.loadKW ?? ''}
                            placeholder="kW"
                            title={it.loadKW ? t('약 {a}A', { a: circuitAmps(it).toFixed(1) }) : undefined}
                            onChange={(e) => {
                              const kw = Number(e.target.value) > 0 ? Math.min(100000, Number(e.target.value)) : undefined;
                              // 단상 회로에 처음 부하를 적으면 지금 가장 가벼운 상에 붙인다
                              const phase = kw && !it.phase && !isThreePhase(it) && n.v !== '0.22' ? PHASES.reduce((m, x) => (ps.kW[x] < ps.kW[m] ? x : m), 'R' as PanelItem['phase'] & string) : it.phase;
                              set(it, { loadKW: kw, phase });
                            }}
                            data-testid="panel-kw"
                          />
                        )}
                      </td>
                    )}
                    {lowV && (
                      <td>
                        {isMain ? (
                          <span className="pnl__none">—</span>
                        ) : isThreePhase(it) ? (
                          <span className="pnl__none">RST</span>
                        ) : (
                          <select aria-label={t('{n}행 상', { n: idx + 1 })} value={it.phase ?? ''} onChange={(e) => set(it, { phase: (e.target.value || undefined) as PanelItem['phase'] })} data-testid="panel-phase-sel">
                            <option value="">{t('자동')}</option>
                            {PHASES.map((ph) => (
                              <option key={ph} value={ph}>
                                {ph}
                              </option>
                            ))}
                          </select>
                        )}
                      </td>
                    )}
                    {lowV && (
                      <td className="pnl__num">
                        {(() => {
                          const ka = RATED_EQ.has(it.eq) ? itemKA(it, specs) : undefined;
                          return ka === undefined ? <span className="pnl__none">—</span> : <span className={isc && ka < isc ? 'pnl__bad' : undefined}>{kaText(it, specs)}</span>;
                        })()}
                      </td>
                    )}
                    {lowV && (
                      <td>
                        {isMain || !RATED_EQ.has(it.eq) ? (
                          <span className="pnl__none">—</span>
                        ) : (
                          <select
                            aria-label={t('{n}행 전선 굵기', { n: idx + 1 })}
                            value={it.cable ?? ''}
                            onChange={(e) => set(it, { cable: Number(e.target.value) || undefined })}
                            data-testid="panel-cable"
                          >
                            <option value="">{recommendCable(it.amps) ? t('권장 {sq}SQ', { sq: recommendCable(it.amps)! }) : '-'}</option>
                            {CABLE_SIZES.map((c) => (
                              <option key={c.mm2} value={c.mm2}>
                                {c.mm2}SQ
                              </option>
                            ))}
                          </select>
                        )}
                      </td>
                    )}
                    {lowV && (
                      <td>
                        {isMain || !RATED_EQ.has(it.eq) ? (
                          <span className="pnl__none">—</span>
                        ) : (
                          <input
                            type="number"
                            className="pnl__len"
                            min={0}
                            step={1}
                            aria-label={t('{n}행 전선 길이 m', { n: idx + 1 })}
                            value={it.lengthM ?? ''}
                            placeholder="m"
                            onChange={(e) => set(it, { lengthM: Number(e.target.value) > 0 ? Math.min(5000, Number(e.target.value)) : undefined })}
                            data-testid="panel-length"
                          />
                        )}
                      </td>
                    )}
                    {lowV && (
                      <td className="pnl__num" data-testid="panel-vdrop">
                        {(() => {
                          const vd = isMain ? undefined : voltageDrop(it);
                          if (vd === undefined) return <span className="pnl__none">—</span>;
                          const total = vd + feederVd;
                          return (
                            <span className={total > vdLimit ? 'pnl__bad' : total > vdLimit * 0.6 ? 'pnl__warn' : undefined} title={feederVd ? t('간선 {f}% + 분기 {b}%', { f: feederVd.toFixed(1), b: vd.toFixed(1) }) : undefined}>
                              {total.toFixed(1)}%{!it.loadKW ? '*' : ''}
                            </span>
                          );
                        })()}
                      </td>
                    )}
                    <td>
                      <input
                        type="number"
                        className="pnl__qty"
                        min={1}
                        max={99}
                        aria-label={t('{n}행 수량', { n: idx + 1 })}
                        value={it.qty ?? 1}
                        onChange={(e) => onCommit(setItemQty(d, n.id, it.id, Number(e.target.value) || 1))}
                        data-testid="panel-qty"
                      />
                    </td>
                    <td className="pnl__tools">
                      {(it.qty ?? 1) > 1 && (
                        <button type="button" className="pnl__split" onClick={() => onCommit(splitItem(d, n.id, it.id), t('{n}개 회로로 나눴습니다', { n: it.qty ?? 1 }))} title={t('수량만큼 회로를 하나씩 나눠 이름·부하를 따로 줍니다')} data-testid="panel-split">
                          {t('나누기')}
                        </button>
                      )}
                      <button type="button" aria-label={t('{n}행 위로', { n: idx + 1 })} disabled={idx === 0} onClick={() => onCommit(moveItem(d, n.id, it.id, -1))}>
                        ↑
                      </button>
                      <button type="button" aria-label={t('{n}행 아래로', { n: idx + 1 })} disabled={idx === items.length - 1} onClick={() => onCommit(moveItem(d, n.id, it.id, 1))}>
                        ↓
                      </button>
                      <button type="button" aria-label={t('{n}행 빼기', { n: idx + 1 })} onClick={() => onCommit(removeItem(d, n.id, it.id), t('{name}을(를) 뺐습니다', { name: it.name || eqName(it.eq) }))} data-testid="panel-remove">
                        ✕
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="pnl__add">
          <label>
            {t('넣을 기기')}
            <select value={addEq} onChange={(e) => setAddEq(e.target.value)} data-testid="panel-add-eq">
              {pt.accepts.map((id) => (
                <option key={id} value={id}>
                  {eqName(id)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t('회로 수')}
            <input type="number" min={1} max={48} value={addCount} onChange={(e) => setAddCount(Math.max(1, Math.min(48, Number(e.target.value) || 1)))} data-testid="panel-add-count" />
          </label>
          <button
            type="button"
            className="btn btn--primary btn--sm"
            onClick={() => {
              // 같은 기기를 이미 넣었으면 그 제품·프레임을 이어 쓴다
              const prev = [...items].reverse().find((i) => i.eq === addEq && i.product);
              const base = prev ? { product: prev.product, variant: prev.variant } : undefined;
              onCommit(addItems(d, n.id, addEq, addCount, base), t('{eq} {n}회로를 넣었습니다', { eq: eqName(addEq), n: addCount }));
              announce(t('{n}회로 추가', { n: addCount }));
            }}
            data-testid="panel-add"
          >
            ＋ {t('회로 넣기')}
          </button>
          <span className="pnl__hint">{t('회로마다 회로명·제품·프레임·정격·극수를 고르세요. 정격을 고르면 그 정격을 내는 프레임으로 맞춰집니다.')}</span>
        </div>
      </div>
    </dialog>
  );
}

/** 반 안 결선도 — 주차단기 → 모선 → 분기 회로 (회로마다 기기·정격·회로명) */
function InnerDiagram({ items, mainIdx, specs, voltage, issues }: { items: PanelItem[]; mainIdx: number; specs?: SpecsMap; voltage: string; issues: DIssue[] }) {
  const main = mainIdx >= 0 ? items[mainIdx] : undefined;
  // 수량 n 인 회로는 차단기 n 개로 펼쳐 그린다
  const branches = items
    .filter((_, k) => k !== mainIdx)
    .flatMap((it) => Array.from({ length: it.qty ?? 1 }, (_, k) => ({ it, k, of: it.qty ?? 1 })));
  const colW = 112;
  const width = Math.max(360, branches.length * colW + 40);
  const cx = width / 2;
  const sev = (it?: PanelItem) => (it ? (issues.some((i) => i.item === it.id && i.severity === 'error') ? 'error' : issues.some((i) => i.item === it.id) ? 'warn' : '') : '');
  const box = (it: PanelItem, x: number, y: number, w: number) => {
    const s = sev(it);
    const spec = [it.amps ? `${it.amps}A` : '', it.poles ? `${it.poles}P` : ''].filter(Boolean).join(' ');
    const p = it.product ? getData().productById.get(it.product)?.name : undefined;
    return (
      <g>
        <rect x={x} y={y} width={w} height={54} rx={6} className={`pnl-box${s ? ` pnl-box--${s}` : ''}`} />
        <text x={x + w / 2} y={y + 18} textAnchor="middle" className="pnl-t1">
          {abbr(it.eq)}
        </text>
        <text x={x + w / 2} y={y + 33} textAnchor="middle" className="pnl-t2">
          {spec || t('정격 미선택')}
        </text>
        <text x={x + w / 2} y={y + 47} textAnchor="middle" className="pnl-t3">
          {(p ?? '').slice(0, 14)}
        </text>
      </g>
    );
  };
  const busY = main ? 118 : 30;
  return (
    <div className="pnl__sldscroll" tabIndex={0} role="group" aria-label={t('반 안 결선도 (옆으로 넘겨 보기)')}>
      <svg width={width} height={busY + 150} viewBox={`0 0 ${width} ${busY + 150}`} role="img" aria-label={t('반 안 결선도: 주차단기 {main}, 분기 {n}회로', { main: main ? abbr(main.eq) : t('없음'), n: branches.length })} data-testid="panel-sld">
        <text x={8} y={16} className="pnl-t2">
          {t('{v} 인입', { v: voltage })}
        </text>
        {main && (
          <>
            <line x1={cx} y1={4} x2={cx} y2={24} className="pnl-line" />
            {box(main, cx - 70, 24, 140)}
            <line x1={cx} y1={78} x2={cx} y2={busY} className="pnl-line" />
            <text x={cx + 76} y={44} className="pnl-t2">
              {t('주차단기')}
            </text>
            {main.variant && (
              <text x={cx + 76} y={60} className="pnl-t3">
                {itemSpecText(main, specs).split(' · ')[0]}
              </text>
            )}
          </>
        )}
        <rect x={16} y={busY} width={width - 32} height={6} rx={2} className="pnl-bus" />
        {branches.map(({ it, k, of }, col) => {
          const x = 20 + col * colW + (colW - 100) / 2;
          const mx = x + 50;
          const name = it.name ? `${it.name}${of > 1 ? `-${k + 1}` : ''}` : '';
          const load = [it.loadKW ? `${it.loadKW}kW` : '', it.loadKW || it.phase ? (isThreePhase(it) ? 'RST' : (it.phase ?? 'R')) : ''].filter(Boolean).join(' · ');
          return (
            <g key={`${it.id}:${k}`} data-testid="panel-sld-branch">
              <line x1={mx} y1={busY + 6} x2={mx} y2={busY + 30} className="pnl-line" />
              {box(it, x, busY + 30, 100)}
              <line x1={mx} y1={busY + 84} x2={mx} y2={busY + 104} className="pnl-line" />
              <text x={mx} y={busY + 120} textAnchor="middle" className="pnl-t2">
                {name.slice(0, 10) || '—'}
              </text>
              {load && (
                <text x={mx} y={busY + 135} textAnchor="middle" className="pnl-t3">
                  {load}
                </text>
              )}
            </g>
          );
        })}
        {!branches.length && (
          <text x={cx} y={busY + 50} textAnchor="middle" className="pnl-t2">
            {t('분기 회로가 없습니다. 아래에서 회로를 넣으세요.')}
          </text>
        )}
      </svg>
    </div>
  );
}
