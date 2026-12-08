import { useEffect } from 'react';
import { Link, useParams } from 'react-router-dom';
import { LAYER_LABELS } from '../lib/schema';
import { docsByProductId, useData } from '../data/load';
import CoverageBadge from '../components/common/CoverageBadge';
import DocsList from '../components/common/DocsList';
import EmptyProducts, { FamilyInfo } from '../components/common/EmptyProducts';
import EquipmentOverview from '../components/common/EquipmentOverview';
import MgmtSection from '../components/mgmt/MgmtSection';
import CompareToggle from '../components/compare/CompareToggle';
import { ButtonLink, DIAGRAM_CTA_LABEL } from '../components/common/Button';
import { Count, Tag } from '../components/common/Badge';
import PageHeader from '../components/common/PageHeader';
import EquipmentVisual from '../components/pages/EquipmentVisual';
import MarketCard from '../components/market/MarketCard';
import ProductVisual from '../components/pages/ProductVisual';
import { CATEGORY_LABELS, abbrShown, isGapCoverage, pageTitle } from '../lib/labels';
import CoverageReason from '../components/common/CoverageReason';
import { diagramHref, layerStyle, nodeForEquipment, productsForEquipment } from '../lib/pages/catalog';
import NotFoundPage from './NotFoundPage';
import { useCustomerView } from '../lib/audience';
import { customerCoverageCaption, isCustomerNeutral } from '../lib/audienceLabels';
import { t } from '../lib/i18n';
import './pages.css';
import './EquipmentPage.css';
import { useSpecs } from '../components/compare/useSpecs';
import { specDisplay, specLabel, specValueText } from '../lib/pages/compare';

/** 자료 목록을 보일 제품 수 / 제품당 자료 수 */
const DOC_PRODUCTS_MAX = 5;
const DOCS_PER_PRODUCT = 3;

export default function EquipmentPage() {
  const { id = '' } = useParams();
  const eq = useData().equipmentTypeById.get(id);
  const specsState = useSpecs('equipment');
  const specs = specsState.status === 'ready' ? specsState.map : undefined;

  const cv = useCustomerView();
  useEffect(() => {
    if (eq) document.title = pageTitle(eq.name);
  }, [eq]);

  if (!eq) return <NotFoundPage kind="기기" id={id} />;

  const node = nodeForEquipment(eq.id);
  const products = productsForEquipment(eq.id);
  const family = useData().familyByEquipmentId.get(eq.id);
  const relatedCount = family?.products.length ?? 0;
  const showRelated = products.length === 0 && relatedCount > 0;
  // 고객 보기 (2026-12-03): 공백 표시(빨강 점선·'미보유' 알약·라인업 현황 링크·Gap 보기)와 시장 동향 숨김
  const neutral = cv && isCustomerNeutral(eq.coverage);
  const isGap = !cv && isGapCoverage(eq.coverage);
  const docProducts = products.filter((p) => (docsByProductId(p.id)?.docs.length ?? 0) > 0).slice(0, DOC_PRODUCTS_MAX);

  return (
    <div className="pg" data-testid="equipment-page">
      <PageHeader
        crumbs={[
          { label: t('계통도'), to: diagramHref(node?.id) },
          { label: `${eq.layer} ${LAYER_LABELS[eq.layer]}`, layer: eq.layer },
          { label: eq.name },
        ]}
      />

      <section className="pg-hero pg-hero--compact" aria-labelledby="equipment-title">
        <div className={`pg-hero__media${eq.coverage === 'missing' && !cv ? ' pg-hero__media--missing' : ''}`}>
          <EquipmentVisual eq={eq} alt={t('{name} 대표 사진', { name: eq.name })} />
        </div>
        <div className="pg-hero__body">
          <div className="pg-badges">
            <Tag tone="layer" style={layerStyle(eq.layer)}>
              {eq.layer} · {eq.voltage}
            </Tag>
            <Tag>{CATEGORY_LABELS[eq.category]}</Tag>
            {abbrShown(eq) && <Tag>{eq.abbr}</Tag>}
          </div>
          <h1 id="equipment-title" className="pg-hero__title" data-testid="equipment-title">
            {eq.name}
          </h1>
          <div className="pg-badges">
            {neutral ? (
              <Tag testId="equipment-coverage-badge">{customerCoverageCaption(eq.coverage) ?? t('LS ELECTRIC 제품')}</Tag>
            ) : (
              <CoverageBadge coverage={eq.coverage} variant="pill" label={cv ? customerCoverageCaption(eq.coverage) : undefined} testId="equipment-coverage-badge" />
            )}
            <Tag>{showRelated ? t('관련 제품 {n}개', { n: relatedCount }) : t('자사 제품 {n}개', { n: products.length })}</Tag>
          </div>
          {/* 일부 보유·미보유 이유 (2026-12-07 사용자) — 고객 보기에서는 뺌 */}
          <CoverageReason eq={eq} testId="equipment-reason" />

          <div className="pg-role">
            <span className="pg-role__label">{t('계통에서 하는 일')}</span>
            <EquipmentOverview eq={eq} testId="equipment-role-text" />
          </div>

          {/* 담당·일정 (사내 정보) — 제품별로 보므로 자사 제품이 없는 기기(개발 중 등)만, 제품이 있어도 기기 단위 일정이 입력돼 있으면 표시 (2026-12-04·12-07 사용자) */}
          <MgmtSection equipmentId={eq.id} showEmpty={products.length === 0} select={`equipment:${eq.id}`} onlyWithEntry={products.length > 0} />

          {eq.affiliateName && (
            <p className="pg-note pg-note--affiliate">
              {t('계열사 공급:')} <strong data-testid="equipment-affiliate-name">{eq.affiliateName}</strong>
            </p>
          )}

          <div className="pg-actions">
            {node && (
              <ButtonLink variant="primary" to={diagramHref(node.id, isGap ? 'gap' : undefined)}>
                {t(DIAGRAM_CTA_LABEL)}
              </ButtonLink>
            )}
            {isGap && (
              <ButtonLink variant="secondary" to="/gap">
                {t('라인업 현황에서 보기')}
              </ButtonLink>
            )}
            <CompareToggle kind="equipment" id={eq.id} name={eq.name} />
          </div>
        </div>
      </section>

      <div className="pg-split">
        <div className="pg-split__main eqp-main">
          <section className="pg-card" aria-labelledby="eq-products-h">
            <h2 id="eq-products-h">
              {showRelated ? t('관련 제품') : t('자사 제품')} <Count>· {showRelated ? relatedCount : products.length}</Count>
            </h2>
            {products.length > 0 ? (
              <ul className="eqp-products" data-testid="equipment-product-list">
                {products.map((p) => (
                  <li key={p.id} className="eqp-product-item">
                    <CompareToggle kind="product" id={p.id} name={p.name} variant="icon" className="eqp-product__compare" />
                    <Link to={`/product/${p.id}`} className="eqp-product" data-testid={`product-card-${p.id}`}>
                      <ProductVisual product={p} eq={eq} className="eqp-product__img" thumb />
                      <span className="eqp-product__body">
                        <b className="eqp-product__name">{p.name}</b>
                        {/* 같은 기기 안이라 분류 경로는 반복 정보 — 대표 정격 2개로 바꿈 (2026-11-23 UX 토론). 사양이 없으면 마지막 분류만 */}
                        <span className="eqp-product__meta">
                          {(specs?.get(p.id)?.items ?? []).slice(0, 2).map((it) => `${specLabel(it.key, it.label)} ${specDisplay(specValueText(it))}`).join(' · ') ||
                            p.categoryPath[p.categoryPath.length - 1]}
                        </span>
                        {p.discontinued && (
                          <Tag dot className="eqp-product__off">
                            {t('단종')}
                          </Tag>
                        )}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : neutral && eq.coverage !== 'partial' ? (
              <p className="eqp-empty" data-testid="equipment-empty-cv">
                {t('별도 공급 기기입니다 — 다른 공급사 제품과 함께 구성합니다.')}
              </p>
            ) : (
              <EmptyProducts
                eq={eq}
                testIdPrefix="equipment"
                className="eqp-empty"
                listClassName="pg-chips"
                linkClassName="pg-chip"
              />
            )}
            {products.length > 0 && family && <FamilyInfo family={family} prefix="equipment" />}
          </section>

          {docProducts.length > 0 && (
            <section className="pg-card" aria-labelledby="eq-docs-h">
              <h2 id="eq-docs-h">{t('자료')}</h2>
              {docProducts.map((p) => (
                <div key={p.id} className="eqp-docs">
                  <h3 className="eqp-docs__title">
                    <Link to={`/product/${p.id}`}>{p.name}</Link>
                  </h3>
                  <DocsList product={p} max={DOCS_PER_PRODUCT} testIdPrefix="equipment-doc" />
                </div>
              ))}
              {products.length > docProducts.length && (
                <p className="pg-muted">{t('다른 제품의 자료는 각 제품 페이지에서 볼 수 있습니다.')}</p>
              )}
            </section>
          )}

          <MarketCard equipmentId={eq.id} variant="page" />
        </div>

      </div>
    </div>
  );
}
