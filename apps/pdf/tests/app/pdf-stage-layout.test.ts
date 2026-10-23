// SPDX-License-Identifier: Apache-2.0
import { renderSvelte, cleanupSvelte } from './svelte-render';
import { flushSync } from 'svelte';
import '../engine/helpers/pdfium';
import { fireEvent, waitFor, within } from '@testing-library/dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import PageStage from '@/app/components/stage/PageStage.svelte';
import CommentedPageStage from '@/app/components/stage/CommentedPageStage.svelte';
import Ribbon from '@/app/components/ribbon/Ribbon.svelte';
import StatusBar from '@/app/components/StatusBar.svelte';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useViewStore } from '@/app/stores/viewStore';
import { useUiStore } from '@/app/stores/uiStore';
import { createBlankDocument } from '@/engine/pdfium/create';
import { rotatePages } from '@/engine/pdfium/pages';
import { deviceRectToPage } from '@/engine/pdfium/coords';
import { changeLanguage, i18next, initI18n } from '@/app/i18n';

// Keep the real stage, page DOM, PDFium dimensions and coordinate conversion.
// Canvas worker scheduling is independent of layout and needs a browser worker.
vi.mock('@/app/render/renderQueue', () => ({
  enqueueRender: () => Promise.resolve(null),
  cancelRender() {},
  RenderCancelled: class extends Error {},
}));
beforeEach(async () => {
  await initI18n();
  await changeLanguage('en');
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('matchMedia', () => Object.assign(new EventTarget(), { matches: false }));
  vi.stubGlobal('PointerEvent', MouseEvent);
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.dataset.testid === 'page-stage' ? 900 : 0;
  });
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.dataset.testid === 'page-stage' ? 600 : 0;
  });
  useViewStore.setState({
    readingKey: null,
    facing: false,
    zoom: 1,
    zoomMode: 'fit-width',
    currentPage: 0,
    scrollTarget: null,
    tool: 'hand',
    tab: 'home',
    ribbonCollapsed: false,
  });
  await useDocumentStore.getState().openBytes({
    name: 'mixed.pdf',
    bytes: await createBlankDocument(3, { width: 200, height: 400 }),
  });
  rotatePages(useDocumentStore.getState().doc!, [1], 1);
  useDocumentStore.getState().refreshPages();
});
afterEach(async () => {
  await cleanupSvelte();
  useDocumentStore.getState().close();
  useUiStore.setState({ dialog: null });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

it('PDF facing controls keep second-page rectangle tools and navigation on their own page', async () => {
  renderSvelte(Ribbon, {});
  renderSvelte(PageStage, {});
  const view = within(document.body);
  fireEvent.click(view.getByRole('button', { name: i18next.t('view.facingPages') }));
  flushSync();
  await waitFor(() => expect(useViewStore.getState().facing).toBe(true));
  const first = view.getByTestId('page-0').parentElement!;
  const second = view.getByTestId('page-1').parentElement!;
  expect(first.style.top).toBe(second.style.top);
  expect(parseFloat(second.style.left)).toBeGreaterThan(parseFloat(first.style.left));
  expect(useViewStore.getState().zoom).toBeCloseTo((900 - 48 - 16) / 600);
  flushSync(() => useViewStore.getState().goToPage(1));
  expect(useViewStore.getState().currentPage).toBe(1);
  const canvas = view.getByTestId('page-1').querySelector('canvas')!;
  const zoom = useViewStore.getState().zoom;
  vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(400, 24, 400 * zoom, 200 * zoom),
  );
  flushSync(() => useViewStore.getState().setTool('link'));
  fireEvent.pointerDown(canvas, { button: 0, clientX: 420, clientY: 44 });
  fireEvent.pointerMove(canvas, { clientX: 480, clientY: 84 });
  fireEvent.pointerUp(canvas);
  expect(useUiStore.getState().dialog).toMatchObject({
    kind: 'link',
    payload: {
      pageIndex: 1,
      rect: deviceRectToPage(useDocumentStore.getState().doc!, 1, 20, 20, 80, 60, zoom),
    },
  });
  flushSync(() => useViewStore.getState().goToPage(2));
  expect(view.getByTestId('page-stage').scrollTop).toBe(
    parseFloat(view.getByTestId('page-2').parentElement!.style.top) - 24,
  );
});

it('PDF reading position restores a stable identity and flushes the final scroll without dirtying content', async () => {
  const { captureReadingPosition, readReadingPosition } =
    await import('@/app/view/reading-position');
  captureReadingPosition('office-stage-test', {
    page: 2,
    fraction: 0.2,
    zoom: 1,
    zoomMode: 'custom',
    facing: false,
  });
  useViewStore.setState({ readingKey: 'office-stage-test', zoomMode: 'custom', facing: false });
  const before = useDocumentStore.getState().doc!.save();
  const view = renderSvelte(PageStage, {});
  const stage = view.getByTestId('page-stage');
  await waitFor(() => expect(stage.scrollTop).toBe(712));
  stage.scrollTop = 120;
  fireEvent.scroll(stage);
  // Dispose immediately, before the debounced storage write.
  await view.unmount();
  const saved = readReadingPosition('office-stage-test', 3)!;
  expect(saved.page).toBe(0);
  expect(saved.fraction).toBeCloseTo(0.3);
  expect(useDocumentStore.getState().dirty).toBe(false);
  expect(useDocumentStore.getState().doc!.save()).toEqual(before);
  useViewStore.setState({ currentPage: 2 });
  const reopened = renderSvelte(PageStage, {});
  await waitFor(() => expect(reopened.getByTestId('page-stage').scrollTop).toBe(120));
});

it('PDF reading fit mode restores after measurement and survives byte replacement and page deletion', async () => {
  const { captureReadingPosition, readReadingPosition } =
    await import('@/app/view/reading-position');
  const { deletePages } = await import('@/engine/pdfium/pages');
  captureReadingPosition('office-fit-test', {
    page: 2,
    fraction: 0.25,
    zoom: 2,
    zoomMode: 'fit-width',
    facing: true,
  });
  useViewStore.setState({
    readingKey: 'office-fit-test',
    zoomMode: 'custom',
    zoom: 1,
    facing: false,
  });
  const view = renderSvelte(PageStage, {});
  await waitFor(() => expect(useViewStore.getState().zoom).toBeCloseTo((900 - 48 - 16) / 600));
  expect(useViewStore.getState().facing).toBe(true);
  expect(useViewStore.getState().zoomMode).toBe('fit-width');
  const stage = view.getByTestId('page-stage');
  const position = stage.scrollTop;
  await useDocumentStore.getState().replaceBytes(useDocumentStore.getState().doc!.save());
  flushSync();
  expect(stage.scrollTop).toBeCloseTo(position);
  flushSync(() => {
    deletePages(useDocumentStore.getState().doc!, [1, 2]);
    useDocumentStore.getState().refreshPages();
  });
  await view.unmount();
  expect(readReadingPosition('office-fit-test', 1)?.page).toBe(0);
});

it('PDF Save As reading restore preserves custom zoom and fractional scroll from fresh frame defaults', async () => {
  const { copyReadingPosition, flushReadingPositions, readReadingPosition } =
    await import('@/app/view/reading-position');
  const { currentDocumentBytes } = await import('@/app/editor/editorSession');
  const source = await createBlankDocument(4, { width: 600, height: 800 });
  await useDocumentStore.getState().openBytes({ name: 'reading-source.pdf', bytes: source });
  useViewStore.setState({ readingKey: 'reading-save-source' });
  const view = renderSvelte(CommentedPageStage, {});
  flushSync(() => {
    useViewStore.getState().setFacing(true);
    useViewStore.getState().setZoom(1.5);
  });
  const stage = view.getByTestId('page-stage');
  stage.scrollTop = 1300;
  fireEvent.scroll(stage);
  flushSync();
  const saved = await currentDocumentBytes();
  expect(saved).toEqual(source);
  // Follow the host's Save As receipt: flush/copy identity, then adopt saved bytes.
  flushReadingPositions();
  copyReadingPosition('reading-save-source', 'reading-save-copy');
  useViewStore.getState().setReadingKey('reading-save-copy');
  await useDocumentStore.getState().replaceBytes(saved!);
  flushSync();
  expect(stage.scrollTop).toBe(1300);
  await view.unmount();
  const position = readReadingPosition('reading-save-copy', 4)!;
  expect(position).toMatchObject({ zoom: 1.5, zoomMode: 'custom', facing: true });
  useDocumentStore.getState().close();
  // Reopening uses a new frame's defaults, not the previous frame's custom mode.
  useViewStore.setState({
    readingKey: 'reading-save-copy',
    facing: false,
    zoom: 1,
    zoomMode: 'fit-width',
    currentPage: 0,
    scrollTarget: null,
  });
  await useDocumentStore.getState().openBytes({ name: 'reading-saved.pdf', bytes: saved! });
  const reopened = renderSvelte(CommentedPageStage, {});
  await waitFor(() => expect(useViewStore.getState().zoom).toBe(1.5));
  expect(useViewStore.getState()).toMatchObject({ zoomMode: 'custom', facing: true });
  expect(reopened.getByTestId('page-stage').scrollTop).toBe(1300);
  expect(useDocumentStore.getState().dirty).toBe(false);
  expect(await currentDocumentBytes()).toEqual(source);
  // The restore gate must release normal fit controls and retain the same anchor.
  flushSync(() => useViewStore.getState().setZoomMode('fit-page'));
  expect(useViewStore.getState().zoom).toBeCloseTo((600 - 48) / 800);
  flushSync(() => useViewStore.getState().setZoom(1.5));
  expect(reopened.getByTestId('page-stage').scrollTop).toBe(1300);
  // A completed restore must allow the new scroll to be captured and persisted.
  reopened.getByTestId('page-stage').scrollTop = 1400;
  fireEvent.scroll(reopened.getByTestId('page-stage'));
  flushSync();
  await reopened.unmount();
  expect(readReadingPosition('reading-save-copy', 4)!.fraction).toBeGreaterThan(position.fraction);
});

it('PDF reading teardown retains the last visible position when its iframe has lost layout', async () => {
  const { readReadingPosition } = await import('@/app/view/reading-position');
  useViewStore.setState({ readingKey: 'hidden-frame-reading', zoom: 1.5, zoomMode: 'custom' });
  const view = renderSvelte(CommentedPageStage, {});
  const stage = view.getByTestId('page-stage');
  stage.scrollTop = 700;
  fireEvent.scroll(stage);
  flushSync();
  const visible = readReadingPosition('hidden-frame-reading', 3)!;
  expect(visible.page).toBeGreaterThan(0);
  // Firefox reports zero geometry/scroll after the shell removes the editor frame.
  vi.spyOn(stage, 'clientWidth', 'get').mockReturnValue(0);
  vi.spyOn(stage, 'clientHeight', 'get').mockReturnValue(0);
  stage.scrollTop = 0;
  fireEvent.scroll(stage);
  flushSync();
  expect(readReadingPosition('hidden-frame-reading', 3)).toEqual(visible);
  await view.unmount();
  expect(readReadingPosition('hidden-frame-reading', 3)).toEqual(visible);
});

it('PDF unchanged page-input blur preserves fractional scroll while changes and Enter navigate', async () => {
  await useDocumentStore.getState().openBytes({
    name: 'status-reading.pdf',
    bytes: await createBlankDocument(4, { width: 600, height: 800 }),
  });
  useViewStore.setState({ facing: true, zoom: 1.5, zoomMode: 'custom' });
  renderSvelte(CommentedPageStage, {});
  renderSvelte(StatusBar, {});
  const view = within(document.body);
  const stage = view.getByTestId('page-stage');
  const input = view.getByTestId('page-input');
  flushSync(() => useViewStore.getState().goToPage(2));
  input.focus();
  stage.scrollTop = 1300;
  fireEvent.scroll(stage);
  flushSync();
  expect(input).toHaveValue('3');
  fireEvent.blur(input);
  expect(stage.scrollTop).toBe(1300);
  fireEvent.input(input, { target: { value: '1' } });
  fireEvent.blur(input);
  flushSync();
  expect(useViewStore.getState().currentPage).toBe(0);
  expect(stage.scrollTop).toBe(0);
  flushSync(() => useViewStore.getState().goToPage(2));
  stage.scrollTop = 1300;
  fireEvent.scroll(stage);
  flushSync();
  fireEvent.keyDown(input, { key: 'Enter' });
  flushSync();
  expect(stage.scrollTop).toBe(1216);
});

it('PDF current-page tracking ignores tall comment margins after clamped navigation', async () => {
  await useDocumentStore.getState().openBytes({
    name: 'short-pages-tall-margin.pdf',
    bytes: await createBlankDocument(2, { width: 400, height: 600 }),
  });
  useViewStore.setState({ zoom: 0.1, zoomMode: 'custom', currentPage: 0 });
  const before = useDocumentStore.getState().doc!.save();
  let width = 150;
  let height = 215;
  let resized: (() => void) | undefined;
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.dataset.testid === 'page-stage' ? width : 0;
  });
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.dataset.testid === 'page-stage' ? height : 0;
  });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resized = callback;
      }
      observe() {}
      disconnect() {}
    },
  );
  const margins = [{ side: 'right' as const, width: 220, height: 118 }];
  const view = renderSvelte(PageStage, { pageMargins: margins });
  const stage = view.getByTestId('page-stage');
  let top = 0;
  Object.defineProperty(stage, 'scrollTop', {
    configurable: true,
    get: () => top,
    set(value: number) {
      const total = parseFloat((stage.firstElementChild as HTMLElement).style.height);
      top = Math.max(0, Math.min(value, total - height));
    },
  });
  expect(parseFloat(view.getByTestId('page-1').parentElement!.style.top)).toBe(158);
  flushSync(() => useViewStore.getState().goToPage(1));
  expect(stage.scrollTop).toBe(27);
  expect(useViewStore.getState().currentPage).toBe(1);
  // The real scroll event from the clamped navigation must retain its page.
  fireEvent.scroll(stage);
  flushSync();
  expect(useViewStore.getState().currentPage).toBe(1);
  stage.scrollTop = 0;
  fireEvent.scroll(stage);
  flushSync();
  expect(useViewStore.getState().currentPage).toBe(0);
  stage.scrollTop = 27;
  fireEvent.scroll(stage);
  flushSync();
  expect(useViewStore.getState().currentPage).toBe(1);
  flushSync(() => useViewStore.getState().goToPage(0));
  expect(stage.scrollTop).toBe(0);
  expect(useViewStore.getState().currentPage).toBe(0);
  // A normal desktop-sized page layout still follows manual scroll and requests.
  flushSync(() => {
    width = 900;
    height = 600;
    resized?.();
    useViewStore.getState().setZoom(1);
  });
  flushSync(() => useViewStore.getState().goToPage(1));
  expect(stage.scrollTop).toBe(616);
  expect(useViewStore.getState().currentPage).toBe(1);
  stage.scrollTop = 0;
  fireEvent.scroll(stage);
  flushSync();
  expect(useViewStore.getState().currentPage).toBe(0);
  // Resizing and zooming back must not reintroduce the comment-height selection.
  flushSync(() => {
    width = 150;
    height = 215;
    resized?.();
    useViewStore.getState().setZoom(0.1);
  });
  flushSync(() => useViewStore.getState().goToPage(1));
  expect(stage.scrollTop).toBe(27);
  expect(useViewStore.getState().currentPage).toBe(1);
  expect(useDocumentStore.getState().dirty).toBe(false);
  expect(useDocumentStore.getState().doc!.save()).toEqual(before);
});
