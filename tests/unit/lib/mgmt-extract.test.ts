import { describe, expect, it } from 'vitest';
import { extractProject, findDates } from '../../../src/lib/mgmt/extract';

const NOW = new Date(2026, 11, 4); // 2026-12

const SAMPLE = `개발 과제 요약서
과제명 : 데이터센터용 DC 1.5kV 반도체 차단기 개발
주관 부서 : 전력기기개발팀
과제 책임자 : 홍길동 책임
과제 기간 : 2026.01 ~ 2027.12
과제 개요
데이터센터 800V DC 배전용 반도체 차단기 개발
고장전류를 수 µs 안에 차단해 설비 보호
개발 목표
정격 DC 1500V / 400A
차단 시간 10µs 이하
IEC 60947-2 인증
대상 고객 : 하이퍼스케일 데이터센터, ESS 사업자
경쟁사 : ABB, Siemens
참여 인원
설계: 김철수, 이영희
시험: 박민수
추진 일정
기획·사양 확정 | 2026.01 | 2026.03
설계 | 2026.04 | 2026.08
시제품 제작 | 2026.09 | 2027.02
인증 2027년 3월 ~ 2027년 6월
양산 준비 '27.07 ~ '27.10
출시 목표 : 2027.12
위험 요소
SiC 소자 수급 지연 가능성
작성일 2025.12.15`;

describe('과제요약서 분석 (2026-12-04)', () => {
  it('날짜 표기 여러 가지', () => {
    expect(findDates('2026.03 ~ 06').map((d) => d.v)).toEqual(['2026-03', '2026-06']);
    expect(findDates('2026년 3분기').map((d) => d.v)).toEqual(['2026-09']);
    expect(findDates("'27.7").map((d) => d.v)).toEqual(['2027-07']);
    expect(findDates('2026 하반기').map((d) => d.v)).toEqual(['2026-12']);
    expect(findDates('정격 1500V / 400A')).toEqual([]);
  });

  it('항목과 예정 일정을 읽고, 오늘 기준으로 상태·진행률 추정', () => {
    const r = extractProject(SAMPLE, NOW);
    expect(r.name).toBe('데이터센터용 DC 1.5kV 반도체 차단기 개발');
    expect(r.team).toBe('전력기기개발팀');
    expect(r.owner).toBe('홍길동 책임');
    expect(r.periodStart).toBe('2026-01');
    expect(r.periodEnd).toBe('2027-12');
    expect(r.target).toBe('2027-12');
    expect(r.summary).toContain('800V DC');
    expect(r.goals).toContain('- 정격 DC 1500V / 400A');
    expect(r.customers).toContain('하이퍼스케일');
    expect(r.competitors).toContain('ABB');
    expect(r.members).toEqual([
      { name: '김철수', role: '설계' },
      { name: '이영희', role: '설계' },
      { name: '박민수', role: '시험' },
    ]);
    expect(r.risks[0]).toContain('SiC');
    const ms = r.milestones.map((m) => [m.label, m.start, m.date, m.status]);
    expect(ms).toEqual([
      ['기획·사양 확정', '2026-01', '2026-03', 'done'],
      ['설계', '2026-04', '2026-08', 'done'],
      ['시제품 제작', '2026-09', '2027-02', 'doing'],
      ['인증', '2027-03', '2027-06', 'planned'],
      ['양산 준비', '2027-07', '2027-10', 'planned'],
    ]);
    expect(r.milestones[2].progress).toBe(60); // 9~2월(6개월) 중 12월 중순 = 3.5/6
    expect(r.stage).toBe('development');
    expect(r.progress).toBe(Math.round((100 + 100 + 60) / 5));
    // 작성일은 마일스톤 아님
    expect(r.milestones.some((m) => m.label.includes('작성'))).toBe(false);
  });

  it('빈 글이면 아무것도 넣지 않음', () => {
    const r = extractProject('', NOW);
    expect(r.milestones).toEqual([]);
    expect(r.name).toBeUndefined();
  });
});

// 압축 없이(stored) 만든 최소 .pptx — 슬라이드 글자·표 읽기 확인
function storedZip(files: Record<string, string>): ArrayBuffer {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const [name, body] of Object.entries(files)) {
    const n = enc.encode(name);
    const d = enc.encode(body);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true);
    lh.setUint32(18, d.length, true);
    lh.setUint32(22, d.length, true);
    lh.setUint16(26, n.length, true);
    parts.push(new Uint8Array(lh.buffer), n, d);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true);
    ch.setUint32(20, d.length, true);
    ch.setUint32(24, d.length, true);
    ch.setUint16(28, n.length, true);
    ch.setUint32(42, offset, true);
    central.push(new Uint8Array(ch.buffer), n);
    offset += 30 + n.length + d.length;
  }
  const csize = central.reduce((s, c) => s + c.length, 0);
  const eocd = new DataView(new ArrayBuffer(22));
  eocd.setUint32(0, 0x06054b50, true);
  eocd.setUint16(10, Object.keys(files).length, true);
  eocd.setUint32(12, csize, true);
  eocd.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(eocd.buffer)];
  const out = new Uint8Array(all.reduce((s, a) => s + a.length, 0));
  let p = 0;
  for (const a of all) out.set(a, (p += a.length) - a.length);
  return out.buffer;
}

describe('과제요약서 .pptx 읽기', () => {
  it('슬라이드 순서대로 문단, 표 한 행 = 한 줄', async () => {
    const { pptxText } = await import('../../../src/lib/counter/fileText');
    const p = (t: string) => `<a:p><a:r><a:t>${t}</a:t></a:r></a:p>`;
    const cell = (t: string) => `<a:tc><a:txBody>${p(t)}</a:txBody></a:tc>`;
    const buf = storedZip({
      'ppt/slides/slide2.xml': `<p:sld><a:tbl><a:tr>${cell('시제품 제작')}${cell('2026.09')}${cell('2027.02')}</a:tr></a:tbl></p:sld>`,
      'ppt/slides/slide1.xml': `<p:sld>${p('과제명 : SSCB 개발')}${p('R&amp;D 과제')}</p:sld>`,
    });
    const text = await pptxText(buf);
    expect(text.split('\n')).toEqual(['과제명 : SSCB 개발', 'R&D 과제', '시제품 제작 | 2026.09 | 2027.02']);
    const r = extractProject(text, NOW);
    expect(r.name).toBe('SSCB 개발');
    expect(r.milestones[0]).toMatchObject({ label: '시제품 제작', start: '2026-09', date: '2027-02', status: 'doing' });
  });
});

describe('여러 파일 합치기', () => {
  it('글 항목은 먼저 찾은 값, 마일스톤은 같은 이름 하나로, 참여자·이슈는 모두', async () => {
    const { mergeExtracts } = await import('../../../src/lib/mgmt/extract');
    const a = extractProject('과제명 : SSCB 개발\n추진 일정\n설계 | 2026.04 | 2026.08\n인증 | 2027.03\n참여 인원\n설계: 김철수', NOW);
    const b = extractProject('과제명 : 다른 이름\n개발 목표\n정격 1500V\n인증,2027.01,2027.06\n양산 준비,2027.07,2027.10\n참여 인원\n시험: 박민수', NOW);
    const r = mergeExtracts([a, b], NOW);
    expect(r.name).toBe('SSCB 개발');
    expect(r.goals).toContain('1500V');
    expect(r.milestones.map((m) => m.label)).toEqual(['설계', '인증', '양산 준비']);
    expect(r.members.map((m) => m.name)).toEqual(['김철수', '박민수']);
  });
});

describe('간트 차트(화살표 일정표) PDF 읽기 (2026-12-04 실제 마일스톤 PDF 점검)', () => {
  const it2 = (page: number, x: number, y: number, s: string, size = 11, w = s.length * 6) => ({ page, x, y, w, size, s });
  it('달 머리글 위의 표시를 그 달로 — 칸 끝(경계)의 표시는 그 달', async () => {
    const { ganttMarkers } = await import('../../../src/lib/mgmt/extract');
    const months = ['’26.09', '’26.10', '’26.11', '’26.12', '’27.01', '’27.02'];
    const layout = [
      it2(2, 100, 451, '구분'),
      ...months.map((m, i) => it2(2, 230 + i * 93.6, 451, m, 11, 30)),
      it2(2, 264, 480, '과제착수', 10, 40), // ’26.09 칸 오른쪽(경계 근처)
      it2(2, 563, 480, '완료', 10, 20), // ’26.12 칸 끝
      it2(2, 688, 477, 'G1과제 산출물', 9, 60), // 범례 — 제외
    ];
    const r = ganttMarkers(layout, '2026-09', NOW);
    expect(r.milestones.map((m) => [m.label, m.date])).toEqual([
      ['과제착수', '2026-09'],
      ['완료', '2026-12'],
    ]);
    expect(r.yearGuessed).toBeUndefined();
  });

  it('달만 있는 머리글(1~12)은 문서 날짜로 연도 짐작 (11월 문서 → 다음 해)', async () => {
    const { ganttMarkers } = await import('../../../src/lib/mgmt/extract');
    const layout = [
      ...Array.from({ length: 12 }, (_, i) => it2(2, 218 + i * 47, 451, String(i + 1), 11, i >= 9 ? 12 : 6)),
      it2(2, 183, 480, '과제착수', 10, 40),
      it2(2, 405, 480, '모듈', 10, 20),
      it2(2, 425, 480, 'DV', 10, 14),
      it2(2, 439, 480, '샘플', 10, 20),
      it2(2, 708, 480, '시스템', 10, 30),
      it2(2, 742, 480, 'DV', 10, 14),
      it2(2, 756, 480, '완료', 10, 20),
    ];
    const r = ganttMarkers(layout, '2026-11', NOW);
    expect(r.milestones.map((m) => [m.label, m.date])).toEqual([
      ['과제착수', '2027-01'],
      ['모듈DV샘플', '2027-05'],
      ['시스템 DV완료', '2027-12'],
    ]);
    expect(r.yearGuessed).toBe(2027);
  });

  it('머리글 줄·표지 날짜는 마일스톤이 아님, 지연 문구는 이슈로', () => {
    const r = extractProject(['2026년 09월 30일', '전력CTO)DC 신제품 개발 TF', '구분 ’26.09 ’26.10 ’26.11 ’26.12', 'Activity ’26.09 ’26.10 ’26.11', '개발인력 부재로 인한 지연발생'].join('\n'), NOW);
    expect(r.milestones).toEqual([]);
    expect(r.docDate).toBe('2026-09');
    expect(r.team).toBe('전력CTO)DC 신제품 개발 TF');
    expect(r.risks).toEqual(['개발인력 부재로 인한 지연발생']);
    expect(r.health).toBe('at-risk');
  });

  it('두 과제(G1·G2) 합치기: 꼬리표로 구분, 목표 시기는 가장 늦은 것, 연도 바꾸기', async () => {
    const { mergeExtracts, shiftGuessedYears } = await import('../../../src/lib/mgmt/extract');
    const head = (y: string[]) => y.map((m, i) => it2(2, 230 + i * 93.6, 451, m, 11, 30));
    const g1 = extractProject('34.5kV SST모듈설계 (G1)', NOW, { layout: [...head(['’26.09', '’26.10', '’26.11', '’26.12']), it2(2, 264, 480, '과제착수', 10, 40), it2(2, 563, 480, '완료', 10, 20)] });
    const g2 = extractProject('2026년 11월 03일', NOW, {
      fileName: 'G2_SST_Milestone.pdf',
      layout: [...Array.from({ length: 12 }, (_, i) => it2(2, 218 + i * 47, 451, String(i + 1), 11, 6)), it2(2, 183, 480, '과제착수', 10, 40), it2(2, 732, 480, '완료', 10, 20)],
    });
    expect(g1.milestones.map((m) => m.label)).toEqual(['G1 과제착수', 'G1 완료']);
    const m = mergeExtracts([g1, g2], NOW);
    expect(m.milestones.map((x) => `${x.label} ${x.date}`)).toEqual(['G1 과제착수 2026-09', 'G1 완료 2026-12', 'G2 과제착수 2027-01', 'G2 완료 2027-12']);
    expect(m.target).toBe('2027-12');
    expect(m.periodStart).toBe('2026-09');
    const back = shiftGuessedYears(m, -1, NOW);
    expect(back.milestones.find((x) => x.label === 'G2 완료')?.date).toBe('2026-12');
    expect(back.milestones.find((x) => x.label === 'G1 완료')?.date).toBe('2026-12'); // 연도가 적힌 G1 은 그대로
  });
});
