// SPDX-License-Identifier: Apache-2.0
import '../engine/helpers/pdfium';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/dom';
import { flushSync, mount, unmount } from 'svelte';
import { initI18n } from '@/app/i18n.svelte';
import { documentStore } from '@/app/stores/documentStore';
import { viewStore } from '@/app/stores/viewStore';
import { pageActions } from '@/app/document/pageActions';
import PagesPanel from '@/app/components/panels/PagesPanel.svelte';
import { makeFixture } from '../engine/helpers/fixtures';

const queue = vi.hoisted(() => ({
  enqueueRender: vi.fn((_key: string, _priority: number, run: () => unknown) =>
    Promise.resolve(run()),
  ),
  cancelRender: vi.fn(),
}));
vi.mock('@/app/render/renderQueue', () => ({
  ...queue,
  RenderCancelled: class RenderCancelled extends Error {},
}));
vi.mock('@/app/render/pageMirror', () => ({
  renderPageBitmap: async () => ({
    width: 120,
    height: 170,
    data: new Uint8ClampedArray(120 * 170 * 4),
  }),
}));

/** One observer per thumbnail; `report` plays the browser telling it where its node is. */
const observers: {
  node: Element;
  callback: IntersectionObserverCallback;
  options?: IntersectionObserverInit;
}[] = [];
class FakeObserver {
  constructor(
    private callback: IntersectionObserverCallback,
    private options?: IntersectionObserverInit,
  ) {}
  observe(node: Element) {
    observers.push({ node, callback: this.callback, options: this.options });
  }
  unobserve() {}
  disconnect() {}
}
function report(node: Element, isIntersecting: boolean) {
  for (const o of observers.filter((o) => o.node === node))
    o.callback([{ isIntersecting, target: node } as IntersectionObserverEntry], {} as never);
}

beforeAll(() => {
  initI18n();
  vi.stubGlobal('IntersectionObserver', FakeObserver);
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
});
const mounted: ReturnType<typeof mount>[] = [];
function setup() {
  const target = document.createElement('div');
  document.body.append(target);
  mounted.push(mount(PagesPanel, { target }));
  flushSync();
}

afterEach(async () => {
  for (const item of mounted.splice(0)) await unmount(item);
  documentStore.getState().close();
  document.body.replaceChildren();
  observers.length = 0;
  queue.enqueueRender.mockClear();
  queue.cancelRender.mockClear();
});

it('a long document makes only the thumbnails near the view, the current page and the one with the focus', async () => {
  await documentStore.getState().openBytes({
    name: 'two.pdf',
    bytes: await makeFixture('two-pages'),
  });
  const page = documentStore.getState().pages[0]!;
  documentStore.setState({
    pages: Array.from({ length: 2000 }, (_, index) => ({ ...page, index })),
  });
  setup();
  const made = () => document.querySelectorAll('.page-thumb').length;
  expect(made()).toBe(50);
  const blocks = [...screen.getByTestId('pages-panel').querySelectorAll('.block')];
  expect(blocks).toHaveLength(40);

  flushSync(() => report(blocks[3]!, true));
  screen.getByTestId('thumb-150').focus();
  flushSync(() => report(blocks[3]!, false));
  expect(screen.getByTestId('thumb-150')).toHaveFocus();
  // and the blocks Tab goes to from it
  expect(screen.getByTestId('thumb-149')).toBeInTheDocument();
  expect(screen.getByTestId('thumb-200')).toBeInTheDocument();
  expect(made()).toBe(200);

  flushSync(() => screen.getByTestId('thumb-150').blur());
  flushSync(() => viewStore.setState({ currentPage: 1234 }));
  expect(screen.getByTestId('thumb-1234')).toBeInTheDocument();
  expect(made()).toBe(50);
  flushSync(() => viewStore.setState({ currentPage: 0 }));
});

it('PDF thumbnail releases its render when it leaves the viewport and renders again on return', async () => {
  await documentStore.getState().openBytes({
    name: 'two.pdf',
    bytes: await makeFixture('two-pages'),
  });
  setup();
  const canvas = screen.getByTestId('thumb-0').querySelector('canvas')!;
  // The margin is measured from the scrolling panel, not the window.
  const options = observers.find((o) => o.node === canvas)?.options;
  expect(options?.root === screen.getByTestId('pages-panel')).toBe(true);
  expect(options?.rootMargin).toBe('300px 0px');

  flushSync(() => report(canvas, true));
  await Promise.resolve();
  expect(queue.enqueueRender).toHaveBeenCalledTimes(1);
  expect(canvas.width).toBe(120);
  expect(canvas.height).toBe(170);

  // Far away: the pending job is dropped and the bitmap released; the box keeps its size.
  flushSync(() => report(canvas, false));
  await Promise.resolve();
  expect(queue.cancelRender).toHaveBeenCalledWith('thumb:0:1');
  expect(canvas.width).toBe(0);
  expect(canvas.height).toBe(0);
  expect(canvas.style.aspectRatio).toBe('595 / 842');

  flushSync(() => report(canvas, true));
  await Promise.resolve();
  expect(queue.enqueueRender).toHaveBeenCalledTimes(2);
  expect(canvas.width).toBe(120);
});

it('PDF rotation updates the page shape without restarting offscreen thumbnails', async () => {
  await documentStore.getState().openBytes({
    name: 'two.pdf',
    bytes: await makeFixture('two-pages'),
  });
  setup();
  const first = screen.getByTestId('thumb-0');
  const second = screen.getByTestId('thumb-1');
  const canvas = second.querySelector('canvas')!;
  const ratio = canvas.style.aspectRatio;
  queue.cancelRender.mockClear();

  await pageActions.rotate([0], 1);
  flushSync();

  expect(first.querySelector('canvas')!.style.aspectRatio).toBe('842 / 595');
  expect(Number(first.style.getPropertyValue('--height-ratio'))).toBeCloseTo(595 / 842);
  expect(screen.getByTestId('thumb-1')).toBe(second);
  expect(second).toHaveAccessibleName('2');
  expect(second.querySelector('canvas')).toBe(canvas);
  expect(canvas.style.aspectRatio).toBe(ratio);
  expect(queue.enqueueRender).not.toHaveBeenCalled();
  expect(queue.cancelRender).not.toHaveBeenCalled();
});
