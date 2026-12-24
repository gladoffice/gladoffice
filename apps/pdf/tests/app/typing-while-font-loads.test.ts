// SPDX-License-Identifier: Apache-2.0
// Typing goes on while a fallback font loads (docs/spec/pdf-reading-ui.md):
// the whole app, as its root decides what the keyboard reaches meanwhile.
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, within } from '@testing-library/dom';
import { flushSync, mount, unmount } from 'svelte';
import '../engine/helpers/pdfium';
import App from '@/app/App.svelte';
import EditOverlay from '@/app/editor/components/EditOverlay.svelte';
import {
  currentDocumentBytes,
  detachEditor,
  editorStore,
  enterEditMode,
  settleTextEdits,
} from '@/app/editor/editorSession';
import { documentStore } from '@/app/stores/documentStore';
import { uiStore } from '@/app/stores/uiStore';
import { viewStore } from '@/app/stores/viewStore';
import { readPage } from '@/engine/text/session';
import { setFallbackFontSource } from '@/engine/text/config';
import { readOverlayText } from '@/engine/text/util/overlayPainter';
import { PdfDocument } from '@/engine/pdfium/document';
import { extractPageText } from '@/engine/pdfium/text';

const SUBSET = new Uint8Array(readFileSync('tests/fixtures/subset-fonts.pdf'));
const NOTO = new Uint8Array(readFileSync('assets/fonts/NotoSans-Regular.ttf'));
const FOX = 'The quick brown fox jumps over the lazy dog.';

const mounted: ReturnType<typeof mount>[] = [];
/** Answers the font requests still open: with the font, or with a lost connection. */
let answer: (font: Uint8Array | null) => void;

beforeEach(async () => {
  class Observer {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  vi.stubGlobal('ResizeObserver', Observer);
  vi.stubGlobal('IntersectionObserver', Observer);
  vi.stubGlobal('matchMedia', () => Object.assign(new EventTarget(), { matches: false }));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  const promise = new Promise<Uint8Array | null>((resolve) => (answer = resolve));
  vi.stubGlobal('fetch', async () => {
    const font = await promise;
    if (!font) throw new TypeError('offline');
    return new Response(font.slice().buffer);
  });
  setFallbackFontSource({ url: 'https://fonts.test/noto.ttf' });
  await documentStore.getState().openBytes({ name: 'test.pdf', bytes: SUBSET });
  await enterEditMode();
  readPage(editorStore, 0);
  mounted.push(mount(App, { target: document.body }));
  flushSync();
});
afterEach(async () => {
  answer(null);
  await settleTextEdits();
  for (const component of mounted.splice(0)) await unmount(component);
  document.body.replaceChildren();
  detachEditor();
  viewStore.getState().setTool('hand');
  documentStore.getState().close();
  uiStore.setState({ busy: null, errorDialog: null });
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const run = () => editorStore.getState().pages[0]!.runs.find((r) => r.text.startsWith('The'))!;

/** The run's box, focused. */
function openBox(): HTMLElement {
  const app = document.querySelector<HTMLElement>('.pdf-app')!;
  mounted.push(
    mount(EditOverlay, { target: app, props: { pageIndex: 0, cssScale: 1, paintedRevision: 0 } }),
  );
  flushSync();
  const box = within(app).getByTestId(`pdf-editor-run-${run().id}`);
  // jsdom has no innerText, which paints a line without exact places
  Object.defineProperty(box, 'innerText', { set: (text: string) => (box.textContent = text) });
  box.focus();
  flushSync();
  return box;
}

/** What a browser does for one key or paste at the text's end: nothing once a step is cancelled. */
function enter(box: HTMLElement, inputType: string, data = '') {
  const key = inputType === 'deleteContentBackward' ? 'Backspace' : data;
  if (inputType !== 'insertFromPaste' && !fireEvent.keyDown(box, { key })) return;
  const before = new InputEvent('beforeinput', {
    bubbles: true,
    cancelable: true,
    inputType,
    data,
  });
  if (!box.dispatchEvent(before)) return;
  const text = readOverlayText(box);
  box.textContent = key === 'Backspace' ? text.slice(0, -1) : text + data;
  box.dispatchEvent(new InputEvent('input', { bubbles: true, inputType, data }));
  flushSync();
}
const type = (box: HTMLElement, text: string) => {
  for (const letter of text) enter(box, 'insertText', letter);
};

async function savedText(): Promise<string> {
  const doc = await PdfDocument.open((await currentDocumentBytes())!);
  try {
    return extractPageText(doc, 0);
  } finally {
    doc.dispose();
  }
}

it('every letter typed, pasted or deleted while a font loads is in the text, in order', async () => {
  const box = openBox();
  type(box, ' Wiś');
  expect(uiStore.getState().busy).toBe('textFonts');
  type(box, 'niewskx');
  enter(box, 'deleteContentBackward');
  type(box, 'a');
  enter(box, 'insertFromPaste', ' i Łuk');
  expect(readOverlayText(box)).toBe(`${FOX} Wiśniewska i Łuk`);
  expect(run().text).toBe(`${FOX} Wi`);
  answer(NOTO);
  expect(await savedText()).toContain('Wiśniewska i Łuk');
  expect(run().text).toBe(`${FOX} Wiśniewska i Łuk`);
});

it('a word composed while a font loads is in the text', async () => {
  const box = openBox();
  type(box, ' ś');
  fireEvent.compositionStart(box);
  const text = readOverlayText(box);
  box.textContent = `${text}é`;
  fireEvent.input(box, { isComposing: true });
  box.textContent = `${text}éa`;
  fireEvent.input(box, { isComposing: true });
  fireEvent.compositionEnd(box);
  answer(NOTO);
  expect(await savedText()).toContain('dog. śéa');
});

it('a box left and entered again while its text waits for a font still shows what was typed', async () => {
  const box = openBox();
  type(box, ' ś');
  box.blur();
  flushSync();
  box.focus();
  flushSync();
  type(box, 'n');
  answer(NOTO);
  expect(await savedText()).toContain('dog. śn');
  expect(readOverlayText(box)).toBe(`${FOX} śn`);
});

it('when the font fails the box keeps what was typed after the message, and a letter less is enough', async () => {
  const box = openBox();
  type(box, ' Wiśni');
  answer(null);
  expect(await settleTextEdits()).toBe(false);
  flushSync();
  const dialog = document.querySelector<HTMLElement>('[data-testid="error-dialog"]')!;
  expect(dialog.contains(document.activeElement)).toBe(true);
  expect(run().text).toBe(`${FOX} Wi`);
  flushSync(() => uiStore.getState().clearError());
  expect(document.activeElement).toBe(box);
  expect(readOverlayText(box)).toBe(`${FOX} Wiśni`);
  for (let i = 0; i < 3; i++) enter(box, 'deleteContentBackward');
  await settleTextEdits();
  flushSync(() => uiStore.getState().clearError());
  type(box, 'sni');
  expect(await savedText()).toContain('dog. Wisni');
});

it('when the font fails and the box is left, it shows the text of the document again', async () => {
  const box = openBox();
  type(box, ' ś');
  answer(null);
  await settleTextEdits();
  flushSync();
  flushSync(() => uiStore.getState().clearError());
  box.blur();
  flushSync();
  expect(readOverlayText(box)).toBe(`${FOX} `);
});
