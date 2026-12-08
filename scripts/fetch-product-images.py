"""제품별 사진 수집·점검 (다시 돌릴 수 있음).

출력: public/images/products/<id>.png (최대 600px 정사각 투명 판), thumb/<id>.png (160px), src/data/product-images.json
실행:
  python scripts/fetch-product-images.py              # 사진 없는 제품 + 지정표가 바뀐 제품만 수집
  python scripts/fetch-product-images.py --only=D418200,P02055 [--force]
  python scripts/fetch-product-images.py --audit      # 수집 없이 점검만 (사진 없음·중복·작은 사진·파일 누락)
  python scripts/fetch-product-images.py --dry-run    # 무엇을 받을지 출력만
  python scripts/fetch-product-images.py --record-missing  # (월간 자동 갱신) 못 찾은 제품을 지정표에 none '확인 필요'로 기록
필요: Python 3.10+, pymupdf, Pillow  (pip install pymupdf pillow)

순서 (제품마다 처음 성공한 것):
  1) scripts/product-image-sources.json 지정표 — pdf+page+xref / pdf+page+clip / none(사진 없음 사유)
  2) 공식 제품·분류 페이지(www.ls-electric.com/ko/product/view|category)의 #hd_entity → p_image·p_thumb·c_image·c_thumb
  3) 카탈로그 PDF (제품 주소가 PDF 인 자료실 제품, 또는 docs.json 첫 카탈로그) 1~2쪽에서
     투명 배경(soft mask) 이미지 우선·가장 큰 것 — 자동 선택이라 '[검토]' 표시, 결과는 꼭 눈으로 확인
규칙: User-Agent 'LSE-ProductMap/0.1', 요청 사이 1.5초, 한 번에 하나씩. lselectricamerica.com 의 /api/ 주소는 받지 않는다
      (미국 제품은 지정표로 공식 카탈로그 사진을 쓴다). PDF 는 .cache/product-images/ 에 저장해 다시 받지 않는다.
2026-12-08: 자료실(D 코드)·미국(US) 제품이 사진 수집 뒤에 추가돼 '사진 없음'으로 남던 문제를 고치려고 만듦.
"""
from __future__ import annotations

import hashlib
import html
import io
import json
import re
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "src" / "data"
PUB = ROOT / "public"
OUT_DIR = PUB / "images" / "products"
THUMB_DIR = OUT_DIR / "thumb"
INDEX = DATA / "product-images.json"
SOURCES = ROOT / "scripts" / "product-image-sources.json"
CACHE = ROOT / ".cache" / "product-images"
UA = "LSE-ProductMap/0.1"
DELAY = 1.5
MAX_W, THUMB_W = 600, 160
SMALL_W = 200  # 이보다 좁으면 '작은 사진'

args = dict(a.lstrip("-").split("=", 1) if "=" in a else (a.lstrip("-"), True) for a in sys.argv[1:])
only = set(str(args["only"]).split(",")) if "only" in args else None
FORCE, DRY, AUDIT, RECORD = "force" in args, "dry-run" in args, "audit" in args, "record-missing" in args

_last = 0.0


def get(url: str) -> tuple[bytes, str]:
    global _last
    if "lselectricamerica.com/api/" in url:
        raise RuntimeError("lselectricamerica.com /api/ 는 받지 않음")
    wait = DELAY - (time.time() - _last)
    if wait > 0:
        time.sleep(wait)
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            return r.read(), r.headers.get("content-type", "")
    finally:
        _last = time.time()


def cached_pdf(url: str) -> Path:
    CACHE.mkdir(parents=True, exist_ok=True)
    p = CACHE / (hashlib.sha1(url.encode()).hexdigest()[:16] + ".pdf")
    if not p.exists():
        buf, _ = get(url)
        if not buf.startswith(b"%PDF"):
            raise RuntimeError(f"PDF 아님: {url}")
        p.write_bytes(buf)
    return p


# ---------------------------------------------------------------- 이미지 손질
def normalize(img):
    """밝은 단색 배경을 투명하게(네 모서리에서 채우기), 여백 자르기, 최대 600px 정사각 투명 판 가운데."""
    from PIL import Image, ImageDraw

    img = img.convert("RGBA")
    w, h = img.size
    rgb = img.convert("RGB")
    corners = [(0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)]
    alpha = img.getchannel("A")
    opaque_corners = [c for c in corners if alpha.getpixel(c) > 250]
    if opaque_corners:
        cols = [rgb.getpixel(c) for c in opaque_corners]
        light = all(min(c) >= 205 for c in cols)
        similar = max(max(abs(a[i] - b[i]) for i in range(3)) for a in cols for b in cols) <= 24
        if light and similar:
            sentinel = (1, 254, 3)
            work = rgb.copy()
            for c in opaque_corners:
                if work.getpixel(c) != sentinel:
                    ImageDraw.floodfill(work, c, sentinel, thresh=22)
            px_w, px_a = work.load(), alpha.load()
            for y in range(h):
                for x in range(w):
                    if px_w[x, y] == sentinel:
                        px_a[x, y] = 0
            img.putalpha(alpha)
    bbox = img.getchannel("A").point(lambda v: 255 if v > 12 else 0).getbbox()
    if bbox:
        img = img.crop(bbox)
    w, h = img.size
    side = max(w, h)
    pad = round(side * 0.04)
    canvas = Image.new("RGBA", (side + 2 * pad, side + 2 * pad), (0, 0, 0, 0))
    canvas.paste(img, (pad + (side - w) // 2, pad + (side - h) // 2), img)
    if canvas.width > MAX_W:
        canvas = canvas.resize((MAX_W, MAX_W), Image.LANCZOS)
    return canvas


def save(pid: str, img) -> dict:
    from PIL import Image

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    THUMB_DIR.mkdir(parents=True, exist_ok=True)
    f, t = OUT_DIR / f"{pid}.png", THUMB_DIR / f"{pid}.png"
    img.save(f, optimize=True)
    th = img.copy()
    if th.width > THUMB_W:
        th = th.resize((THUMB_W, THUMB_W), Image.LANCZOS)
    th.save(t, optimize=True)
    return {"file": f"images/products/{pid}.png", "thumb": f"images/products/thumb/{pid}.png", "bytes": f.stat().st_size, "width": img.width}


# ---------------------------------------------------------------- 출처별
def from_pdf(url: str, page: int, xref: int | None = None, clip: list | None = None):
    import pymupdf
    from PIL import Image

    doc = pymupdf.open(cached_pdf(url))
    pg = doc[page - 1]
    if clip:
        pix = pg.get_pixmap(matrix=pymupdf.Matrix(2, 2), clip=pymupdf.Rect(*clip), alpha=False)
        return Image.open(io.BytesIO(pix.tobytes("png")))
    info = next((x for x in pg.get_images(full=True) if x[0] == xref), None)
    if not info:
        raise RuntimeError(f"{page}쪽에 xref {xref} 없음 (카탈로그 판이 바뀌었나?)")
    pix = pymupdf.Pixmap(doc, xref)
    if info[1]:
        pix = pymupdf.Pixmap(pix, pymupdf.Pixmap(doc, info[1]))
    if pix.n - pix.alpha > 3:
        pix = pymupdf.Pixmap(pymupdf.csRGB, pix)
    return Image.open(io.BytesIO(pix.tobytes("png")))


def auto_pdf(url: str):
    """1~2쪽에서 쪽 전체 배경이 아닌 가장 그럴듯한 사진 (soft mask 우선, 넓이 순)."""
    import pymupdf

    doc = pymupdf.open(cached_pdf(url))
    best = None
    for pno in range(min(2, doc.page_count)):
        pg = doc[pno]
        parea = pg.rect.width * pg.rect.height
        for x in pg.get_images(full=True):
            xref, smask, w, h = x[0], x[1], x[2], x[3]
            if min(w, h) < 200 or max(w, h) / min(w, h) > 3:
                continue
            rects = pg.get_image_rects(xref)
            if not rects:
                continue
            share = rects[0].width * rects[0].height / parea
            if share > 0.6 or share < 0.03:
                continue
            score = (1 if smask else 0, w * h)
            if not best or score > best[0]:
                best = (score, pno + 1, xref)
    if not best:
        raise RuntimeError("1~2쪽에 쓸 만한 사진 없음")
    return from_pdf(url, best[1], best[2]), best[1], best[2]


def from_page(url: str):
    from PIL import Image

    if not re.match(r"^https://www\.ls-electric\.com/ko/product/(view|category)/", url):
        raise RuntimeError("공식 국문 제품·분류 페이지 아님")
    page = get(url)[0].decode("utf8", "replace")
    m = re.search(r'id="hd_entity"[^>]*value="([^"]*)"', page) or re.search(r'value="([^"]*)"[^>]*id="hd_entity"', page)
    if not m:
        raise RuntimeError("#hd_entity 없음")
    ent = json.loads(html.unescape(m.group(1)))
    src = ent.get("p_image") or ent.get("p_thumb") or ent.get("c_image") or ent.get("c_thumb")
    if not src:
        raise RuntimeError("페이지에 대표 이미지 없음")
    img_url = urllib.parse.urljoin("https://www.ls-electric.com/", urllib.parse.quote(src, safe="/:()%"))
    buf, ctype = get(img_url)
    if not ctype.startswith("image/") or len(buf) < 500:
        raise RuntimeError(f"이미지 아님 ({ctype}, {len(buf)}B)")
    return Image.open(io.BytesIO(buf)), img_url


# ---------------------------------------------------------------- 점검
def audit(products, index, sources) -> dict:
    ids = {p["id"] for p in products}
    by_hash: dict[str, list[str]] = {}
    missing_file, small = [], []
    for pid, v in index.items():
        if pid not in ids:
            continue
        f = PUB / v["file"]
        if not f.exists() or not (PUB / v["thumb"]).exists():
            missing_file.append(pid)
            continue
        by_hash.setdefault(hashlib.md5(f.read_bytes()).hexdigest(), []).append(pid)
        if (v.get("width") or 0) < SMALL_W:
            small.append(f"{pid}({v.get('width')}px)")
    no_photo = [p["id"] for p in products if p["id"] not in index]
    dups = [g for g in by_hash.values() if len(g) > 1]
    print(f"[audit] 제품 {len(ids)} · 사진 {sum(1 for k in index if k in ids)} · 사진 없음 {len(no_photo)}")
    for pid in no_photo:
        why = sources.get(pid, {}).get("none")
        print(f"  사진 없음 {pid}" + (f" — {why}" if why else " — 지정표·자동 수집 대상"))
    print(f"[audit] 같은 파일을 쓰는 묶음 {len(dups)}: " + "; ".join(",".join(g) for g in dups))
    print(f"[audit] {SMALL_W}px 미만 {len(small)}: " + ", ".join(small))
    print(f"[audit] 파일 누락 {len(missing_file)}: " + ", ".join(missing_file))
    return {"noPhoto": no_photo, "dups": dups, "small": small, "missingFile": missing_file}


def catalog_title(docs: dict, pid: str, url: str) -> str:
    for d in docs.get(pid, {}).get("docs", []):
        if d.get("url") == url:
            return d["title"]
    for entry in docs.values():
        for d in entry.get("docs", []):
            if d.get("url") == url:
                return d["title"]
    name = urllib.parse.unquote(url.rsplit("/", 1)[-1]).rsplit(".", 1)[0]
    return name.replace("_", " ")


def main() -> int:
    products = json.loads((DATA / "products.json").read_text(encoding="utf8"))
    index = json.loads(INDEX.read_text(encoding="utf8"))
    docs = json.loads((DATA / "docs.json").read_text(encoding="utf8")).get("products", {})
    sources = {k: v for k, v in json.loads(SOURCES.read_text(encoding="utf8")).items() if not k.startswith("_")}
    if AUDIT:
        audit(products, index, sources)
        return 0

    def stale(pid: str) -> bool:
        s, cur = sources.get(pid), index.get(pid)
        if not s or "none" in s:
            return False
        return not cur or cur.get("catalogUrl") != s["pdf"] or cur.get("page") != s["page"]

    targets = [p for p in products if (only is None or p["id"] in only)
               and (FORCE or p["id"] not in index or stale(p["id"]))
               and "none" not in sources.get(p["id"], {})]
    print(f"[img] 대상 {len(targets)}개" + (" (dry-run)" if DRY else ""))
    changed = 0
    failed: list[str] = []
    done: list[dict] = []
    for p in targets:
        pid, s = p["id"], sources.get(p["id"])
        try:
            if DRY:
                print(f"  {pid} {p['name']} ← {'지정표' if s else p['url']}")
                continue
            entry: dict
            if s:
                img = from_pdf(s["pdf"], s["page"], s.get("xref"), s.get("clip"))
                entry = {"sourceUrl": s["pdf"], "origin": "catalog", "catalogUrl": s["pdf"],
                         "catalogTitle": s.get("title") or catalog_title(docs, pid, s["pdf"]), "page": s["page"]}
                how = f"지정표 {s['page']}쪽"
            else:
                try:
                    img, src = from_page(p["url"])
                    entry, how = {"sourceUrl": src, "origin": "product-page"}, "제품 페이지"
                except Exception as e1:
                    pdf = p["url"] if p["url"].lower().endswith(".pdf") else next(
                        (d["url"] for d in docs.get(pid, {}).get("docs", []) if d["type"] == "catalog"), None)
                    if not pdf:
                        raise RuntimeError(f"제품 페이지 실패({e1}), 카탈로그 없음")
                    img, page, xref = auto_pdf(pdf)
                    entry = {"sourceUrl": pdf, "origin": "catalog", "catalogUrl": pdf,
                             "catalogTitle": catalog_title(docs, pid, pdf), "page": page}
                    how = f"[검토] 카탈로그 자동 {page}쪽 xref {xref}"
            files = save(pid, normalize(img))
            index[pid] = {**files, **entry}
            changed += 1
            done.append({"id": pid, "name": p["name"], "how": how, "review": how.startswith("[검토]")})
            print(f"  {pid} {p['name']} ← {how} ({files['width']}px, {files['bytes'] // 1024}KB)")
        except Exception as e:  # 한 제품 실패가 전체를 멈추지 않게
            print(f"  {pid} {p['name']} 실패: {e}")
            failed.append(pid)
    if changed and not DRY:
        key_order = ["file", "thumb", "sourceUrl", "bytes", "width", "origin", "catalogUrl", "catalogTitle", "page"]
        out = {k: {f: index[k][f] for f in key_order if f in index[k]} for k in index}
        tmp = INDEX.with_suffix(".json.tmp")
        tmp.write_text(json.dumps(out, ensure_ascii=False, indent=2) + "\n", encoding="utf8")
        tmp.replace(INDEX)
    if not DRY:
        (ROOT / ".cache" / "monthly").mkdir(parents=True, exist_ok=True)
        (ROOT / ".cache" / "monthly" / "photos.json").write_text(json.dumps(
            {"added": done, "failed": [{"id": f, "name": next(p["name"] for p in products if p["id"] == f)} for f in failed]},
            ensure_ascii=False, indent=2), encoding="utf8")
    if RECORD and failed and not DRY:
        raw = json.loads(SOURCES.read_text(encoding="utf8"))
        today = time.strftime("%Y-%m-%d")
        for pid in failed:
            if pid not in index and pid not in raw:
                raw[pid] = {"none": f"자동 수집 실패 ({today}) — 확인 필요: 제품 페이지·카탈로그에서 사진을 찾아 pdf·page·xref 로 바꿀 것"}
                sources[pid] = raw[pid]
        SOURCES.write_text(json.dumps(raw, ensure_ascii=False, indent=2) + "\n", encoding="utf8")
    print(f"[img] 바뀐 사진 {changed}개" + (f", 실패 {len(failed)}개: {', '.join(failed)}" if failed else ""))
    audit(products, index, sources)
    return 0


if __name__ == "__main__":
    sys.exit(main())
