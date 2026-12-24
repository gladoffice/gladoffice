// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, within } from '@testing-library/dom';
import { flushSync, mount, unmount, type Component, type ComponentProps } from 'svelte';
import { createComponentProps } from '@gladoffice/ui/svelte/component-props';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import EditOverlay from '@/app/editor/components/EditOverlay.svelte';
import MarqueeSelector from '@/app/editor/components/MarqueeSelector.svelte';
import AnnotationOutline from '@/app/editor/components/AnnotationOutline.svelte';
import TextRunOverlay from '@/app/editor/components/TextRunOverlay.svelte';
import {
  attachToCurrentDocument,
  currentDocumentBytes,
  editorStore,
  detachEditor,
} from '@/app/editor/editorSession';
import { PdfDocument } from '@/engine/pdfium/document';
import { viewStore } from '@/app/stores/viewStore';
import { documentStore } from '@/app/stores/documentStore';
import { readPage } from '@/engine/text/session';
import { DisplayTransform } from '@/engine/text/model/DisplayTransform';
import { extractPageText } from '@/engine/pdfium/text';
import { undoEditorOp, redoEditorOp } from '@/app/document/runDocumentOp';
import { initI18n, changeLanguage } from '@/app/i18n.svelte';
import { readOverlayText, plainCaretOffset } from '@/engine/text/util/overlayPainter';
import { setSpellcheckPreference } from '@/engine/text/util/spellcheck';

const mounted: ReturnType<typeof mount>[] = [];
beforeEach(async () => {
  vi.stubGlobal('PointerEvent', MouseEvent);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  await initI18n();
  await changeLanguage('en');
  await documentStore.getState().openBytes({ name: 'text.pdf', bytes: await makeFixture('text') });
  await attachToCurrentDocument();
  viewStore.getState().setTool('edit');
});
afterEach(async () => {
  for (const component of mounted.splice(0)) await unmount(component);
  document.body.replaceChildren();
  detachEditor();
  viewStore.getState().setTool('hand');
  documentStore.getState().close();
  setSpellcheckPreference({ enabled: false, lang: 'auto' });
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
function show<P extends object>(
  component: Component<P>,
  props: P,
  target = document.body.appendChild(document.createElement('div')),
) {
  mounted.push(mount(component, { target, props }));
  flushSync();
  return within(target);
}

it('PDF text overlay commits IME once and restores real PDF text through undo and redo', async () => {
  const ui = show(EditOverlay, { pageIndex: 0, cssScale: 1, paintedRevision: 0 });
  const snapshot = readPage(editorStore, 0).runs[0]!;
  const run = ui.getByTestId(`pdf-editor-run-${snapshot.id}`);
  // jsdom lacks innerText; these single-line paints use its textContent equivalent.
  Object.defineProperty(run, 'innerText', {
    set(text: string) {
      this.textContent = text;
    },
  });
  run.focus();
  flushSync();
  fireEvent.compositionStart(run);
  run.textContent = 'Hello EDIT PDF';
  fireEvent.input(run, { isComposing: true });
  flushSync();
  expect(editorStore.history.size().undo).toBe(0);
  expect(readOverlayText(run)).toBe('Hello EDIT PDF');
  fireEvent.compositionEnd(run);
  flushSync();
  expect(editorStore.history.size().undo).toBe(1);
  expect(extractPageText(documentStore.getState().doc!, 0)).toContain('Hello EDIT PDF');
  run.blur();
  await undoEditorOp();
  flushSync();
  expect(readOverlayText(run)).toBe(snapshot.text);
  expect(extractPageText(documentStore.getState().doc!, 0)).toContain(snapshot.text);
  await redoEditorOp();
  flushSync();
  expect(readOverlayText(run)).toBe('Hello EDIT PDF');
  expect(document.activeElement).not.toBe(run);
});

it.each(['its page unloads', 'the document is saved'])(
  'PDF text overlay keeps a word still being composed when %s',
  async (event) => {
    const ui = show(EditOverlay, { pageIndex: 0, cssScale: 1, paintedRevision: 0 });
    const snapshot = readPage(editorStore, 0).runs[0]!;
    const run = ui.getByTestId(`pdf-editor-run-${snapshot.id}`);
    run.focus();
    flushSync();
    fireEvent.compositionStart(run);
    run.textContent = 'Hello EDI';
    fireEvent.input(run, { isComposing: true });
    flushSync();
    const text = () => extractPageText(documentStore.getState().doc!, 0);
    if (event === 'its page unloads') {
      await unmount(mounted.pop()!);
      expect(text()).toContain('Hello EDI');
      return;
    }
    const saved = await PdfDocument.open((await currentDocumentBytes())!);
    expect(extractPageText(saved, 0)).toContain('Hello EDI');
    saved.dispose();
    flushSync();
    // the input method goes on in the text it knows
    expect(document.activeElement).toBe(run);
    expect(run.textContent).toBe('Hello EDI');
    run.textContent = 'Hello EDIT';
    fireEvent.input(run, { isComposing: true });
    fireEvent.compositionEnd(run);
    expect(text()).toContain('Hello EDIT');
    // ended: nothing is left to commit
    const { undo } = editorStore.history.size();
    await currentDocumentBytes();
    expect(editorStore.history.size().undo).toBe(undo);
  },
);

it('PDF text overlay preserves caret focus and live spellcheck while blocking native formatting and history', () => {
  const ui = show(EditOverlay, { pageIndex: 0, cssScale: 1, paintedRevision: 0 });
  const snapshot = readPage(editorStore, 0).runs[0]!;
  const run = ui.getByTestId(`pdf-editor-run-${snapshot.id}`);
  run.focus();
  flushSync();
  const caret = document.createRange();
  const node = document.createTreeWalker(run, NodeFilter.SHOW_TEXT).nextNode()!;
  caret.setStart(node, 2);
  caret.collapse(true);
  window.getSelection()!.removeAllRanges();
  window.getSelection()!.addRange(caret);
  setSpellcheckPreference({ enabled: true, lang: 'fr' });
  flushSync();
  expect(run).toHaveAttribute('spellcheck', 'true');
  expect(run).toHaveAttribute('lang', 'fr');
  expect(plainCaretOffset(run)).toBe(2);
  for (const inputType of ['formatBold', 'historyUndo', 'historyRedo']) {
    const input = new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType });
    expect(run.dispatchEvent(input)).toBe(false);
    expect(readOverlayText(run)).toBe(snapshot.text);
  }
  run.blur();
  flushSync();
  expect(run).toHaveAttribute('spellcheck', 'false');
  expect(window.getSelection()?.rangeCount).toBe(0);
});

it('PDF text overlay keeps its typing mask until the painted page catches up', () => {
  const page = readPage(editorStore, 0);
  const props = createComponentProps<ComponentProps<typeof TextRunOverlay>>({
    run: { ...page.runs[0]!, charStartsX: undefined, charEndsX: undefined },
    pageHeight: page.height,
    pageWidth: page.width,
    transform: DisplayTransform.fromData(page.display),
    scale: 1,
    widthMode: 'grow',
    pageRevision: 0,
    selected: true,
    onSelect() {},
    onEdit(text: string) {
      props.run = { ...props.run, text };
    },
  });
  const ui = show(TextRunOverlay, props);
  const run = ui.getByTestId(`pdf-editor-run-${props.run.id}`);
  run.focus();
  flushSync();
  vi.useFakeTimers();
  for (const text of ['a', 'ab']) {
    run.textContent = text;
    fireEvent.input(run);
    flushSync();
  }
  expect(run).toHaveClass('is-pristine');
  vi.advanceTimersByTime(250);
  flushSync();
  expect(run).not.toHaveClass('is-pristine');
  expect(readOverlayText(run)).toBe('ab');
  props.pageRevision = 1;
  flushSync();
  vi.advanceTimersByTime(400);
  flushSync();
  expect(run).toHaveClass('is-pristine');
  expect(readOverlayText(run)).toBe('ab');
});

it('PDF marquee selects intersecting text and an empty gesture preserves the selection', () => {
  const stage = document.body.appendChild(document.createElement('div'));
  stage.dataset.testid = 'page-stage';
  const ui = show(EditOverlay, { pageIndex: 0, cssScale: 1, paintedRevision: 0 }, stage);
  show(MarqueeSelector, { store: editorStore }, stage);
  const snapshot = readPage(editorStore, 0).runs[0]!;
  const run = ui.getByTestId(`pdf-editor-run-${snapshot.id}`);
  vi.spyOn(run, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 20, 100, 20));
  fireEvent.pointerDown(stage, { ctrlKey: true, shiftKey: true, clientX: 5, clientY: 15 });
  fireEvent.pointerMove(window, { clientX: 80, clientY: 50 });
  flushSync();
  expect(ui.getByTestId('pdf-editor-marquee')).toHaveStyle({
    left: '5px',
    top: '15px',
    width: '75px',
    height: '35px',
  });
  fireEvent.pointerUp(window);
  flushSync();
  expect(editorStore.selection.value.runIds).toContain(snapshot.id);
  expect(run.style.outline).toContain('solid');
  expect(ui.queryByTestId('pdf-editor-marquee')).toBeNull();
  fireEvent.pointerDown(stage, { metaKey: true, shiftKey: true, clientX: 200, clientY: 200 });
  fireEvent.pointerMove(window, { clientX: 250, clientY: 250 });
  fireEvent.pointerUp(window);
  expect(editorStore.selection.value.runIds).toContain(snapshot.id);
});

it('PDF annotation outline explains uneditable text at rotated bounds and switches language live', async () => {
  const transform = DisplayTransform.fromCropAndRotate(20, 30, 380, 570, 1, 570, 380);
  const ui = show(AnnotationOutline, {
    annotation: {
      id: 'note',
      kind: 'freetext' as const,
      rect: { x: 30, y: 40, width: 100, height: 20 },
    },
    pageHeight: 380,
    transform,
    scale: 2,
  });
  const outline = ui.getByTestId('pdf-editor-annot-note');
  fireEvent.mouseEnter(outline);
  expect(outline).toHaveAttribute('title', 'Text annotation');
  expect(outline).toHaveStyle({ width: '40px', height: '200px' });
  const title = outline.title;
  await changeLanguage('fr');
  flushSync();
  expect(outline.title).not.toBe(title);
  expect(outline).toHaveAttribute('aria-label', outline.title);
});

it('PDF text overlay remeasures its width when document fonts finish loading', async () => {
  let ready!: () => void;
  const previousFonts = Object.getOwnPropertyDescriptor(document, 'fonts');
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: {
      ready: new Promise<void>((resolve) => {
        ready = resolve;
      }),
    },
  });
  let advance = 8;
  vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue({
    measureText: (text: string) => ({ width: text.length * advance }),
  } as unknown as CanvasRenderingContext2D);
  try {
    const page = readPage(editorStore, 0);
    const ui = show(TextRunOverlay, {
      run: { ...page.runs[0]!, charStartsX: undefined, charEndsX: undefined },
      pageHeight: page.height,
      pageWidth: page.width,
      transform: DisplayTransform.fromData(page.display),
      scale: 1,
      widthMode: 'grow' as const,
      selected: false,
      onSelect() {},
      onEdit() {},
    });
    const run = ui.getByTestId(`pdf-editor-run-${page.runs[0]!.id}`);
    const width = parseFloat(run.style.width);
    advance = 40;
    ready();
    await Promise.resolve();
    flushSync();
    expect(parseFloat(run.style.width)).toBeGreaterThan(width);
  } finally {
    if (previousFonts) Object.defineProperty(document, 'fonts', previousFonts);
    else Reflect.deleteProperty(document, 'fonts');
  }
});

it('PDF text overlay follows the document spellcheck language on a live UI switch', async () => {
  const previousLanguage = document.documentElement.lang;
  try {
    document.documentElement.lang = 'en';
    setSpellcheckPreference({ enabled: true, lang: 'auto' });
    const ui = show(EditOverlay, { pageIndex: 0, cssScale: 1, paintedRevision: 0 });
    const run = ui.getByTestId(`pdf-editor-run-${readPage(editorStore, 0).runs[0]!.id}`);
    run.focus();
    flushSync();
    expect(run).toHaveAttribute('lang', 'en');
    document.documentElement.lang = 'de';
    await changeLanguage('de');
    flushSync();
    expect(run).toHaveAttribute('lang', 'de');
    expect(document.activeElement).toBe(run);
  } finally {
    document.documentElement.lang = previousLanguage;
  }
});
