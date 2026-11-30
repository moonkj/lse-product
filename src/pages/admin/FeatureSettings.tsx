/**
 * 관리자 '기능 설정' (2026-11-27) — 기능 스위치를 켜고 끈다.
 * 사이트 값은 '사이트에 반영'으로 features.json 을 올려야 모두에게 적용(배포 약 4분). 그 전에 이 브라우저에서만 미리 볼 수 있다.
 */
import { useState } from 'react';
import { FEATURE_INFO, SITE_FEATURES, setFeaturePreview, useFeaturePreview, type FeatureKey } from '../../lib/features';

export default function FeatureSettings({ onPublish }: { onPublish: (files: Record<string, string>) => void }) {
  const preview = useFeaturePreview();
  const [draft, setDraft] = useState<Record<FeatureKey, boolean>>({ ...SITE_FEATURES });
  const keys = Object.keys(FEATURE_INFO) as FeatureKey[];
  const changed = keys.some((k) => draft[k] !== SITE_FEATURES[k]);
  return (
    <section className="admin-feat" aria-labelledby="admin-feat-title" data-testid="admin-features">
      <h2 id="admin-feat-title">기능 설정</h2>
      <p className="admin-feat__desc">
        켜고 끈 값은 <b>사이트에 반영</b>을 눌러야 모두에게 적용됩니다(배포 약 4분). 반영 전에는 <b>이 브라우저에서만 미리 보기</b>로 확인할 수 있습니다.
      </p>
      <ul className="admin-feat__list">
        {keys.map((k) => (
          <li key={k} className="admin-feat__item">
            <label className="admin-feat__row">
              <input type="checkbox" checked={draft[k]} onChange={(e) => setDraft((d) => ({ ...d, [k]: e.target.checked }))} data-testid={`admin-feature-${k}`} />
              <span>
                <b>{FEATURE_INFO[k].label}</b>
                <span className="admin-feat__sub">{FEATURE_INFO[k].desc}</span>
                <span className="admin-feat__state">
                  사이트: {SITE_FEATURES[k] ? '켜짐' : '꺼짐'}
                  {preview[k] !== undefined && ` · 이 브라우저 미리 보기: ${preview[k] ? '켜짐' : '꺼짐'}`}
                </span>
              </span>
            </label>
            <div className="admin-feat__btns">
              <button type="button" className="btn btn--secondary btn--sm" onClick={() => setFeaturePreview(k, draft[k])} data-testid={`admin-feature-preview-${k}`}>
                이 브라우저에서만 미리 보기
              </button>
              {preview[k] !== undefined && (
                <button type="button" className="btn btn--secondary btn--sm" onClick={() => setFeaturePreview(k, undefined)}>
                  미리 보기 끄기
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
      <button type="button" className="btn btn--primary" disabled={!changed} onClick={() => onPublish({ 'features.json': JSON.stringify(draft, null, 2) + '\n' })} data-testid="admin-feature-publish">
        사이트에 반영
      </button>
    </section>
  );
}
