import { DOC_TYPE_LABELS, type Product } from '../../lib/schema';
import { docsByProductId } from '../../data/load';
import ExternalLink from './ExternalLink';
import { isLegacyDoc, legacyLast } from '../../lib/pages/catalog';
import { currentLang, langOf, t } from '../../lib/i18n';
import './DocsList.css';

interface Props {
  product: Product;
  /** 표시할 최대 건수 (생략 시 전체) */
  max?: number;
  /** testid 접두어: 제품 페이지 'doc' → doc-link, 상세 패널 'detail-doc' → detail-doc-link */
  testIdPrefix?: string;
  /** 자료가 없을 때 공식 제품 페이지 링크를 함께 보일지 (제품 페이지는 이미 별도 링크가 있어 false) */
  fallbackLink?: boolean;
}

/**
 * 제품 자료 목록 (docs.json). 유형 배지 + 제목, 맨 아래 "공식 자료실에서 전체 자료 보기".
 * 자료가 없으면 "자료 준비 중" + 공식 제품 페이지 링크.
 */
export default function DocsList({ product, max, testIdPrefix = 'doc', fallbackLink = true }: Props) {
  const entry = docsByProductId(product.id);
  const docs = entry?.docs ?? [];
  const sorted = legacyLast(docs);
  const shown = max === undefined ? sorted : sorted.slice(0, max);

  if (docs.length === 0) {
    return (
      <div className="docs-list docs-list--empty">
        <span className="docs-list__empty-badge" data-testid={`${testIdPrefix}s-empty`}>
          {t('자료 준비 중')}
        </span>{' '}
        {entry ? (
          <ExternalLink href={entry.deepLink}>{t('공식 자료실에서 찾아보기')} ↗</ExternalLink>
        ) : fallbackLink ? (
          <ExternalLink href={product.url}>{t('공식 제품 페이지에서 보기')} ↗</ExternalLink>
        ) : null}
      </div>
    );
  }

  return (
    <div className="docs-list">
      <ul className="docs-list__items">
        {shown.map((d) => (
          <li key={d.url}>
            <ExternalLink href={d.url} testId={`${testIdPrefix}-link`} data-doc-type={d.type} className="docs-list__link">
              <span className={`doc-type-badge doc-type-badge--${d.type}`}>{DOC_TYPE_LABELS[d.type]}</span>
              <span className="docs-list__title" data-i18n-keep lang={langOf(d.title)}>{d.title}</span>
              {isLegacyDoc(d) && <span className="doc-legacy" data-testid={`${testIdPrefix}-legacy`}>{t('구형(단종) 모델 자료')}</span>}
              {d.lang && d.lang !== 'ko' && <span className="docs-list__meta">{d.lang.toUpperCase()}</span>}
              {/* 영어 화면에서 한국어 문서임을 표시 (2026-12-03 전문가 검토) */}
              {currentLang() === 'en' && (d.lang === 'ko' || (!d.lang && langOf(d.title))) && <span className="docs-list__meta">{t('한국어 문서')}</span>}
              {d.updatedAt && <span className="docs-list__meta">{d.updatedAt}</span>}
            </ExternalLink>
          </li>
        ))}
      </ul>
      {shown.length < docs.length && <p className="docs-list__more">{t('외 {n}건', { n: docs.length - shown.length })}</p>}
      {entry && (
        <p className="docs-list__deeplink">
          <ExternalLink href={entry.deepLink}>{t('공식 자료실에서 전체 자료 보기')} ↗</ExternalLink>
        </p>
      )}
    </div>
  );
}
