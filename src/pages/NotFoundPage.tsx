import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { pageTitle } from '../lib/labels';
import { t } from '../lib/i18n';
import { useCustomerView } from '../lib/audience';
import { NAV } from '../components/layout/Header';

interface Props {
  /** '기기' | '제품' — 없으면 일반 경로 404 */
  kind?: string;
  id?: string;
}

/** 받침 유무로 을/를 선택 */
function objectParticle(word: string) {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  return code >= 0 && code <= 11171 && code % 28 !== 0 ? '을' : '를';
}

export default function NotFoundPage({ kind, id }: Props) {
  const customer = useCustomerView();
  const menus = customer ? NAV.filter((m) => !m.internal) : NAV;
  useEffect(() => {
    document.title = pageTitle(t('찾을 수 없음'));
  }, []);
  return (
    <div className="page" data-testid="not-found">
      <h1>{kind ? t(`${kind}${objectParticle(kind)} 찾을 수 없습니다`) : t('페이지를 찾을 수 없습니다')}</h1>
      {kind && id && (
        <p className="page__lead">
          {t('요청한 {kind} ID', { kind: t(kind) })} <code>{id}</code> {t('는 등록되어 있지 않습니다. 주소를 확인하거나 계통도에서 다시 찾아보세요.')}
        </p>
      )}
      {!kind && <p className="page__lead">{t('주소가 바뀌었거나 없어진 화면입니다. 아래 메뉴에서 다시 찾아 주세요.')}</p>}
      {/* 메뉴 바로가기 + 검색 안내 (2026-12-03 정보 구조 검토 — 예전엔 '계통도로' 링크 하나뿐) */}
      <nav aria-label={t('화면 메뉴')}>
        <ul className="nf-menu" data-testid="not-found-menu">
          {menus.map((m) => (
            <li key={m.to}>
              <Link to={m.to}>{t(`${m.label}@@nav`)}</Link>
            </li>
          ))}
        </ul>
      </nav>
      <p className="page__lead">{t('기기·모델명은 위 검색창에서 바로 찾을 수 있습니다 (예: VCB, iS7).')}</p>
    </div>
  );
}
