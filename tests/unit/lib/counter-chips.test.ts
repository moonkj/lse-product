/** 경쟁 대응 사전 — lse-news 칩 점검(2026-12-01)에서 찾은 오연결 회귀 테스트 */
import { describe, expect, it } from 'vitest';
import { matchText } from '../../../src/lib/counter/match';

const eqs = (t: string) => matchText(t).hits.filter((h) => !h.adjacentTo).map((h) => h.eq);

describe('경쟁 대응 사전 오연결 (lse-news 칩)', () => {
  it('영문 낱말 안의 일부(drive⊂driven, ability⊂capability)는 걸리지 않음', () => {
    expect(eqs('HVDC transmission cable market driven by offshore wind')).not.toContain('lv-drive');
    expect(eqs('Bill Gates warns of cyberattack capability that could shut down the grid')).not.toContain('scada');
    expect(eqs('ABB Ability platform update')).toContain('scada');
    expect(eqs('EV chargers demand grows')).toContain('ev-charger');
  });
  it('PCs·phone chargers 는 전력변환장치·전기차 충전기 아님', () => {
    const e = eqs('USTR Proposes Section 301 Tariffs on Taiwan Electronics including PCs and chargers');
    expect(e).not.toContain('pcs');
    expect(e).not.toContain('ev-charger');
    expect(eqs('ESS PCS 공급 계약')).toContain('pcs');
  });
  it('한글 짧은 말·분야 이름 오연결 없음 (아크라, 전력전자)', () => {
    expect(eqs('마하마 정부, 아크라-쿠마시 송전선 KfW 금융 취소')).not.toContain('aps');
    expect(eqs('아크 플래시 보호 시스템 도입')).toContain('aps');
    expect(eqs('전력전자학회, 내년 회장에 류홍제 교수')).not.toContain('pcs');
  });
  it('문맥: 중압·폐쇄형·SF6 배전반은 특고압, 중압 가스절연은 154kV GIS 아님, 견인 변압기·다이오드·태양광 인버터', () => {
    expect(eqs('중국 SF6-프리 중압 배전반 제조사')).toEqual(expect.arrayContaining(['mv-swgr']));
    expect(eqs('중국 SF6-프리 중압 배전반 제조사')).not.toContain('lv-swgr');
    expect(eqs('KYN28 금속 폐쇄형 배전반 순위 비교')).not.toContain('lv-swgr');
    expect(eqs('중국 대기압 밀폐형 가스절연 개폐장치 공급업체가 친환경 중압 배전을 새롭게 정의하다')).not.toContain('gis-154');
    expect(eqs('기관차 견인 변압기 시장 2035년 전망')).not.toContain('oil-tr');
    expect(eqs('2035년 쇼트키 다이오드 시장: 전기차 충전기·서버 전원')).not.toContain('ev-charger');
    const pv = eqs('케이스타코리아, 70·360kW급 태양광 인버터 출시');
    expect(pv).toContain('pcs');
    expect(pv).not.toContain('lv-drive');
  });
});

describe('함께 구성되는 자사 제품 (ESS → PCS)', () => {
  it('ESS 기사에는 PCS 가 "ESS 구성 제품"으로 함께 나옴, PCS 가 직접 나오면 중복 없음', () => {
    const h = matchText('서부발전, 288MW 규모 ESS 중앙계약시장 수주').hits;
    expect(h.find((x) => x.eq === 'ess')?.companionOf).toBeUndefined();
    expect(h.find((x) => x.eq === 'pcs')?.companionOf).toBe('ess');
    const d = matchText('ESS PCS 공급 계약').hits.filter((x) => x.eq === 'pcs');
    expect(d).toHaveLength(1);
    expect(d[0].companionOf).toBeUndefined();
  });
});

describe('짧은 고유 약칭은 낱말 앞에서만 (한전)', () => {
  it("'대한전력전자'는 한전(송배전 프로젝트)이 아님, '한전'·'한전이'는 그대로", () => {
    const grid = (t: string) => matchText(t).projects.some((p) => p.id === 'grid');
    expect(grid('이종근 대한전력전자 대표, 장학금 기탁')).toBe(false);
    expect(grid('한전, 변전소 증설 발표')).toBe(true);
    expect(grid('한전이 송전망 투자 확대')).toBe(true);
  });
});

describe("동사 'drive' 는 인버터가 아님", () => {
  it('HVDC 기사 "Demand Drive Growth" → 저압 인버터 없음, VFD·AC drive 는 그대로', () => {
    expect(eqs('HVDC Transmission Cable Market: Offshore Wind and Grid Demand Drive Growth')).not.toContain('lv-drive');
    expect(eqs('ABB launches new VFD for pumps')).toContain('lv-drive');
    expect(eqs('Siemens AC drive portfolio update')).toContain('lv-drive');
  });
});

