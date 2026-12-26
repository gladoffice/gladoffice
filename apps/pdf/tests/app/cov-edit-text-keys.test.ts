// SPDX-License-Identifier: Apache-2.0
// Coverage: the edit-mode keys and clipboard, and Ctrl+C outside edit mode, with the real
// listeners on a real document: the run model, Undo and (where it persists) the saved PDF.
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import { listenEditorHotkeys } from '@/app/editor/editor-hotkeys';
import { listenKeyboardShortcuts } from '@/app/hooks/keyboardShortcuts';
import { listenEditorKeyboardShortcuts } from '@/app/editor/hooks/editorKeyboardShortcuts';
import {
  currentDocumentBytes,
  detachEditor,
  editorStore,
  enterEditMode,
  isEditing,
} from '@/app/editor/editorSession';
import { documentStore } from '@/app/stores/documentStore';
import { viewStore } from '@/app/stores/viewStore';
import { annotationStore } from '@/app/stores/annotationStore';
import { convertActions } from '@/app/convert/convertActions';
import { readPage } from '@/engine/text/session';
import { setFallbackFontSource } from '@/engine/text/config';
import { InsertImageCommand } from '@/engine/text/commands/InsertImageCommand';
import { SetColourCommand } from '@/engine/text/commands/SetColourCommand';
import { PdfDocument } from '@/engine/pdfium/document';
import { extractPageText } from '@/engine/pdfium/text';
import type { EditorStore } from '@/engine/text/store/EditorStore';

const SUBSET = new Uint8Array(readFileSync('tests/fixtures/subset-fonts.pdf'));
const MANY = new Uint8Array(readFileSync('tests/fixtures/stirling/many-pages-sample.pdf'));
const FOX = 'The quick brown fox jumps over the lazy dog.';
const PACK = 'Pack my box with five dozen liquor jugs. 0123456789';

const stops: Array<() => void> = [];
beforeEach(() => {
  setFallbackFontSource({
    bytes: new Uint8Array(readFileSync('assets/fonts/NotoSans-Regular.ttf')),
  });
});
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  document.body.replaceChildren();
  detachEditor();
  viewStore.getState().setTool('hand');
  annotationStore.getState().setFindOpen(false);
  annotationStore.getState().setTextSelection(null);
  annotationStore.getState().setImageSelection(null);
  documentStore.getState().close();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Open a document in edit mode with the editor's keys installed before the viewer's. */
async function editing(bytes = SUBSET) {
  await documentStore.getState().openBytes({ name: 'test.pdf', bytes });
  await enterEditMode();
  readPage(editorStore, 0);
  stops.push(listenEditorHotkeys(), listenKeyboardShortcuts());
}

function press(key: string, init: KeyboardEventInit = {}, target: EventTarget = document.body) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}
const runs = () => editorStore.getState().pages[0]!.runs;
/** A focused editable box: where the caret is while a run's text is edited. */
function focusedEditable(): HTMLElement {
  const el = document.body.appendChild(document.createElement('div'));
  el.setAttribute('contenteditable', 'true');
  el.tabIndex = 0;
  el.focus();
  expect(document.activeElement).toBe(el);
  return el;
}
const runWith = (text: string) => runs().find((r) => r.text.includes(text));
/** Undo and Redo through the keys run asynchronously (undoEditorOp is async). */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

async function savedText(): Promise<string> {
  const bytes = (await currentDocumentBytes())!;
  const doc = await PdfDocument.open(bytes);
  try {
    return extractPageText(doc, 0);
  } finally {
    doc.dispose();
  }
}

describe('PDF edit-mode keys', () => {
  it('Delete removes the selected run, Ctrl+Z restores it, and the saved PDF lacks it', async () => {
    await editing();
    const fox = runWith(FOX)!;
    editorStore.selection.selectOne(fox.id);
    expect(press('Delete').defaultPrevented).toBe(true);
    expect(runWith(FOX)).toBeUndefined();
    expect(runWith(PACK)).toBeDefined();
    expect(editorStore.selection.value.runIds).toEqual([]);
    expect(press('z', { ctrlKey: true }).defaultPrevented).toBe(true);
    await settle();
    expect(runWith(FOX)?.text).toBe(FOX);
    editorStore.selection.selectOne(runWith(FOX)!.id);
    press('Delete');
    const text = await savedText();
    expect(text).not.toContain('quick brown fox');
    expect(text).toContain('Pack my box');
  });

  it('Delete with nothing selected, or with the caret in a run, deletes nothing', async () => {
    await editing();
    expect(press('Delete').defaultPrevented).toBe(false);
    const editable = focusedEditable();
    editorStore.selection.selectOne(runWith(FOX)!.id);
    expect(press('Delete', {}, editable).defaultPrevented).toBe(false);
    expect(runs()).toHaveLength(3);
  });

  it('Escape clears the selection, a second Escape leaves edit mode, and in Add text it returns to editing', async () => {
    await editing();
    viewStore.getState().setTool('addText');
    press('Escape');
    expect(viewStore.getState().tool).toBe('edit');
    editorStore.selection.selectOne(runWith(FOX)!.id);
    press('Escape');
    expect(editorStore.selection.value.runIds).toEqual([]);
    expect(isEditing()).toBe(true);
    press('Escape');
    expect(isEditing()).toBe(false);
    expect(viewStore.getState().tool).toBe('hand');
  });

  it('Ctrl+Y redoes the undone edit in edit mode', async () => {
    await editing();
    const fox = runWith(FOX)!;
    const red = { r: 255, g: 0, b: 0, a: 255 };
    editorStore.dispatch(new SetColourCommand({ pageIndex: 0, runId: fox.id, nextFill: red }));
    press('z', { ctrlKey: true });
    await settle();
    expect(runWith(FOX)!.fill).toEqual({ r: 0, g: 0, b: 0, a: 255 });
    expect(press('y', { ctrlKey: true }).defaultPrevented).toBe(true);
    await settle();
    expect(runWith(FOX)!.fill).toEqual(red);
    press('z', { ctrlKey: true });
    await settle();
    press('z', { ctrlKey: true, shiftKey: true });
    await settle();
    expect(runWith(FOX)!.fill).toEqual(red);
  });

  it('edit-mode letters work on a layout without Latin letters, and AltGr still types its letter', async () => {
    await editing();
    expect(press('ф', { code: 'KeyA', ctrlKey: true }).defaultPrevented).toBe(true);
    expect(editorStore.selection.value.runIds).toHaveLength(runs().length);
    const all = runs().length;
    editorStore.selection.selectOne(runWith(FOX)!.id);
    press('Delete');
    expect(runs()).toHaveLength(all - 1);
    // Polish AltGr+Z types ż; some systems report AltGr as Ctrl+Alt
    press('ż', { code: 'KeyZ', ctrlKey: true, altKey: true });
    await settle();
    expect(runs()).toHaveLength(all - 1);
    press('я', { code: 'KeyZ', ctrlKey: true });
    await settle();
    expect(runs()).toHaveLength(all);
    vi.useFakeTimers();
    editorStore.selection.selectOne(runWith(FOX)!.id);
    press('с', { code: 'KeyC', ctrlKey: true });
    const sink = document.getElementById('pdf-editor-clipboard-sink') as HTMLTextAreaElement;
    expect(sink.value).toBe(FOX);
    vi.runAllTimers();
  });

  it('Ctrl+D duplicates the selected run, selects the copy, and Ctrl+Z removes it', async () => {
    await editing();
    const fox = runWith(FOX)!;
    editorStore.selection.selectOne(fox.id);
    expect(press('d', { ctrlKey: true }).defaultPrevented).toBe(true);
    const copies = runs().filter((r) => r.text === FOX);
    expect(copies).toHaveLength(2);
    const copy = copies.find((r) => r.id !== fox.id)!;
    expect(editorStore.selection.value.runIds).toEqual([copy.id]);
    expect(copy.matrix.e).toBeCloseTo(fox.matrix.e + 12, 3);
    const occurrences = (text: string) => text.split('quick brown fox').length - 1;
    // the saved PDF carries both copies
    expect(occurrences(await savedText())).toBe(2);
    press('z', { ctrlKey: true });
    await settle();
    expect(runs().filter((r) => r.text === FOX)).toHaveLength(1);
    expect(occurrences(await savedText())).toBe(1);
    press('z', { ctrlKey: true, shiftKey: true });
    await settle();
    expect(runs().filter((r) => r.text === FOX)).toHaveLength(2);
    expect(occurrences(await savedText())).toBe(2);
  });

  it('Ctrl+A selects every run of every page, but not while the caret is in a run', async () => {
    await editing(MANY);
    expect(editorStore.getState().pageCount).toBeGreaterThan(1);
    expect(press('a', { ctrlKey: true }).defaultPrevented).toBe(true);
    const all = editorStore.getState().pages.flatMap((p) => p.runs.map((r) => r.id));
    expect(editorStore.getState().pages[1]!.runs.length).toBeGreaterThan(0);
    expect([...editorStore.selection.value.runIds].sort()).toEqual([...all].sort());
    editorStore.selection.clear();
    const editable = focusedEditable();
    expect(press('a', { ctrlKey: true }, editable).defaultPrevented).toBe(false);
    expect(editorStore.selection.value.runIds).toEqual([]);
  });

  it('Ctrl+M merges the selected runs into one paragraph; with one run selected the key is left alone', async () => {
    await editing();
    const fox = runWith(FOX)!;
    const pack = runWith(PACK)!;
    editorStore.selection.selectOne(fox.id);
    expect(press('m', { ctrlKey: true }).defaultPrevented).toBe(false);
    editorStore.selection.selectMany([fox.id, pack.id]);
    expect(press('m', { ctrlKey: true }).defaultPrevented).toBe(true);
    expect(runs()).toHaveLength(2);
    expect(runWith(FOX)!.text).toBe(`${FOX}\n${PACK}`);
    press('z', { ctrlKey: true });
    await settle();
    expect(runs()).toHaveLength(3);
  });

  it('edit mode leaves Ctrl+G, F3, F1 and ? to the browser and Ctrl+F opens the Find bar', async () => {
    await editing();
    for (const [key, init] of [
      ['g', { ctrlKey: true }],
      ['g', { ctrlKey: true, shiftKey: true }],
      ['F3', {}],
      ['F3', { shiftKey: true }],
      ['F1', {}],
      ['?', { shiftKey: true }],
    ] as const) {
      expect(press(key, init).defaultPrevented, `${key} ${JSON.stringify(init)}`).toBe(false);
    }
    expect(annotationStore.getState().findOpen).toBe(false);
    expect(press('f', { ctrlKey: true }).defaultPrevented).toBe(true);
    expect(annotationStore.getState().findOpen).toBe(true);
  });

  // The viewer's page keys keep working in edit mode (pdf-reading-ui.md, Edit-mode keys).
  it('Page Down and Ctrl+End move to the next and the last page in edit mode', async () => {
    await editing(MANY);
    const stage = document.body.appendChild(document.createElement('div'));
    stage.dataset.testid = 'page-stage';
    Object.defineProperty(stage, 'clientHeight', { value: 800 });
    const pages = editorStore.getState().pages.map((p) => {
      const el = stage.appendChild(document.createElement('div'));
      el.dataset.testid = `page-${p.pageIndex}`;
      el.scrollIntoView = vi.fn();
      return el;
    });
    const before = { page: viewStore.getState().currentPage, scroll: stage.scrollTop };
    expect(press('PageDown').defaultPrevented).toBe(true);
    const moved =
      viewStore.getState().currentPage !== before.page ||
      stage.scrollTop !== before.scroll ||
      pages.some((p) => vi.mocked(p.scrollIntoView).mock.calls.length > 0);
    expect(moved).toBe(true);
    expect(press('End', { ctrlKey: true }).defaultPrevented).toBe(true);
  });

  it('Page Down with the caret in a text run stays with the text in edit mode', async () => {
    await editing(MANY);
    const stage = document.body.appendChild(document.createElement('div'));
    stage.dataset.testid = 'page-stage';
    Object.defineProperty(stage, 'clientHeight', { value: 800 });
    const box = focusedEditable();
    const before = { page: viewStore.getState().currentPage, scroll: stage.scrollTop };
    for (const [key, init] of [
      ['PageDown', {}],
      ['End', {}],
      ['End', { ctrlKey: true }],
    ] as const) {
      expect(press(key, init, box).defaultPrevented, `${key} ${JSON.stringify(init)}`).toBe(false);
    }
    expect(viewStore.getState().currentPage).toBe(before.page);
    expect(stage.scrollTop).toBe(before.scroll);
  });

  it('Ctrl+S ends the text edit in progress before it asks for the save', () => {
    const order: string[] = [];
    const store = { selection: { value: { runIds: [], imageIds: [] } } } as unknown as EditorStore;
    stops.push(
      listenEditorKeyboardShortcuts({
        store,
        onUndo: () => {},
        onRedo: () => {},
        onSave: () => order.push('save'),
        onDelete: () => {},
        onDuplicate: () => {},
        onSelectAll: () => {},
        onEscape: () => {},
        onMergeSelection: () => {},
      }),
    );
    const run = focusedEditable();
    run.addEventListener('blur', () => order.push('blur'));
    expect(press('s', { ctrlKey: true }, run).defaultPrevented).toBe(true);
    expect(order).toEqual(['blur', 'save']);
  });
});

describe('PDF edit-mode clipboard', () => {
  it('Ctrl+C copies the selected runs through the clipboard sink and leaves them in place', async () => {
    await editing();
    vi.useFakeTimers();
    editorStore.selection.selectMany([runWith(FOX)!.id, runWith(PACK)!.id]);
    expect(press('c', { ctrlKey: true }).defaultPrevented).toBe(false);
    const sink = document.getElementById('pdf-editor-clipboard-sink') as HTMLTextAreaElement;
    expect(sink.value).toBe(`${FOX}\n${PACK}`);
    expect(document.activeElement).toBe(sink);
    expect(sink.selectionStart).toBe(0);
    expect(sink.selectionEnd).toBe(sink.value.length);
    vi.runAllTimers();
    expect(sink.value).toBe('');
    expect(document.activeElement).not.toBe(sink);
    expect(runs()).toHaveLength(3);
  });

  it('Ctrl+X deletes the selected run once the browser has cut the text, and Ctrl+Z restores it', async () => {
    await editing();
    vi.useFakeTimers();
    editorStore.selection.selectOne(runWith(FOX)!.id);
    press('x', { ctrlKey: true });
    const sink = document.getElementById('pdf-editor-clipboard-sink') as HTMLTextAreaElement;
    expect(sink.value).toBe(FOX);
    sink.dispatchEvent(new Event('cut', { bubbles: true }));
    vi.runAllTimers();
    expect(runWith(FOX)).toBeUndefined();
    vi.useRealTimers();
    press('z', { ctrlKey: true });
    await settle();
    expect(runWith(FOX)?.text).toBe(FOX);
  });

  it('a delayed Cut leaves a newly selected run alone', async () => {
    await editing();
    vi.useFakeTimers();
    editorStore.selection.selectOne(runWith(FOX)!.id);
    press('x', { ctrlKey: true });
    document
      .getElementById('pdf-editor-clipboard-sink')!
      .dispatchEvent(new Event('cut', { bubbles: true }));
    editorStore.selection.selectOne(runWith(PACK)!.id);
    vi.runAllTimers();
    expect(runWith(PACK)).toBeDefined();
  });

  it('Ctrl+X keeps the run when the browser did not cut (nothing reached the clipboard)', async () => {
    await editing();
    vi.useFakeTimers();
    editorStore.selection.selectOne(runWith(FOX)!.id);
    press('x', { ctrlKey: true });
    vi.runAllTimers();
    expect(runWith(FOX)?.text).toBe(FOX);
  });

  /** a picture on the first page, chosen (with a run, when asked) */
  function withPicture(run?: string) {
    const picture = { pageIndex: 0, x: 40, y: 40, width: 20, height: 20 };
    const rgba = new Uint8ClampedArray(16).fill(255);
    editorStore.dispatch(
      new InsertImageCommand({ ...picture, rgba, pixelWidth: 2, pixelHeight: 2 }),
    );
    const id = pictures()[0]!.id;
    editorStore.selection.set({
      runIds: run ? [runWith(run)!.id] : [],
      imageIds: [id],
      caret: null,
    });
  }
  const pictures = () => editorStore.getState().pages[0]!.images;

  it('Ctrl+X on a picture writes it to the clipboard before it goes, and keeps it when refused', async () => {
    await editing();
    withPicture();
    const write = vi.fn(async (_items: unknown[]): Promise<void> => {
      throw new Error('refused');
    });
    vi.stubGlobal('navigator', { ...navigator, clipboard: { write } });
    vi.stubGlobal(
      'ClipboardItem',
      class {
        constructor(readonly data: Record<string, Promise<Blob>>) {}
      },
    );
    press('x', { ctrlKey: true });
    await vi.waitFor(() => expect(write).toHaveBeenCalledTimes(1));
    await settle();
    expect(pictures()).toHaveLength(1);

    let written: Blob | undefined;
    write.mockImplementation(async ([item]) => {
      written = await (item as { data: Record<string, Promise<Blob>> }).data['image/png'];
      expect(pictures()).toHaveLength(1);
    });
    press('x', { ctrlKey: true });
    await vi.waitFor(() => expect(pictures()).toHaveLength(0));
    expect(written!.size).toBeGreaterThan(50);
    press('z', { ctrlKey: true });
    await settle();
    expect(pictures()).toHaveLength(1);
  });

  it('Ctrl+X never deletes text added to the selection during the picture write', async () => {
    await editing();
    withPicture();
    const write = vi.fn(async () => {});
    vi.stubGlobal('navigator', { ...navigator, clipboard: { write } });
    vi.stubGlobal('ClipboardItem', class {});
    press('x', { ctrlKey: true });
    expect(write).toHaveBeenCalledOnce();
    editorStore.selection.toggle(runWith(FOX)!.id);
    await write.mock.results[0]!.value;
    expect(runWith(FOX)).toBeDefined();
    expect(pictures()).toHaveLength(1);
  });

  it('Ctrl+X on text and a picture together cuts the text and keeps the picture', async () => {
    await editing();
    vi.useFakeTimers();
    withPicture(FOX);
    press('x', { ctrlKey: true });
    const sink = document.getElementById('pdf-editor-clipboard-sink')!;
    sink.dispatchEvent(new Event('cut', { bubbles: true }));
    vi.runAllTimers();
    expect(runWith(FOX)).toBeUndefined();
    expect(pictures()).toHaveLength(1);
  });

  function paste(text: string, target: EventTarget) {
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', {
      value: { getData: (type: string) => (type === 'text/plain' ? text : '') },
    });
    target.dispatchEvent(event);
    return event;
  }

  it('Ctrl+V pastes text as a new selected run on the current page, Undo removes it, the saved PDF has it', async () => {
    await editing();
    press('v', { ctrlKey: true });
    const sink = document.getElementById('pdf-editor-clipboard-sink') as HTMLTextAreaElement;
    expect(document.activeElement).toBe(sink);
    expect(paste('Pasted words', sink).defaultPrevented).toBe(true);
    await vi.waitFor(() => expect(runWith('Pasted words')).toBeDefined());
    const pasted = runWith('Pasted words')!;
    expect(pasted.text).toBe('Pasted words');
    expect(editorStore.selection.value.runIds).toEqual([pasted.id]);
    // The clipboard sink hands focus back after the keystroke.
    await settle();
    press('z', { ctrlKey: true });
    await settle();
    expect(runWith('Pasted words')).toBeUndefined();
    press('v', { ctrlKey: true });
    paste('Pasted words', sink);
    await vi.waitFor(() => expect(runWith('Pasted words')).toBeDefined());
    expect(await savedText()).toContain('Pasted words');
  });

  it('Ctrl+Shift+V pastes plain text, trimmed, and a caret in a run keeps the native paste', async () => {
    await editing();
    press('v', { ctrlKey: true, shiftKey: true });
    const sink = document.getElementById('pdf-editor-clipboard-sink') as HTMLTextAreaElement;
    paste('  Plain words\r\n', sink);
    await vi.waitFor(() => expect(runWith('Plain words')).toBeDefined());
    expect(runWith('Plain words')!.text).toBe('Plain words');
    const editable = focusedEditable();
    const count = runs().length;
    expect(paste('Native', editable).defaultPrevented).toBe(false);
    expect(runs()).toHaveLength(count);
  });
});

describe('PDF Ctrl+C outside edit mode', () => {
  async function viewing() {
    await documentStore.getState().openBytes({ name: 'test.pdf', bytes: SUBSET });
    viewStore.getState().setTool('select');
    stops.push(listenKeyboardShortcuts());
  }

  it('copies the selected page text to the clipboard', async () => {
    await viewing();
    const writeText = vi.fn(async () => {});
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    const text = extractPageText(documentStore.getState().doc!, 0);
    const start = text.indexOf('quick');
    annotationStore.getState().setTextSelection({ pageIndex: 0, start, count: 15 });
    expect(press('c', { ctrlKey: true }).defaultPrevented).toBe(true);
    expect(writeText).toHaveBeenCalledWith('quick brown fox');
  });

  it('copies the selected image with the Select tool', async () => {
    await viewing();
    const copyImage = vi.spyOn(convertActions, 'copyImage').mockResolvedValue(true);
    annotationStore.getState().setImageSelection({
      pageIndex: 0,
      objectIndex: 4,
      bounds: { left: 0, bottom: 0, right: 10, top: 10 },
      revision: documentStore.getState().revision,
    });
    expect(press('c', { ctrlKey: true }).defaultPrevented).toBe(true);
    expect(copyImage).toHaveBeenCalledWith(0, 4);
  });

  it('leaves Ctrl+C alone with nothing selected or in a text field', async () => {
    await viewing();
    const writeText = vi.fn(async () => {});
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    expect(press('c', { ctrlKey: true }).defaultPrevented).toBe(false);
    annotationStore.getState().setTextSelection({ pageIndex: 0, start: 0, count: 3 });
    const input = document.body.appendChild(document.createElement('input'));
    expect(press('c', { ctrlKey: true }, input).defaultPrevented).toBe(false);
    expect(writeText).not.toHaveBeenCalled();
  });
});
