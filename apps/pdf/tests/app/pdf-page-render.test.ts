// SPDX-License-Identifier: Apache-2.0
import '../engine/helpers/pdfium';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, within } from '@testing-library/dom';
import { flushSync, mount, unmount } from 'svelte';
import PageStage from '@/app/components/stage/PageStage.svelte';
import { documentStore } from '@/app/stores/documentStore';
import { viewStore } from '@/app/stores/viewStore';
import { initI18n } from '@/app/i18n.svelte';
import { makeFixture } from '../engine/helpers/fixtures';
import { insertBlankPage } from '@/engine/pdfium/pages';

let component: ReturnType<typeof mount>;
const paint = vi.fn<(image: ImageData, x: number, y: number) => void>();
beforeEach(async () => {
  await initI18n();
  await documentStore
    .getState()
    .openBytes({ name: 'render.pdf', bytes: await makeFixture('rect') });
  insertBlankPage(documentStore.getState().doc!, 1, { width: 595, height: 842 });
  documentStore.getState().refreshPages();
  viewStore.setState({
    zoom: 0.5,
    zoomMode: 'custom',
    facing: false,
    readingKey: null,
    currentPage: 0,
    scrollTarget: null,
    tool: 'hand',
    tab: 'home',
  });
  vi.stubGlobal('matchMedia', () => new EventTarget());
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  // jsdom has no canvas; record the real PDFium pixels delivered to its drawing surface.
  vi.stubGlobal(
    'ImageData',
    class {
      constructor(
        public data: Uint8ClampedArray,
        public width: number,
        public height: number,
      ) {}
    },
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    putImageData: paint,
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(900);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(150);
  vi.useFakeTimers();
});
afterEach(async () => {
  await unmount(component);
  await vi.runOnlyPendingTimersAsync();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  paint.mockClear();
  document.body.replaceChildren();
  documentStore.getState().close();
});

it('PDF stage wheel zoom keeps the old bitmap until repaint and releases offscreen canvases', async () => {
  const target = document.body.appendChild(document.createElement('div'));
  component = flushSync(() => mount(PageStage, { target }));
  const view = within(target);
  const stage = view.getByTestId('page-stage');
  const page = view.getByTestId('page-0');
  const canvas = page.querySelector('canvas')!;
  stage.focus();
  expect(stage).toHaveFocus();
  await vi.advanceTimersByTimeAsync(20);
  flushSync();
  expect(canvas.width).toBe(298);
  expect(canvas.height).toBe(421);
  const image = paint.mock.calls.at(-1)![0];
  const red = (370 * image.width + 75) * 4;
  expect([...image.data.slice(red, red + 4)]).toEqual([255, 0, 0, 255]);
  expect(page.querySelector('.loading')).toBeNull();
  const paints = paint.mock.calls.length;

  expect(fireEvent.wheel(stage, { deltaY: -1 })).toBe(true);
  expect(viewStore.getState().zoom).toBe(0.5);
  expect(fireEvent.wheel(stage, { deltaY: -1, ctrlKey: true })).toBe(false);
  flushSync();
  const zoom = viewStore.getState().zoom;
  expect(zoom).toBeGreaterThan(0.5);
  expect(page.style.width).toBe(`${Math.round(595 * zoom)}px`);
  await vi.advanceTimersByTimeAsync(119);
  expect(paint.mock.calls.length).toBe(paints);
  expect(canvas.width).toBe(298);
  await vi.advanceTimersByTimeAsync(20);
  flushSync();
  expect(canvas.width).toBe(Math.round(595 * zoom));

  fireEvent.wheel(stage, { deltaY: -1, metaKey: true });
  flushSync();
  stage.scrollTop = 1000;
  flushSync(() => fireEvent.scroll(stage));
  expect(canvas.width).toBe(0);
  expect(canvas.height).toBe(0);
  await vi.advanceTimersByTimeAsync(150);
  expect(canvas.width).toBe(0);
  stage.scrollTop = 0;
  flushSync(() => fireEvent.scroll(stage));
  // the frame went with the picture; this is a new one
  const back = view.getByTestId('page-0');
  expect(back.querySelector('.loading')).not.toBeNull();
  await vi.advanceTimersByTimeAsync(20);
  flushSync();
  expect(back.querySelector('canvas')!.width).toBe(Math.round(595 * viewStore.getState().zoom));
  expect(back.querySelector('.loading')).toBeNull();
});
