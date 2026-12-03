/**
 * 제품 담당자 수정 화면 (#/mgmt-edit) — 2026-12-04 사용자: "관리자도 되고 제품 담당자도" 담당·일정 수정
 * 관리자 화면(비밀번호 게이트) 밖에서, 열람 비밀번호 + 관리자가 준 수정 코드로 맡은 항목만 고친다. 서버가 맡은 항목인지 다시 확인.
 */
import { Link } from 'react-router-dom';
import BrandLogo from '../../components/common/BrandLogo';
import MgmtEditor from './MgmtEditor';
import './AdminPage.css';

export default function OwnerEditPage() {
  return (
    <div className="admin" data-testid="owner-edit-page">
      <header className="admin__top">
        <div className="admin__titlebar">
          <Link to="/" className="admin__brand" aria-label="LS ELECTRIC 계통도 홈">
            <BrandLogo className="admin__logo" />
          </Link>
          <h1 className="admin__title">담당·일정 수정 — 제품 담당자</h1>
          <Link to="/" className="admin__back">
            ← 제품맵으로
          </Link>
        </div>
      </header>
      <MgmtEditor mode="owner" />
    </div>
  );
}
