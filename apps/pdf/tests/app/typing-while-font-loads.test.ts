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
import { undoEditorOp } from '@/app/document/runDocumentOp';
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

const mounted: ReturnType<typeof mount>[] = [];
let requests: ((font: Uint8Array | null) => void)[] = [];
let fontNumber = 0;

/** Answers the font requests until no edit waits: with the font, or with a lost connection. */
async function answer(font: Uint8Array | null): Promise<boolean> {
  let done = false;
  const settled = settleTextEdits().finally(() => (done = true));
  while (!done) {
    for (const go of requests.splice(0)) go(font);
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
  flushSync();
  return settled;
}

beforeEach(async () => {
  // jsdom has no innerText, which paints a line without exact places
  Object.defineProperty(HTMLElement.prototype, 'innerText', {
    configurable: true,
    set(this: HTMLElement, text: string) {
      this.textContent = text;
    },
  });
  class Observer {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  vi.stubGlobal('ResizeObserver', Observer);
  vi.stubGlobal('IntersectionObserver', Observer);
  vi.stubGlobal('matchMedia', () => Object.assign(new EventTarget(), { matches: false }));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  requests = [];
  vi.stubGlobal('fetch', async () => {
    const font = await new Promise<Uint8Array | null>((resolve) => requests.push(resolve));
    if (!font) throw new TypeError('offline');
    return new Response(font.slice().buffer);
  });
  setFallbackFontSource({ url: `https://fonts.test/${fontNumber++}.ttf` });
  await openDocument('test.pdf');
  mounted.push(mount(App, { target: document.body }));
  mountBoxes();
});
afterEach(async () => {
  await answer(null);
  for (const component of mounted.splice(0)) await unmount(component);
  document.body.replaceChildren();
  detachEditor();
  viewStore.getState().setTool('hand');
  documentStore.getState().close();
  uiStore.setState({ busy: null, errorDialog: null });
  delete (HTMLElement.prototype as { innerText?: string }).innerText;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function openDocument(name: string) {
  await documentStore.getState().openBytes({ name, bytes: SUBSET });
  await enterEditMode();
  readPage(editorStore, 0);
}

function mountBoxes() {
  const app = document.querySelector<HTMLElement>('.pdf-app')!;
  mounted.push(
    mount(EditOverlay, { target: app, props: { pageIndex: 0, cssScale: 1, paintedRevision: 0 } }),
  );
  flushSync();
}
/** The page's boxes drawn anew, as when it scrolls out of view and back. */
async function scrollAwayAndBack() {
  await unmount(mounted.pop()!);
  mountBoxes();
}

const line = (at: number) => editorStore.getState().pages[0]!.runs[at]!;
function focus(at: number): HTMLElement {
  const box = within(document.body).getByTestId(`pdf-editor-run-${line(at).id}`);
  box.focus();
  flushSync();
  return box;
}

/** What a browser does for one key or paste: nothing once a step is cancelled. */
function enter(
  box: HTMLElement,
  inputType: string,
  data = '',
  at = readOverlayText(box).length,
  to = at,
): void {
  const deletes = inputType === 'deleteContentBackward';
  if (
    inputType !== 'insertFromPaste' &&
    !fireEvent.keyDown(box, { key: deletes ? 'Backspace' : data })
  )
    return;
  const init = { bubbles: true, cancelable: true, inputType, data };
  if (!box.dispatchEvent(new InputEvent('beforeinput', init))) return;
  const text = readOverlayText(box);
  box.textContent = text.slice(0, deletes ? at - 1 : at) + data + text.slice(to);
  getSelection()!.collapse(box.firstChild, at + (deletes ? -1 : data.length));
  box.dispatchEvent(new InputEvent('input', { ...init, cancelable: false }));
  flushSync();
}
const type = (box: HTMLElement, text: string) => {
  for (const letter of text) enter(box, 'insertText', letter);
};
function compose(box: HTMLElement, text: string) {
  box.textContent = text;
  fireEvent.input(box, { isComposing: true });
}

const errorText = () => document.querySelector('[data-testid="error-dialog"]')?.textContent;

async function savedText(): Promise<string> {
  const doc = await PdfDocument.open((await currentDocumentBytes())!);
  try {
    return extractPageText(doc, 0);
  } finally {
    doc.dispose();
  }
}

it('every letter typed, pasted or deleted while a font loads is in the text, in order', async () => {
  const before = line(0).text;
  const box = focus(0);
  type(box, ' Wiś');
  expect(uiStore.getState().busy).toBe('textFonts');
  type(box, 'niewskx');
  enter(box, 'deleteContentBackward');
  type(box, 'a');
  enter(box, 'insertFromPaste', ' i Łuk');
  expect(readOverlayText(box)).toBe(`${before} Wiśniewska i Łuk`);
  expect(line(0).text).toBe(`${before} Wi`);
  await answer(NOTO);
  expect(line(0).text).toBe(`${before} Wiśniewska i Łuk`);
  expect(await savedText()).toContain('Wiśniewska i Łuk');
});

it('a box that appears while a font loads has its line, and a letter typed is added to it', async () => {
  const [first, second] = [line(0).text, line(1).text];
  type(focus(0), 'ś');
  await scrollAwayAndBack();
  const box = focus(1);
  expect(readOverlayText(box)).toBe(second);
  type(box, 'x');
  await answer(NOTO);
  expect([line(0).text, line(1).text]).toEqual([`${first}ś`, `${second}x`]);
});

it('a box scrolled away and back while its text waits for a font shows what was typed', async () => {
  const before = line(0).text;
  type(focus(0), 'ś');
  await scrollAwayAndBack();
  const box = focus(0);
  expect(readOverlayText(box)).toBe(`${before}ś`);
  type(box, 'x');
  await answer(NOTO);
  expect([line(0).text, readOverlayText(box)]).toEqual([`${before}śx`, `${before}śx`]);
});

it('two boxes typed in by turns while a font loads both have their text', async () => {
  const [first, second] = [line(0).text, line(1).text];
  type(focus(0), 'ś1');
  type(focus(1), 'é2ł');
  type(focus(0), '3');
  await answer(NOTO);
  expect([line(0).text, line(1).text]).toEqual([`${first}ś13`, `${second}é2ł`]);
});

it('a box left and entered again while its text waits for a font still shows what was typed', async () => {
  const before = line(0).text;
  const box = focus(0);
  type(box, 'ś');
  box.blur();
  flushSync();
  expect(readOverlayText(box)).toBe(`${before}ś`);
  focus(0);
  type(box, 'n');
  await answer(NOTO);
  expect([line(0).text, readOverlayText(box)]).toEqual([`${before}śn`, `${before}śn`]);
});

it('letters typed in the middle keep the caret, and Undo waits for them', async () => {
  const before = line(0).text;
  const box = focus(0);
  enter(box, 'insertText', 'ś', 3);
  enter(box, 'insertText', 'x', 4);
  fireEvent.keyDown(box, { key: 'z', ctrlKey: true, code: 'KeyZ' });
  expect(readOverlayText(box)).toBe(`${before.slice(0, 3)}śx${before.slice(3)}`);
  const range = document.createRange();
  range.selectNodeContents(box);
  range.setEnd(getSelection()!.anchorNode!, getSelection()!.anchorOffset);
  expect(range.toString()).toHaveLength(5);
  const undone = undoEditorOp();
  await answer(NOTO);
  await undone;
  while (editorStore.history.canUndo) editorStore.undo();
  flushSync();
  expect(line(0).text).toBe(before);
  while (editorStore.history.canRedo) editorStore.redo();
  expect(line(0).text).toBe(`${before.slice(0, 3)}śx${before.slice(3)}`);
});

it('a word composed while a font loads is in the text', async () => {
  const before = line(0).text;
  const box = focus(0);
  type(box, 'ś');
  fireEvent.compositionStart(box);
  compose(box, `${before}śé`);
  compose(box, `${before}śéa`);
  fireEvent.compositionEnd(box);
  await answer(NOTO);
  expect(line(0).text).toBe(`${before}śéa`);
});

it('a word an input method composes while the font arrives goes on', async () => {
  const before = line(0).text;
  const box = focus(0);
  type(box, 'ś');
  fireEvent.compositionStart(box);
  compose(box, `${before}śn`);
  await answer(NOTO);
  expect(readOverlayText(box)).toBe(`${before}śn`);
  compose(box, `${before}śni`);
  fireEvent.compositionEnd(box);
  flushSync();
  await settleTextEdits();
  expect([line(0).text, readOverlayText(box)]).toEqual([`${before}śni`, `${before}śni`]);
});

it('another document opened while a font loads has its own text only', async () => {
  type(focus(0), 'śq');
  await unmount(mounted.pop()!);
  await openDocument('other.pdf');
  mountBoxes();
  const before = line(0).text;
  const box = focus(0);
  expect(readOverlayText(box)).toBe(before);
  type(box, 'śb');
  await answer(NOTO);
  expect([line(0).text, readOverlayText(box)]).toEqual([`${before}śb`, `${before}śb`]);
  expect(uiStore.getState()).toMatchObject({ busy: null, errorDialog: null });
});

it('a font that cannot be had: the message says so as the box goes back to the text of the document', async () => {
  const before = line(0).text;
  const box = focus(0);
  type(box, 'aśni');
  expect(await answer(null)).toBe(false);
  expect(errorText()).toContain('so they were left out: ś');
  expect(errorText()).not.toContain('not applied');
  expect([line(0).text, readOverlayText(box)]).toEqual([`${before}ani`, `${before}ani`]);
  flushSync(() => uiStore.getState().clearError());
  expect(document.activeElement).toBe(box);
  type(box, 'b');
  await settleTextEdits();
  expect([line(0).text, readOverlayText(box)]).toEqual([`${before}anib`, `${before}anib`]);
  type(box, 'ś');
  await answer(NOTO);
  expect(await savedText()).toContain('anibś');
});

it('a font that cannot be had takes out only the letters that need it', async () => {
  const before = line(0).text;
  const box = focus(0);
  type(box, 'aśnieg i Łuk');
  await answer(null);
  expect(errorText()).toContain('so they were left out: ś Ł');
  const kept = `${before}anieg i uk`;
  expect([line(0).text, readOverlayText(box)]).toEqual([kept, kept]);
  expect(await savedText()).toContain('anieg i uk');
});

it('a font that cannot be had: what would take the place of text is not put in, and the text stays', async () => {
  const before = line(0).text;
  const box = focus(0);
  enter(box, 'insertText', 'śnieg, 2024', 1, 3);
  type(box, 'x');
  await answer(null);
  expect(errorText()).toContain('The edit was not applied');
  expect([line(0).text, readOverlayText(box)]).toEqual([before, before]);
});

it('letters the line already has stay when a font cannot be had', async () => {
  type(focus(0), 'ś');
  await answer(NOTO);
  const before = line(0).text;
  // a new session, in which no font is there
  setFallbackFontSource({ url: `https://fonts.test/${fontNumber++}.ttf` });
  type(focus(0), 'xłśz');
  await answer(null);
  expect(line(0).text).toBe(`${before}xśz`);
  expect(errorText()).toContain('left out: ł');
  expect(errorText()).not.toContain('ł ś');
  expect((await savedText()).replaceAll('\r\n', '\n')).toContain(`${before}xśz`);
});

it('a box left before the font fails goes back to the text of the document with the message', async () => {
  const before = line(0).text;
  const box = focus(0);
  type(box, 'ś');
  box.blur();
  flushSync();
  expect(uiStore.getState().errorDialog).toBeNull();
  expect(readOverlayText(box)).toBe(`${before}ś`);
  await answer(null);
  expect(uiStore.getState().errorDialog).not.toBeNull();
  expect(readOverlayText(box)).toBe(before);
});
