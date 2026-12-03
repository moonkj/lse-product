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
