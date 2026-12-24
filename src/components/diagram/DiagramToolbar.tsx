import { currentShareUrl } from '../../lib/share';
import { t } from '../../lib/i18n';
import { useEffect, useRef, useState } from 'react';
import { useToolbarFit } from '../../lib/diagram/useToolbarFit';
import { getDiagramController, useView } from '../../lib/diagram/view';
import { layerTitle } from '../../lib/diagram/model';
import type { ViewMode } from '../../lib/diagram/url';
import type { Diagram } from '../../lib/schema';
import { getData } from '../../data/load';
import { gapConfidence } from '../../lib/labels';
import { announce } from '../../lib/announce';
import { printDiagram } from '../../lib/diagram/print';
import FlowToggle from './FlowToggle';
import { SimToggle } from './SimPanel';
import SupplyPill from './SupplyPill';
import PresetPicker from '../market/PresetPicker';
import ViewOptions from './ViewOptions';
import ViewSwitch from '../stage/ViewSwitch';
import GridSelect from './GridSelect';

interface Props {
  mode: ViewMode;
  total: number;
  /** 계통 검수 상태 — pending 이면 "초안" 배지 */
  review?: Diagram['review'];
}

/**
 * 공백 후보(gapConfidence = candidate — 재확인 기한 경과 포함)인 공백류 기기가 1개 이상일 때만
 * Gap 배너의 "홈페이지 기준" 안내를 보인다 (2026-11-18 사용자 결정: 모두 확정이면 숨김)
 */
function hasGapCandidate(): boolean {
  return getData().equipmentTypes.some((eq) => gapConfidence(eq) === 'candidate');
}

function PctInput({ pct }: { pct: number }) {
  const [text, setText] = useState(String(pct));
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (!editing) setText(String(pct));
  }, [pct, editing]);
  const apply = () => {
    const n = Number(text.replace(/[^\d.]/g, ''));
    if (Number.isFinite(n) && n > 0) getDiagramController()?.zoomTo?.(n / 100);
    setEditing(false);
  };
  return (
    <label className="dtool__pct" data-testid="zoom-pct" data-pct={pct}>
      <span className="visually-hidden">{t('배율 (%)')}</span>
      <input
        className="dtool__pctin"
        type="text"
        inputMode="numeric"
        value={editing ? text : String(pct)}
        onFocus={(e) => {
          setEditing(true);
          setText(String(pct));
          e.currentTarget.select();
        }}
        onChange={(e) => setText(e.target.value)}
        onBlur={apply}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          else if (e.key === 'Escape') {
            setEditing(false);
            setText(String(pct));
            e.currentTarget.blur();
          }
        }}
        data-testid="zoom-pct-input"
      />
      <span aria-hidden="true">%</span>
    </label>
  );
}

/** 확대·축소 — 캔버스 오른쪽 아래 떠 있는 알약 (2026-12-24 전문가 토론 5:0 — 지도 화면 문법). DiagramCanvas 의 무대 안에 놓인다 */
export function ZoomFloat() {
  return (
    <div className="dtool__float" data-diagram-obscures="">
      <ZoomControls />
    </div>
  );
}

function ZoomControls() {
  const scale = useView((s) => s.scale);
  const pct = Math.round(scale * 100);
  return (
    <>
      <div className="dtool__zoom" role="group" aria-label={t('확대·축소')}>
        <button
          type="button"
          className="dtool__zbtn"
          aria-label={t('축소')}
          data-testid="zoom-out"
          onClick={() => getDiagramController()?.zoomBy(1 / 1.25)}
        >
          −
        </button>
        {/* 배율 — 숫자를 넣어 바꿀 수 있음 (2026-12-08 사용자: 휠은 상하 이동, 확대·축소는 % 조정). Enter·칸을 벗어나면 적용 */}
        <PctInput pct={pct} />
        <button
          type="button"
          className="dtool__zbtn"
          aria-label={t('확대')}
          data-testid="zoom-in"
          onClick={() => getDiagramController()?.zoomBy(1.25)}
        >
          +
        </button>
      </div>
      <button
        type="button"
        className="dtool__btn"
        data-testid="zoom-fit-width"
        title={t('계통도 폭을 화면 폭에 맞춤 (위쪽부터)')}
        aria-label={t('폭 맞춤')}
        onClick={() => getDiagramController()?.fitWidth()}
      >
        {/* 휴대폰·좁은 도구줄에서는 아이콘만 (2026-12-08 사용자: 모바일에서도 폭 맞춤 버튼) */}
        <svg className="dtool__fit-icon" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M3 12h18M7 8l-4 4 4 4M17 8l4 4-4 4" />
        </svg>
        <span className="dtool__fit-label">{t('폭 맞춤')}</span>
      </button>
    </>
  );
}

function CurrentHint() {
  const layer = useView((s) => s.layer);
  const focus = useView((s) => s.focus);
  // 선택 영역이 있으면 해제 버튼을 늘 보이게 (2026-11-19 사용자: 해제 방법이 명확하지 않음)
  if (focus)
    return (
      <button
        type="button"
        className="dtool__clear"
        data-testid="selection-clear"
        title={t('선택 해제 (Esc · 같은 영역을 다시 눌러도 해제)')}
        onClick={() => getDiagramController()?.clearSelection()}
      >
        <b>{layerTitle(focus)}</b> <span className="dtool__clear-label">{t('선택됨')}</span> <span className="dtool__clear-x">{t('해제 ✕')}</span>
      </button>
    );
  // 조작 안내 글은 뺌 (2026-12-08 사용자) — 지금 보는 계층 이름만
  return layer ? <span className="dtool__hint">{layerTitle(layer)}</span> : null;
}

function CopyLink() {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      // 언어·고객 보기를 실은 지금 화면 주소 (2026-12-03 전문가 검토)
      await navigator.clipboard.writeText(currentShareUrl());
      setCopied(true);
      announce(t('링크를 복사했습니다'));
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
      announce(t('링크를 복사하지 못했습니다'));
    }
  };
  return (
    <button type="button" className="dtool__btn" onClick={copy}>
      {copied ? t('링크 복사됨 ✓') : t('링크 복사')}
    </button>
  );
}

/** 전체 보기 — ⋯ 메뉴 항목 (2026-12-24 전문가 토론: 도구줄 정리) */
function FitAllItem({ total }: { total: number }) {
  return (
    <button type="button" className="dopts__item" data-testid="zoom-reset" onClick={() => getDiagramController()?.fitAll()}>
      <span className="dopts__icon" aria-hidden="true">⤢</span>
      <span className="dopts__text">
        {t('전체 보기')}
        <small>{t('계통도 전체를 한 화면에 ({n}종)', { n: total })}</small>
      </span>
    </button>
  );
}

/** 전체 계통도 한 장 인쇄 — 사진을 모두 받은 뒤 인쇄 대화상자 */
function PrintButton() {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    if (busy) return;
    setBusy(true);
    announce(t('인쇄 준비 중입니다'));
    try {
      await printDiagram();
    } finally {
      setBusy(false);
    }
  };
  return (
    <button
      type="button"
      className="dopts__item"
      data-testid="diagram-print"
      title={t('전체 계통도를 A4 한 장으로 인쇄')}
      onClick={run}
      disabled={busy}
    >
      <span className="dopts__icon" aria-hidden="true">⎙</span>
      <span className="dopts__text">
        {busy ? t('인쇄 준비 중…') : t('인쇄')}
        <small>{t('전체 계통도를 A4 한 장으로 인쇄')}</small>
      </span>
    </button>
  );
}

/** 계통도 위 툴바 — 보기 세그먼트 + 줌 컨트롤 + Gap 모드 배너 (도구줄 44px 한 줄, 디자이너 토론 P0-5·6) */
export default function DiagramToolbar({ mode, total }: Props) {
  // 휴대폰(≤900px): 확대·축소·인쇄·흐름·보기 옵션 줄을 '도구'로 접어 계통도 높이 확보 (2026-11-23 UX 토론). 손가락으로 확대·이동은 그대로
  const [toolsOpen, setToolsOpen] = useState(false);
  // 넘치면 글자부터 단계별로 줄임 (실시간 수급 알약·영문 포함, 2026-12-08)
  const box = useRef<HTMLDivElement>(null);
  useToolbarFit(box, true);
  return (
    <div ref={box} className={`dtool dtool--${mode}`} data-tools-open={toolsOpen || undefined}>
      {mode === 'gap' && (
        <div className="dtool__row dtool__banner internal-only" role="status">
          <span className="dtool__pill">{t('보완 필요 · 미보유와 일부 보유만 강조 중')}</span>
          {hasGapCandidate() && (
            <span className="dtool__note" data-testid="gap-candidate-note">
              {t('보완 후보는 홈페이지 제품 목록 기준이며 실제 보유 여부 확인이 필요합니다')}
            </span>
          )}
          <CopyLink />
        </div>
      )}
      <div className="dtool__row dtool__main">
        <ViewSwitch />
        <GridSelect />
        <PresetPicker />
        <button
          type="button"
          className="dtool__btn dtool__more"
          aria-expanded={toolsOpen}
          aria-label={t('도구')}
          data-testid="dtool-more"
          onClick={() => setToolsOpen((o) => !o)}
        >
          {/* 영문 휴대폰은 글자가 길어 줄이 넘쳐 ⋯ 로 (2026-12-08) */}
          <span className="dtool__more-label">{t('도구')}</span> <span aria-hidden="true">{toolsOpen ? '▴' : '▾'}</span>
        </button>
        {/* 계통 검수 상태 "초안" 배지는 두지 않음 (2026-12-04 사용자) — 검수 상태는 관리자 화면에서 */}
        <CurrentHint />
        {/* 오른쪽 끝 슬롯 — 리더 통합 시 <FlowToggle />(D 담당, ⚡ 흐름)·<SupplyPill />(E 담당, 수급 알약)을 이 안에 넣는다 */}
        <div className="dtool__end" data-testid="dtool-end">
          <FlowToggle />
          {/* 사고 시뮬레이션 (2026-11-27) */}
          <SimToggle />
          {/* 계획·시장 지표는 '보기 옵션'으로 묶음 (2026-11-23 UX 토론) */}
          <ViewOptions
            tools={
              <>
                <FitAllItem total={total} />
                <PrintButton />
              </>
            }
          />
          <SupplyPill />
        </div>
      </div>
    </div>
  );
}
