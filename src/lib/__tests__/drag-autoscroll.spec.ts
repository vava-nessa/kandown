/**
 * @file Column auto-scroll while dragging (t91)
 * @description Speed zones (top / bottom 15 %, 1 to 10 task heights per
 * second, linear), the 1/3 s low-pass filter, and the hook that scrolls a
 * real list element frame by frame while a drag is active.
 *
 * @vitest-environment jsdom
 */

import { act, createElement as h, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { autoScrollTarget, lowPass } from '../drag-autoscroll';
import { useDragAutoScroll } from '../../components/useDragAutoScroll';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// list from y=100 to y=1100 (height 1000): zones 100..250 and 950..1100; task height 50
const speed = (y: number) => autoScrollTarget(y, 100, 1100, 50);

describe('autoScrollTarget', () => {
  it('is zero in the middle and outside the list', () => {
    expect(speed(600)).toBe(0);
    expect(speed(251)).toBe(0);
    expect(speed(949)).toBe(0);
    expect(speed(50)).toBe(0);
    expect(speed(1200)).toBe(0);
  });

  it('goes up from 1 task/s at the inner limit to 10 tasks/s at the top edge', () => {
    expect(speed(250)).toBeCloseTo(-50);
    expect(speed(175)).toBeCloseTo(-275);
    expect(speed(100)).toBeCloseTo(-500);
  });

  it('goes down the same way in the bottom zone', () => {
    expect(speed(950)).toBeCloseTo(50);
    expect(speed(1025)).toBeCloseTo(275);
    expect(speed(1100)).toBeCloseTo(500);
  });
});

describe('autoScrollTarget under the list ("+ Add task" row)', () => {
  it('keeps the full bottom speed below the list, inside the column', () => {
    expect(autoScrollTarget(1150, 100, 1100, 50, 1180)).toBeCloseTo(500);
    expect(autoScrollTarget(1180, 100, 1100, 50, 1180)).toBeCloseTo(500);
    expect(autoScrollTarget(1190, 100, 1100, 50, 1180)).toBe(0);
    expect(autoScrollTarget(1150, 100, 1100, 50)).toBe(0);
  });
});

describe('lowPass', () => {
  it('reaches 63 % of a step after 1/3 s', () => {
    expect(lowPass(0, 100, 1 / 3)).toBeCloseTo(100 * (1 - Math.exp(-1)));
  });

  it('gives the same result in many small steps as in one', () => {
    let v = 0;
    for (let i = 0; i < 20; i++) v = lowPass(v, 100, 0.01);
    expect(v).toBeCloseTo(lowPass(0, 100, 0.2));
  });
});

describe('useDragAutoScroll', () => {
  let host: HTMLDivElement;
  let root: Root;
  let frames: Array<(t: number) => void>;
  let now: number;
  let list: HTMLDivElement;

  function Harness({ active }: { active: boolean }) {
    const ref = useRef<HTMLDivElement>(null);
    useDragAutoScroll(ref, active);
    return h('div', { 'data-column-root': true }, h('div', { ref, 'data-list': true }), h('div', null, '+ Add task'));
  }

  const runFrames = (count: number, ms = 16) => {
    for (let i = 0; i < count; i++) {
      now += ms;
      const pending = frames;
      frames = [];
      pending.forEach(f => f(now));
    }
  };
  const dragOver = (x: number, y: number) => {
    const e = new Event('dragover', { bubbles: true }) as DragEvent;
    Object.assign(e, { clientX: x, clientY: y });
    document.dispatchEvent(e);
  };

  beforeEach(() => {
    frames = [];
    now = 0;
    vi.stubGlobal('requestAnimationFrame', (f: (t: number) => void) => { frames.push(f); return frames.length; });
    vi.stubGlobal('cancelAnimationFrame', () => { frames = []; });
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => root.render(h(Harness, { active: false })));
    list = host.querySelector('[data-list]') as HTMLDivElement;
    list.getBoundingClientRect = () => ({ top: 100, bottom: 1100, left: 0, right: 300, width: 300, height: 1000, x: 0, y: 100, toJSON() {} });
    Object.defineProperty(list, 'scrollHeight', { configurable: true, value: 5000 });
    Object.defineProperty(list, 'clientHeight', { configurable: true, value: 1000 });
    list.scrollTop = 2000;
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('scrolls down near the bottom edge, smoothly starting, and stops after the drag', () => {
    act(() => root.render(h(Harness, { active: true })));
    dragOver(150, 1100); // bottom edge: 10 task heights/s = 600 px/s with the 60 px fallback
    runFrames(1);
    const afterOne = list.scrollTop - 2000;
    runFrames(62); // about 1 s
    const afterSecond = list.scrollTop - 2000;
    expect(afterOne).toBeGreaterThan(0);
    expect(afterOne).toBeLessThan(5); // low-pass: slow start
    // 1 s of a 600 px/s target through a 1/3 s filter: 600 * (1 - tau * (1 - e^-3)) ~ 410 px
    expect(afterSecond).toBeGreaterThan(380);
    expect(afterSecond).toBeLessThan(440);
    act(() => root.render(h(Harness, { active: false })));
    const stopped = list.scrollTop;
    runFrames(10);
    expect(list.scrollTop).toBe(stopped);
  });

  it('scrolls up near the top edge and not at all in the middle', () => {
    act(() => root.render(h(Harness, { active: true })));
    dragOver(150, 600);
    runFrames(30);
    expect(list.scrollTop).toBe(2000);
    dragOver(150, 100);
    runFrames(30);
    expect(list.scrollTop).toBeLessThan(2000);
  });

  it('keeps scrolling while the pointer is over the "+ Add task" row under the list', () => {
    const column = host.querySelector('[data-column-root]') as HTMLElement;
    column.getBoundingClientRect = () => ({ top: 60, bottom: 1160, left: 0, right: 300, width: 300, height: 1100, x: 0, y: 60, toJSON() {} });
    act(() => root.render(h(Harness, { active: true })));
    dragOver(150, 1140);
    runFrames(62);
    expect(list.scrollTop - 2000).toBeGreaterThan(380);
  });

  it('ignores a pointer over another column', () => {
    act(() => root.render(h(Harness, { active: true })));
    dragOver(500, 1100);
    runFrames(30);
    expect(list.scrollTop).toBe(2000);
  });
});
