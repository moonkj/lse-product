/**
 * 공백 메모 — '미대응'(영문 'not covered') 구절은 진하게 (2026-12-07 사용자).
 * 구절 = 쉼표·세미콜론·괄호·대시로 나뉜 조각. 예: "345kV 대응 (…), 765kV 미대응" → "765kV 미대응" 강조.
 */
const SEP = /(\s*[,;()]\s*|\s+[—–]\s+)/;
const MISS = /미대응|not covered|not supported/i;

export function splitGapNote(text: string): { text: string; miss: boolean }[] {
  return text
    .split(SEP)
    .filter((s) => s !== '')
    .map((s) => ({ text: s, miss: !SEP.test(s) && MISS.test(s) }));
}

export default function GapNoteText({ text }: { text: string }) {
  if (!MISS.test(text)) return <>{text}</>;
  return (
    <>
      {splitGapNote(text).map((p, i) =>
        p.miss ? (
          <strong key={i} className="gap-miss" data-testid="gap-miss">
            {p.text}
          </strong>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </>
  );
}
