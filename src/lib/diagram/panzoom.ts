/**
 * 계통도 줌/패닝 엔진 (프레임워크 독립).
 *
 * 구조: viewport(overflow:auto) > sizer(크기만 가짐) > inner(transform: translate+scale)
 *  - 패닝 = viewport 의 네이티브 스크롤 → 포커스 이동·scrollIntoView·터치 관성 스크롤이 그대로 동작
 *  - 줌   = inner 의 transform 과 sizer 크기만 바꾼다 (React 렌더 없음)
 *  - 마우스 드래그로 패닝(이동량 > 4px)한 경우 뒤따르는 click 은 버린다 → 노드 선택으로 처리되지 않음
 *  - 휠 = 확대·축소(커서 기준), 두 손가락 핀치 = 확대·축소(중점 기준)
 */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ViewInfo extends Rect {
  scale: number;
}

export interface PanZoomOptions {
  width: number;
  height: number;
  /** 콘텐츠 둘레 여백 (화면 px) */
  pad?: number;
  maxScale?: number;
  /**
   * 도면 시트 틀 (E5 P0) — 계통도 둘레를 감싸는 요소. 화면 px 기준 안쪽 여백 pad, 시트 아래 여백 bottom
   * (범례 카드가 그림 아래를 가리지 않게). 배율과 무관하게 테두리·그림자가 1px 그대로 보이도록 inner 밖에 두고 위치만 맞춘다.
   */
  frame?: { el: HTMLElement; pad: number; bottom: number };
  onView: (v: ViewInfo) => void;
}

const DRAG_THRESHOLD = 4;
let pzSeq = 0;
/** --label-k·--inv-k 를 읽는 요소 (DiagramCanvas.css·viz.css·plan.css) */
const VAR_TARGETS = '.dband__label, .dnode__title, .dnode__badge .cov-badge__icon, .mplan, .dmarket__chips';

/** --label-k: 0.8/배율 (1~3.5). 배율 0.8 이상은 1 고정, 그 아래는 약 3% 단계로 끊어 같은 값이면 다시 쓰지 않게 */
export function labelK(scale: number): string {
  const raw = Math.max(1, Math.min(3.5, 0.8 / scale));
  if (raw <= 1) return '1';
  // 로그 눈금 3% 단계
  const step = Math.log(1.03);
  return Math.min(3.5, Math.max(1, Math.exp(Math.round(Math.log(raw) / step) * step))).toFixed(3);
}

/** --inv-k: 1/배율 (0.25~4), 0.05 단위 */
export function invK(scale: number): string {
  const raw = Math.max(0.25, Math.min(4, 1 / scale));
  return String(Math.round(raw * 20) / 20);
}

export class PanZoom {
  scale = 1;
  private ox = 0;
  private oy = 0;
  private readonly pad: number;
  private readonly maxScale: number;
  private raf = 0;
  /** 드래그 상태: 시작점(x,y)은 임계 판정용, 직전 위치(lx,ly)는 증분 이동용 — 드래그 중 휠 줌이 섞여도 튀지 않게 */
  private drag: { x: number; y: number; lx: number; ly: number; active: boolean; id: number } | null = null;
  private suppressClick = false;
  private pinch: { dist: number; scale: number; mx: number; my: number } | null = null;
  private ro?: ResizeObserver;
  private lastSize = { w: 0, h: 0 };
  /** 오른쪽·아래 덮개(비교 바·하단 시트 등) 몫의 추가 스크롤 여백 — 끝자락 타일도 덮개 위로 올릴 수 있게 */
  private inset = { r: 0, b: 0 };
  private readonly cleanups: (() => void)[] = [];
  /**
   * viewport 크기 캐시 (성능 2026-12-03) — 스타일을 쓴 뒤 clientWidth 를 읽으면 강제 레이아웃이 생긴다.
   * 공개 메서드 시작(아직 아무것도 쓰기 전)에 한 번 재고, 그 안에서는 이 값을 쓴다.
   */
  private size = { w: 1, h: 1 };
  /** 휠 줌 누적 — 이벤트마다 그리지 않고 한 프레임에 한 번 (휠 이벤트가 프레임보다 잦음) */
  private wheel: { f: number; cx: number; cy: number } | null = null;
  private wheelRaf = 0;
  /** 마지막으로 쓴 CSS 변수 값 — 같으면 다시 쓰지 않음 (상속 변수를 바꾸면 계통도 안 요소 ~1700개 스타일을 다시 계산) */
  private lastVars = { labelK: '', invK: '', sheetLeft: '' };
  /**
   * --label-k·--inv-k 를 쓰는 요소에만 거는 스타일 규칙 (성능 2026-12-03). 상속 변수를 .diagram__inner 에 쓰면
   * 안쪽 요소 ~1700개 스타일을 매번 다시 계산했다(4x 스로틀 휠 한 번 270 ms). 이 규칙만 바꾸면 해당 요소만 다시 계산.
   * 새로 이 변수를 쓰는 요소는 VAR_TARGETS 에 선택자를 더할 것.
   */
  private varRule?: CSSStyleRule;
  private varStyle?: HTMLStyleElement;

  constructor(
    private readonly vp: HTMLElement,
    private readonly sizer: HTMLElement,
    private readonly inner: HTMLElement,
    private readonly opts: PanZoomOptions,
  ) {
    this.pad = opts.pad ?? 32;
    this.maxScale = opts.maxScale ?? 2;
    this.lastSize = { w: vp.clientWidth, h: vp.clientHeight };
    this.measure();
    this.setupVarRule();
    this.listen(vp, 'wheel', this.onWheel as EventListener, { passive: false });
    this.listen(vp, 'pointerdown', this.onPointerDown as EventListener);
    this.listen(window, 'pointermove', this.onPointerMove as EventListener);
    this.listen(window, 'pointerup', this.onPointerUp as EventListener);
    this.listen(window, 'pointercancel', this.onPointerUp as EventListener);
    this.listen(vp, 'click', this.onClickCapture as EventListener, { capture: true });
    this.listen(vp, 'touchstart', this.onTouchStart as EventListener, { passive: false });
    this.listen(vp, 'touchmove', this.onTouchMove as EventListener, { passive: false });
    this.listen(vp, 'touchend', this.onTouchEnd as EventListener);
    this.listen(vp, 'touchcancel', this.onTouchEnd as EventListener);
    this.listen(vp, 'scroll', this.onScroll, { passive: true });
    if (typeof ResizeObserver !== 'undefined') {
      this.ro = new ResizeObserver(this.onResize);
      this.ro.observe(vp);
    }
    this.apply(1);
  }

  destroy() {
    this.cleanups.forEach((c) => c());
    this.ro?.disconnect();
    cancelAnimationFrame(this.raf);
    cancelAnimationFrame(this.wheelRaf);
    this.varStyle?.remove();
  }

  private setupVarRule() {
    if (typeof document === 'undefined') return;
    try {
      const id = `pz${++pzSeq}`;
      this.inner.dataset.pz = id;
      const el = document.createElement('style');
      el.dataset.panzoom = id;
      document.head.appendChild(el);
      const sheet = el.sheet;
      if (!sheet) return el.remove();
      sheet.insertRule(`[data-pz='${id}'] :is(${VAR_TARGETS}) {}`, 0);
      this.varStyle = el;
      this.varRule = sheet.cssRules[0] as CSSStyleRule;
    } catch {
      this.varRule = undefined; // 못 쓰면 예전처럼 inner 에 씀
    }
  }

  private setVar(name: string, v: string) {
    if (this.varRule) this.varRule.style.setProperty(name, v);
    else this.inner.style.setProperty(name, v);
  }

  /** viewport 크기를 다시 잼 — 스타일을 쓰기 전(레이아웃이 깨끗할 때)에만 부른다 */
  private measure() {
    this.size = { w: this.vp.clientWidth || 1, h: this.vp.clientHeight || 1 };
  }

  private listen(
    target: EventTarget,
    type: string,
    fn: EventListener,
    options?: AddEventListenerOptions,
  ) {
    target.addEventListener(type, fn, options);
    this.cleanups.push(() => target.removeEventListener(type, fn, options));
  }

  private get vw() {
    return this.size.w;
  }

  private get vh() {
    return this.size.h;
  }

  /** 전체가 들어오는 배율의 80% 까지 축소 허용 */
  minScale() {
    this.measure();
    const fit = Math.min((this.vw - 2 * this.pad) / this.opts.width, (this.vh - 2 * this.pad) / this.opts.height);
    return Math.max(0.05, Math.min(fit * 0.8, 0.5));
  }

  private clamp(s: number) {
    return Math.min(this.maxScale, Math.max(this.minScale(), s));
  }

  /** 배율 적용 (스크롤 위치는 호출자가 맞춘다) */
  private apply(s: number) {
    this.scale = this.clamp(s);
    const cw = this.opts.width * this.scale;
    const ch = this.opts.height * this.scale;
    // 시트 아래 여백: 시트 안쪽 여백 + 시트 아래 여백이 기본 여백(pad)보다 큰 만큼 아래에 더 둔다
    const f = this.opts.frame;
    const extraB = f ? Math.max(0, f.pad + f.bottom - this.pad) : 0;
    const sw = Math.max(this.vw, cw + 2 * this.pad + this.inset.r);
    const sh = Math.max(this.vh, ch + 2 * this.pad + extraB + this.inset.b);
    // 그림이 화면보다 좁으면 가운데 (E2 P1)
    this.ox = (sw - this.inset.r - cw) / 2;
    this.oy = (sh - this.inset.b - extraB - ch) / 2;
    this.sizer.style.width = `${sw}px`;
    this.sizer.style.height = `${sh}px`;
    this.inner.style.transform = `translate(${this.ox}px, ${this.oy}px) scale(${this.scale})`;
    if (f) {
      const st = f.el.style;
      st.left = `${this.ox - f.pad}px`;
      st.top = `${this.oy - f.pad}px`;
      st.width = `${cw + 2 * f.pad}px`;
      st.height = `${ch + 2 * f.pad}px`;
      // 시트가 화면 안에 다 들어가면(가운데 정렬) 범례를 시트 왼쪽에 맞추도록 화면 기준 시트 왼쪽을 알림
      const fits = cw + 2 * f.pad <= this.vw;
      // 바뀔 때만 쓴다 — viewport 밖(부모) style 을 바꾸면 보이는 영역 캐시(MutationObserver)가 매번 다시 잼
      const sl = fits ? `${Math.round(Math.max(0, this.ox - f.pad))}px` : '0px';
      if (sl !== this.lastVars.sheetLeft) {
        this.lastVars.sheetLeft = sl;
        this.vp.parentElement?.style.setProperty('--sheet-left', sl);
      }
    }
    // 많이 축소했을 때 밴드 라벨이 읽히도록 글자 배율 보정 (배율 0.8 이상이면 늘 1)
    const lk = labelK(this.scale);
    if (lk !== this.lastVars.labelK) {
      this.lastVars.labelK = lk;
      this.setVar('--label-k', lk);
    }
    // 배율 역수 — 화면에서 늘 같은 크기로 보여야 하는 표시(시장 신호 배지)용, 0.05 단위
    const ik = invK(this.scale);
    if (ik !== this.lastVars.invK) {
      this.lastVars.invK = ik;
      this.setVar('--inv-k', ik);
    }
  }

  /** 현재 보이는 영역 (diagram 좌표) */
  view(): ViewInfo {
    const s = this.scale;
    return {
      scale: s,
      x: (this.vp.scrollLeft - this.ox) / s,
      y: (this.vp.scrollTop - this.oy) / s,
      w: this.vw / s,
      h: this.vh / s,
    };
  }

  private publish = () => {
    this.raf = 0;
    this.opts.onView(this.view());
  };

  private schedule() {
    if (!this.raf) this.raf = requestAnimationFrame(this.publish);
  }

  /** 화면 지점(px, py: viewport 기준)을 고정한 채 배율 변경 */
  zoomAt(s: number, px: number, py: number) {
    this.measure();
    const dx = (this.vp.scrollLeft + px - this.ox) / this.scale;
    const dy = (this.vp.scrollTop + py - this.oy) / this.scale;
    this.apply(s);
    this.vp.scrollLeft = this.ox + dx * this.scale - px;
    this.vp.scrollTop = this.oy + dy * this.scale - py;
    this.opts.onView(this.view());
  }

  zoomBy(f: number) {
    this.zoomAt(this.scale * f, this.vw / 2, this.vh / 2);
  }

  /** 배율을 정해서 (화면 가운데 기준) — 상단 % 입력 (2026-12-08) */
  zoomTo(s: number) {
    this.zoomAt(s, this.vw / 2, this.vh / 2);
  }

  /** diagram 좌표 (x, y) 를 화면 가운데로 */
  centerOn(x: number, y: number, s?: number) {
    this.measure();
    if (s !== undefined) this.apply(s);
    this.vp.scrollLeft = this.ox + x * this.scale - this.vw / 2;
    this.vp.scrollTop = this.oy + y * this.scale - this.vh / 2;
    this.opts.onView(this.view());
  }

  /** diagram 좌표 (x, y) 를 viewport 안의 화면 지점 (px, py) 에 (s 를 주면 그 배율로) */
  placeAt(x: number, y: number, px: number, py: number, s?: number) {
    this.measure();
    if (s !== undefined) this.apply(s);
    this.vp.scrollLeft = this.ox + x * this.scale - px;
    this.vp.scrollTop = this.oy + y * this.scale - py;
    this.opts.onView(this.view());
  }

  /** 오른쪽·아래 덮개 크기(화면 px)만큼 스크롤 여백을 더한다. 지금 보이는 위치는 유지 */
  setInsets(r: number, b: number) {
    r = Math.max(0, Math.round(r));
    b = Math.max(0, Math.round(b));
    if (r === this.inset.r && b === this.inset.b) return;
    this.measure();
    const v = this.view();
    this.inset = { r, b };
    this.apply(this.scale);
    this.vp.scrollLeft = this.ox + v.x * this.scale;
    this.vp.scrollTop = this.oy + v.y * this.scale;
  }

  /** 저장해 둔 보기(view())를 그대로 복원 — 뒤로가기 시 위치 복원용 */
  restore(v: ViewInfo) {
    this.measure();
    this.apply(v.scale);
    this.vp.scrollLeft = this.ox + v.x * this.scale;
    this.vp.scrollTop = this.oy + v.y * this.scale;
    this.opts.onView(this.view());
  }

  /** diagram 영역을 viewport 기준 화면 좌표(px, 클라이언트 영역 왼쪽 위 = 0)로 */
  toScreen(r: Rect): Rect {
    const s = this.scale;
    return {
      x: this.ox + r.x * s - this.vp.scrollLeft,
      y: this.oy + r.y * s - this.vp.scrollTop,
      w: r.w * s,
      h: r.h * s,
    };
  }

  /** 영역이 화면에 꽉 차게 (maxScale 이하) */
  fitRect(r: Rect, maxScale = 1, margin = 16) {
    this.measure();
    const s = Math.min((this.vw - 2 * margin) / r.w, (this.vh - 2 * margin) / r.h, maxScale);
    this.centerOn(r.x + r.w / 2, r.y + r.h / 2, s);
  }

  /** 전체 보기 — 아래 범례 카드(약 56px)에 가리지 않게 아래 여백을 더 둔다 (디자이너 3라운드 E2·E5) */
  fitAll(bottomReserve = 64) {
    this.measure();
    const m = 16;
    const W = this.opts.width;
    const H = this.opts.height;
    const s = Math.min((this.vw - 2 * m) / W, (this.vh - 2 * m - bottomReserve) / H, 1);
    this.centerOn(W / 2, H / 2 + bottomReserve / 2 / s, s);
  }

  /** 폭 맞춤 배율 — 계통도 폭(+ 양옆 여백 pad)이 화면 폭에 맞는 배율 (maxScale 이하) */
  fitWidthScale(maxScale = 1) {
    this.measure();
    return Math.min((this.vw - 2 * this.pad) / this.opts.width, maxScale);
  }

  /** 폭 맞춤: 계통도 폭을 화면 폭에 맞추고 세로는 위쪽부터 (E2 P0) */
  fitWidth(maxScale = 1) {
    this.apply(this.fitWidthScale(maxScale));
    this.vp.scrollLeft = this.ox + (this.opts.width * this.scale) / 2 - this.vw / 2;
    this.vp.scrollTop = 0;
    this.opts.onView(this.view());
  }

  /** 영역이 지금 화면 안에 다 보이는지 */
  isVisible(r: Rect) {
    const v = this.view();
    return r.x >= v.x && r.y >= v.y && r.x + r.w <= v.x + v.w && r.y + r.h <= v.y + v.h;
  }

  // ── 이벤트 ─────────────────────────────────────────────
  private onScroll = () => this.schedule();

  private onResize = () => {
    const w = this.vp.clientWidth;
    const h = this.vp.clientHeight;
    this.size = { w: w || 1, h: h || 1 };
    if (w === this.lastSize.w && h === this.lastSize.h) return;
    // 왼쪽 위를 고정한다 — 상세 패널이 열리고 닫혀 폭이 바뀔 때 가운데 기준으로 다시 맞추면
    // 내용이 한 번 튀고, 이어서 선택 기기로 이동해 화면이 두 번 흔들림 (2026-11-19 사용자)
    const v = this.view();
    this.lastSize = { w, h };
    this.centerOn(v.x + w / this.scale / 2, v.y + h / this.scale / 2, this.scale);
  };

  /**
   * Ctrl+휠(핀치) = 커서 기준 확대·축소. 이벤트마다 그리면 한 프레임에 여러 번 레이아웃·스타일 계산이 생겨(4x 스로틀 9fps)
   * 배율만 곱해 두고 다음 프레임에 한 번 적용한다 (성능 2026-12-03).
   */
  private onWheel = (e: WheelEvent) => {
    // 2026-12-08 사용자: 휠은 상하 이동(브라우저 기본 스크롤, Shift+휠 = 좌우), 확대·축소는 상단 % 조정으로.
    // Ctrl+휠·트랙패드 핀치(ctrlKey)만 확대·축소로 남긴다 (브라우저 전체 확대를 막으려고)
    if (!e.ctrlKey) return;
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? this.vh : 1;
    const k = 0.01;
    const f = Math.exp(-e.deltaY * unit * k);
    if (this.wheel) {
      this.wheel.f *= f;
      this.wheel.cx = e.clientX;
      this.wheel.cy = e.clientY;
    } else this.wheel = { f, cx: e.clientX, cy: e.clientY };
    if (typeof requestAnimationFrame === 'undefined') this.flushWheel();
    else if (!this.wheelRaf) this.wheelRaf = requestAnimationFrame(this.flushWheel);
  };

  private flushWheel = () => {
    this.wheelRaf = 0;
    const w = this.wheel;
    this.wheel = null;
    if (!w) return;
    const rect = this.vp.getBoundingClientRect();
    this.zoomAt(this.scale * w.f, w.cx - rect.left, w.cy - rect.top);
  };

  private onPointerDown = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    // 네이티브 스크롤바를 잡은 경우는 브라우저에 맡긴다 (커스텀 드래그와 겹치지 않게)
    if (e.target === this.vp && (e.offsetX >= this.vp.clientWidth || e.offsetY >= this.vp.clientHeight)) return;
    this.drag = { x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, active: false, id: e.pointerId };
  };

  private onPointerMove = (e: PointerEvent) => {
    const d = this.drag;
    if (!d || e.pointerId !== d.id) return;
    const mx = e.clientX - d.x;
    const my = e.clientY - d.y;
    if (!d.active) {
      if (Math.hypot(mx, my) <= DRAG_THRESHOLD) return;
      d.active = true;
      this.vp.classList.add('is-panning');
    }
    e.preventDefault();
    this.vp.scrollLeft -= e.clientX - d.lx;
    this.vp.scrollTop -= e.clientY - d.ly;
    d.lx = e.clientX;
    d.ly = e.clientY;
  };

  private onPointerUp = (e: PointerEvent) => {
    const d = this.drag;
    if (!d || e.pointerId !== d.id) return;
    this.drag = null;
    if (d.active) {
      this.vp.classList.remove('is-panning');
      this.suppressClick = true;
      setTimeout(() => {
        this.suppressClick = false;
      }, 0);
    }
  };

  private onClickCapture = (e: MouseEvent) => {
    if (!this.suppressClick) return;
    e.stopPropagation();
    e.preventDefault();
    this.suppressClick = false;
  };

  private static dist(t: TouchList) {
    return Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  }

  private onTouchStart = (e: TouchEvent) => {
    if (e.touches.length === 2) {
      const [a, b] = [e.touches[0], e.touches[1]];
      this.pinch = { dist: PanZoom.dist(e.touches), scale: this.scale, mx: (a.clientX + b.clientX) / 2, my: (a.clientY + b.clientY) / 2 };
    }
  };

  private onTouchMove = (e: TouchEvent) => {
    if (!this.pinch || e.touches.length !== 2) return;
    e.preventDefault();
    const rect = this.vp.getBoundingClientRect();
    const px = (e.touches[0].clientX + e.touches[1].clientX) / 2 - rect.left;
    const py = (e.touches[0].clientY + e.touches[1].clientY) / 2 - rect.top;
    this.zoomAt((this.pinch.scale * PanZoom.dist(e.touches)) / this.pinch.dist, px, py);
    // 두 손가락 중점이 움직이면 그만큼 패닝
    const mx = px + rect.left;
    const my = py + rect.top;
    this.vp.scrollLeft -= mx - this.pinch.mx;
    this.vp.scrollTop -= my - this.pinch.my;
    this.pinch.mx = mx;
    this.pinch.my = my;
  };

  private onTouchEnd = (e: TouchEvent) => {
    if (e.touches.length < 2) this.pinch = null;
  };
}
