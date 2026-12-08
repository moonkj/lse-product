import { t, tTable } from '../../lib/i18n';
import { COVERAGE_LABELS, gapConfidence } from '../../lib/labels';
import { getDiagramModel, type NodeItem } from '../../lib/diagram/model';
import { useCustomerView } from '../../lib/audience';
import { isCustomerNeutral } from '../../lib/audienceLabels';

const KIND_SUFFIX = tTable({ power: '', signal: ' · 신호', alt: ' · 택1' });

/**
 * "계통에서 연결된 기기" 칩 — 누르면 그 기기로 선택 이동.
 * 모선은 건너뛰고 모선 너머 기기를 칩으로, 끝점(기기 아님)은 라벨 텍스트로 표시.
 */
export default function NeighborChips({ node, onSelect }: { node: NodeItem; onSelect: (id: string) => void }) {
  const model = getDiagramModel();
  const cv = useCustomerView();
  const list = model.neighbors.get(node.id) ?? [];
  const endpoints = model.endpointNeighbors.get(node.id) ?? [];
  if (list.length === 0 && endpoints.length === 0) return null;
  return (
    <section className="dp-section dp-section--divided" aria-labelledby="dp-neighbors">
      <h3 id="dp-neighbors" className="dp-label">
        {t('계통에서 연결된 기기')}
      </h3>
      {list.length > 0 && (
        <div className="dp-chips">
          {list.map((n) => {
            const name = n.node.eq.abbr ?? n.node.eq.name;
            const refText = n.node.ref ? ` (${t('중복 표시')}${n.node.refLabel ? ` · ${n.node.refLabel}` : ''})` : '';
            // 접근 이름은 화면 글자(약어·참조·연결 종류)로 시작 — label-content-name-mismatch 방지, 약어면 기기명을 덧붙인다
            const visible = `${name}${refText}${KIND_SUFFIX[n.kind]}`;
            return (
              <button
                key={n.node.id}
                type="button"
                className={`dp-chip dp-chip--${cv && isCustomerNeutral(n.node.coverage) ? 'neutral' : n.node.coverage}`}
                data-confidence={cv ? undefined : gapConfidence(n.node.eq)}
                data-testid={`neighbor-chip-${n.node.id}`}
                onClick={() => onSelect(n.node.id)}
                title={n.via ? `${t('{name} 경유', { name: n.via })}${n.sibling ? ` · ${t('같은 모선에서 갈라진 회로')}` : ''}` : undefined}
                aria-label={`${visible}${name !== n.node.eq.name ? ` ${n.node.eq.name}` : ''}${cv ? '' : `, ${COVERAGE_LABELS[n.node.coverage]}`}${n.via ? `, ${t('{name} 경유', { name: n.via })}` : ''} — ${t('선택')}`}
              >
                {n.arrow && <span aria-hidden="true">{n.arrow} </span>}
                {name}
                {refText && <span className="dp-chip__kind">{refText}</span>}
                {KIND_SUFFIX[n.kind] && <span className="dp-chip__kind">{KIND_SUFFIX[n.kind]}</span>}
              </button>
            );
          })}
        </div>
      )}
      {endpoints.length > 0 && (
        <p className="dp-endpoints" data-testid="neighbor-endpoints">
          {endpoints.map((p) => `${p.arrow} ${p.label}`).join(' · ')}
        </p>
      )}
    </section>
  );
}
