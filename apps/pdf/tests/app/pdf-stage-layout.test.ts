// SPDX-License-Identifier: Apache-2.0
import { renderSvelte, cleanupSvelte } from './svelte-render';
import { flushSync } from 'svelte';
import '../engine/helpers/pdfium';
import { fireEvent, waitFor, within } from '@testing-library/dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import PageStage from '@/app/components/stage/PageStage.svelte';
import CommentedPageStage from '@/app/components/stage/CommentedPageStage.svelte';
import StatusBar from '@/app/components/StatusBar.svelte';
import { attachToCurrentDocument, detachEditor, editorStore } from '@/app/editor/editorSession';
import { InsertTextCommand } from '@/engine/text/commands/InsertTextCommand';
import { documentStore } from '@/app/stores/documentStore';
import { viewStore } from '@/app/stores/viewStore';
import { uiStore } from '@/app/stores/uiStore';
import { createBlankDocument } from '@/engine/pdfium/create';
import { deletePages, rotatePages } from '@/engine/pdfium/pages';
import { deviceRectToPage } from '@/engine/pdfium/coords';
import { changeLanguage, initI18n, t } from '@/app/i18n.svelte';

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
  viewStore.setState({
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
  await documentStore.getState().openBytes({
    name: 'mixed.pdf',
    bytes: await createBlankDocument(3, { width: 200, height: 400 }),
  });
  rotatePages(documentStore.getState().doc!, [1], 1);
  documentStore.getState().refreshPages();
});
afterEach(async () => {
  await cleanupSvelte();
  documentStore.getState().close();
  uiStore.setState({ dialog: null });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

it('PDF facing controls keep second-page rectangle tools and navigation on their own page', async () => {
  renderSvelte(StatusBar, {});
  renderSvelte(PageStage, {});
  const view = within(document.body);
  fireEvent.click(view.getByRole('button', { name: t('view.facingPages') }));
  flushSync();
  await waitFor(() => expect(viewStore.getState().facing).toBe(true));
  const first = view.getByTestId('page-0').parentElement!;
  const second = view.getByTestId('page-1').parentElement!;
  expect(first.style.top).toBe(second.style.top);
  expect(parseFloat(second.style.left)).toBeGreaterThan(parseFloat(first.style.left));
  expect(viewStore.getState().zoom).toBeCloseTo((900 - 48 - 16) / 600);
  flushSync(() => viewStore.getState().goToPage(1));
  expect(viewStore.getState().currentPage).toBe(1);
  const canvas = view.getByTestId('page-1').querySelector('canvas')!;
  const zoom = viewStore.getState().zoom;
  vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(400, 24, 400 * zoom, 200 * zoom),
  );
  flushSync(() => viewStore.getState().setTool('link'));
  fireEvent.pointerDown(canvas, { button: 0, clientX: 420, clientY: 44 });
  fireEvent.pointerMove(canvas, { clientX: 480, clientY: 84 });
  fireEvent.pointerUp(canvas);
  expect(uiStore.getState().dialog).toMatchObject({
    kind: 'link',
    payload: {
      pageIndex: 1,
      rect: deviceRectToPage(documentStore.getState().doc!, 1, 20, 20, 80, 60, zoom),
    },
  });
  flushSync(() => viewStore.getState().goToPage(2));
  expect(view.getByTestId('page-stage').scrollTop).toBe(
    parseFloat(view.getByTestId('page-2').parentElement!.style.top) - 24,
  );
});

it('PDF stage has frames only for the pages near the screen, and lets their pictures go', async () => {
  const bytes = await createBlankDocument(60, { width: 200, height: 400 });
  await documentStore.getState().openBytes({ name: 'long.pdf', bytes });
  viewStore.setState({ zoom: 1, zoomMode: 'custom' });
  const { container } = renderSvelte(PageStage, {});
  const frames = () =>
    [...container.querySelectorAll('[data-testid^="page-"].page')].map((el) =>
      Number((el as HTMLElement).dataset.page),
    );
  expect(frames()).toEqual([0, 1, 2]);
  const height = container.querySelector<HTMLElement>('.pages')!.style.height;
  const canvas = container.querySelector('canvas')!;
  canvas.width = 200;

  flushSync(() => viewStore.getState().goToPage(30));
  expect(frames()).toEqual([28, 29, 30, 31, 32]);
  expect(canvas.width).toBe(0);
  expect(container.querySelector<HTMLElement>('.pages')!.style.height).toBe(height);

  // the pages on the screen are deleted
  flushSync(() => {
    deletePages(
      documentStore.getState().doc!,
      Array.from({ length: 58 }, (_, i) => i + 2),
    );
    documentStore.getState().refreshPages();
  });
  await waitFor(() => expect(frames()).toEqual([0, 1]));
});

it('PDF page being typed on stays when the zoom or the scroll takes it away', async () => {
  const bytes = await createBlankDocument(60, { width: 200, height: 400 });
  await documentStore.getState().openBytes({ name: 'typed.pdf', bytes });
  await attachToCurrentDocument();
  viewStore.setState({ zoom: 1, zoomMode: 'custom', tool: 'edit' });
  const { container, getByTestId } = renderSvelte(PageStage, {});
  const seen = new Set<string>();
  const watching = new MutationObserver((changes) => {
    for (const node of changes.flatMap((change) => [...change.addedNodes]))
      for (const page of (node as Element).querySelectorAll?.('.page') ?? [])
        seen.add((page as HTMLElement).dataset.page!);
  });
  flushSync(() => viewStore.getState().goToPage(30));
  editorStore.dispatch(new InsertTextCommand({ pageIndex: 30, x: 20, y: 200, text: 'Typed' }));
  flushSync();
  const box = container.querySelector<HTMLElement>('[contenteditable="true"]')!;
  box.focus();
  expect(document.activeElement).toBe(box);

  watching.observe(container, { childList: true, subtree: true });
  flushSync(() => viewStore.getState().setZoom(0.5));
  expect(document.activeElement).toBe(box);
  await Promise.resolve();
  watching.disconnect();
  // no page of the old scroll position is made on the way
  expect([...seen].map(Number).filter((page) => page > 35)).toEqual([]);

  // read on elsewhere and come back
  const stage = getByTestId('page-stage');
  const at = stage.scrollTop;
  stage.scrollTop = 0;
  fireEvent.scroll(stage);
  flushSync();
  expect(document.activeElement).toBe(box);
  expect(container.querySelector('[data-testid="page-28"]')).toBeNull();
  box.blur();
  flushSync();
  expect(box.isConnected).toBe(false);
  expect(at).toBeGreaterThan(0);
  detachEditor();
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
  viewStore.setState({ readingKey: 'office-stage-test', zoomMode: 'custom', facing: false });
  const before = documentStore.getState().doc!.save();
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
  expect(documentStore.getState().dirty).toBe(false);
  expect(documentStore.getState().doc!.save()).toEqual(before);
  viewStore.setState({ currentPage: 2 });
  const reopened = renderSvelte(PageStage, {});
  await waitFor(() => expect(reopened.getByTestId('page-stage').scrollTop).toBe(120));
});

it('PDF reading fit mode restores after measurement and survives byte replacement and page deletion', async () => {
  const { captureReadingPosition, readReadingPosition } =
    await import('@/app/view/reading-position');
  captureReadingPosition('office-fit-test', {
    page: 2,
    fraction: 0.25,
    zoom: 2,
    zoomMode: 'fit-width',
    facing: true,
  });
  viewStore.setState({
    readingKey: 'office-fit-test',
    zoomMode: 'custom',
    zoom: 1,
    facing: false,
  });
  const view = renderSvelte(PageStage, {});
  await waitFor(() => expect(viewStore.getState().zoom).toBeCloseTo((900 - 48 - 16) / 600));
  expect(viewStore.getState().facing).toBe(true);
  expect(viewStore.getState().zoomMode).toBe('fit-width');
  const stage = view.getByTestId('page-stage');
  const position = stage.scrollTop;
  await documentStore.getState().replaceBytes(documentStore.getState().doc!.save());
  flushSync();
  expect(stage.scrollTop).toBeCloseTo(position);
  flushSync(() => {
    deletePages(documentStore.getState().doc!, [1, 2]);
    documentStore.getState().refreshPages();
  });
  await view.unmount();
  expect(readReadingPosition('office-fit-test', 1)?.page).toBe(0);
});

it('PDF Save As reading restore preserves custom zoom and fractional scroll from fresh frame defaults', async () => {
  const { copyReadingPosition, flushReadingPositions, readReadingPosition } =
    await import('@/app/view/reading-position');
  const { currentDocumentBytes } = await import('@/app/editor/editorSession');
  const source = await createBlankDocument(4, { width: 600, height: 800 });
  await documentStore.getState().openBytes({ name: 'reading-source.pdf', bytes: source });
  viewStore.setState({ readingKey: 'reading-save-source' });
  const view = renderSvelte(CommentedPageStage, {});
  flushSync(() => {
    viewStore.getState().setFacing(true);
    viewStore.getState().setZoom(1.5);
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
  viewStore.getState().setReadingKey('reading-save-copy');
  await documentStore.getState().replaceBytes(saved!);
  flushSync();
  expect(stage.scrollTop).toBe(1300);
  await view.unmount();
  const position = readReadingPosition('reading-save-copy', 4)!;
  expect(position).toMatchObject({ zoom: 1.5, zoomMode: 'custom', facing: true });
  documentStore.getState().close();
  // Reopening uses a new frame's defaults, not the previous frame's custom mode.
  viewStore.setState({
    readingKey: 'reading-save-copy',
    facing: false,
    zoom: 1,
    zoomMode: 'fit-width',
    currentPage: 0,
    scrollTarget: null,
  });
  await documentStore.getState().openBytes({ name: 'reading-saved.pdf', bytes: saved! });
  const reopened = renderSvelte(CommentedPageStage, {});
  await waitFor(() => expect(viewStore.getState().zoom).toBe(1.5));
  expect(viewStore.getState()).toMatchObject({ zoomMode: 'custom', facing: true });
  expect(reopened.getByTestId('page-stage').scrollTop).toBe(1300);
  expect(documentStore.getState().dirty).toBe(false);
  expect(await currentDocumentBytes()).toEqual(source);
  // The restore gate must release normal fit controls and retain the same anchor.
  flushSync(() => viewStore.getState().setZoomMode('fit-page'));
  expect(viewStore.getState().zoom).toBeCloseTo((600 - 48) / 800);
  flushSync(() => viewStore.getState().setZoom(1.5));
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
  viewStore.setState({ readingKey: 'hidden-frame-reading', zoom: 1.5, zoomMode: 'custom' });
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
  await documentStore.getState().openBytes({
    name: 'status-reading.pdf',
    bytes: await createBlankDocument(4, { width: 600, height: 800 }),
  });
  viewStore.setState({ facing: true, zoom: 1.5, zoomMode: 'custom' });
  renderSvelte(CommentedPageStage, {});
  renderSvelte(StatusBar, {});
  const view = within(document.body);
  const stage = view.getByTestId('page-stage');
  const input = view.getByTestId('page-input');
  flushSync(() => viewStore.getState().goToPage(2));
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
  expect(viewStore.getState().currentPage).toBe(0);
  expect(stage.scrollTop).toBe(0);
  flushSync(() => viewStore.getState().goToPage(2));
  stage.scrollTop = 1300;
  fireEvent.scroll(stage);
  flushSync();
  fireEvent.keyDown(input, { key: 'Enter' });
  flushSync();
  expect(stage.scrollTop).toBe(1216);
});

it('PDF current-page tracking ignores tall comment margins after clamped navigation', async () => {
  await documentStore.getState().openBytes({
    name: 'short-pages-tall-margin.pdf',
    bytes: await createBlankDocument(2, { width: 400, height: 600 }),
  });
  viewStore.setState({ zoom: 0.1, zoomMode: 'custom', currentPage: 0 });
  const before = documentStore.getState().doc!.save();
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
  flushSync(() => viewStore.getState().goToPage(1));
  expect(stage.scrollTop).toBe(27);
  expect(viewStore.getState().currentPage).toBe(1);
  // The real scroll event from the clamped navigation must retain its page.
  fireEvent.scroll(stage);
  flushSync();
  expect(viewStore.getState().currentPage).toBe(1);
  stage.scrollTop = 0;
  fireEvent.scroll(stage);
  flushSync();
  expect(viewStore.getState().currentPage).toBe(0);
  stage.scrollTop = 27;
  fireEvent.scroll(stage);
  flushSync();
  expect(viewStore.getState().currentPage).toBe(1);
  flushSync(() => viewStore.getState().goToPage(0));
  expect(stage.scrollTop).toBe(0);
  expect(viewStore.getState().currentPage).toBe(0);
  // A normal desktop-sized page layout still follows manual scroll and requests.
  flushSync(() => {
    width = 900;
    height = 600;
    resized?.();
    viewStore.getState().setZoom(1);
  });
  flushSync(() => viewStore.getState().goToPage(1));
  expect(stage.scrollTop).toBe(616);
  expect(viewStore.getState().currentPage).toBe(1);
  stage.scrollTop = 0;
  fireEvent.scroll(stage);
  flushSync();
  expect(viewStore.getState().currentPage).toBe(0);
  // Resizing and zooming back must not reintroduce the comment-height selection.
  flushSync(() => {
    width = 150;
    height = 215;
    resized?.();
    viewStore.getState().setZoom(0.1);
  });
  flushSync(() => viewStore.getState().goToPage(1));
  expect(stage.scrollTop).toBe(27);
  expect(viewStore.getState().currentPage).toBe(1);
  expect(documentStore.getState().dirty).toBe(false);
  expect(documentStore.getState().doc!.save()).toEqual(before);
});
