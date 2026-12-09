/**
 * 아이패드 '상세' 레일 위치(--rail-top) 계산 — src/lib/ui/railTop.ts watchRailTop (코드 리뷰 2026-12-09)
 * DOM 이 바뀔 때마다 바로 재지 않고, 한 프레임에 한 번만 잰다. 계통도 영역이 나중에 생겨도 잡는다.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { watchRailTop } from '../../../src/lib/ui/railTop';

let frames: Map<number, FrameRequestCallback>;
let nextId = 1;
const cancelSpy = vi.fn();
const flush = () => {
  const cbs = [...frames.values()];
  frames.clear();
  cbs.forEach((cb) => cb(0));
};
const tick = () => new Promise((r) => setTimeout(r, 0)); // MutationObserver 콜백 기다림

const rect = (el: HTMLElement, top: number) => vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({ top, left: 0, right: 0, bottom: top, width: 0, height: 0, x: 0, y: top, toJSON: () => ({}) } as DOMRect);

let main: HTMLElement;
let rail: HTMLDivElement;
beforeEach(() => {
  frames = new Map();
  cancelSpy.mockClear();
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    const id = nextId++;
    frames.set(id, cb);
    return id;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => {
    cancelSpy(id);
    frames.delete(id);
  });
  document.body.innerHTML = '<main id="main"><div class="wrap"></div></main>';
  main = document.getElementById('main')!;
  rail = document.createElement('div');
  document.body.appendChild(rail);
  rect(rail, 20);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const addViewport = (top: number) => {
  const vp = document.createElement('div');
  vp.id = 'diagram-viewport';
  main.querySelector('.wrap')!.appendChild(vp);
  return rect(vp, top);
};

describe('watchRailTop', () => {
  it('처음에는 바로 잼: 계통도 영역 위쪽 - 레일 위쪽', () => {
    addViewport(120);
    const stop = watchRailTop(rail);
    expect(rail.style.getPropertyValue('--rail-top')).toBe('100px');
    stop();
  });

  it('같은 프레임에 DOM 변경·창 크기 변경이 여러 번 와도 한 번만 잼', async () => {
    const spy = addViewport(120);
    const stop = watchRailTop(rail);
    const base = spy.mock.calls.length;
    for (let i = 0; i < 5; i++) main.appendChild(document.createElement('span'));
    window.dispatchEvent(new Event('resize'));
    window.dispatchEvent(new Event('resize'));
    await tick();
    expect(spy.mock.calls.length).toBe(base); // 아직 안 잼
    expect(frames.size).toBe(1);
    spy.mockReturnValue({ top: 150 } as DOMRect);
    flush();
    expect(spy.mock.calls.length).toBe(base + 1);
    expect(rail.style.getPropertyValue('--rail-top')).toBe('130px');
    stop();
  });

  it('계통도 영역이 나중에 생겨도 잡고, 없어지면 값을 지움', async () => {
    const stop = watchRailTop(rail);
    expect(rail.style.getPropertyValue('--rail-top')).toBe('');
    addViewport(80);
    await tick();
    flush();
    expect(rail.style.getPropertyValue('--rail-top')).toBe('60px');
    document.getElementById('diagram-viewport')!.remove();
    await tick();
    flush();
    expect(rail.style.getPropertyValue('--rail-top')).toBe('');
    stop();
  });

  it('레일이 계통도보다 아래면(0 이하) 값을 지움', () => {
    addViewport(10);
    const stop = watchRailTop(rail);
    expect(rail.style.getPropertyValue('--rail-top')).toBe('');
    stop();
  });

  it('멈추면 기다리던 프레임을 취소하고 더는 재지 않음', async () => {
    const spy = addViewport(120);
    const stop = watchRailTop(rail);
    main.appendChild(document.createElement('span'));
    await tick();
    expect(frames.size).toBe(1);
    stop();
    expect(cancelSpy).toHaveBeenCalled();
    expect(frames.size).toBe(0);
    const n = spy.mock.calls.length;
    main.appendChild(document.createElement('span'));
    window.dispatchEvent(new Event('resize'));
    await tick();
    flush();
    expect(spy.mock.calls.length).toBe(n);
  });

  it('ResizeObserver 가 없는 환경에서도 오류 없이 창 크기 변경으로 동작', () => {
    vi.stubGlobal('ResizeObserver', undefined);
    const spy = addViewport(120);
    const stop = watchRailTop(rail);
    spy.mockReturnValue({ top: 200 } as DOMRect);
    window.dispatchEvent(new Event('resize'));
    flush();
    expect(rail.style.getPropertyValue('--rail-top')).toBe('180px');
    stop();
  });
});
