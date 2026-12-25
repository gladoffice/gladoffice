// SPDX-License-Identifier: Apache-2.0
// Coverage: Add text (a click on the page in the add-text tool) and Ctrl+drag of a text run,
// through the real edit overlay: the run model, Undo and the saved PDF.
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, within } from '@testing-library/dom';
import { flushSync, mount, unmount } from 'svelte';
import '../engine/helpers/pdfium';
import EditOverlay from '@/app/editor/components/EditOverlay.svelte';
import {
  currentDocumentBytes,
  detachEditor,
  editorStore,
  enterEditMode,
} from '@/app/editor/editorSession';
import { documentStore } from '@/app/stores/documentStore';
import { viewStore } from '@/app/stores/viewStore';
import { undoEditorOp } from '@/app/document/runDocumentOp';
import { openForEditing, readPage } from '@/engine/text/session';
import { setFallbackFontSource } from '@/engine/text/config';
import { PdfDocument } from '@/engine/pdfium/document';
import { extractPageText } from '@/engine/pdfium/text';
import { initI18n } from '@/app/i18n.svelte';
import { ReflowWrapCommand } from '@/engine/text/commands/ReflowWrapCommand';
import { measureMaxLineWidth } from '@/engine/text/util/textMetrics';

// jsdom has no canvas to measure text: the Wrap test says how wide the edited text is.
vi.mock('@/engine/text/util/textMetrics', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/engine/text/util/textMetrics')>();
  return { ...original, measureMaxLineWidth: vi.fn(original.measureMaxLineWidth) };
});

const SUBSET = new Uint8Array(readFileSync('tests/fixtures/subset-fonts.pdf'));
const FOX = 'The quick brown fox jumps over the lazy dog.';

const mounted: ReturnType<typeof mount>[] = [];
beforeEach(async () => {
  vi.stubGlobal('PointerEvent', MouseEvent);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  setFallbackFontSource({
    bytes: new Uint8Array(readFileSync('assets/fonts/NotoSans-Regular.ttf')),
  });
  await initI18n();
  await documentStore.getState().openBytes({ name: 'test.pdf', bytes: SUBSET });
  await enterEditMode();
  readPage(editorStore, 0);
});
afterEach(async () => {
  for (const component of mounted.splice(0)) await unmount(component);
  document.body.replaceChildren();
  detachEditor();
  editorStore.setWidthMode('grow');
  viewStore.getState().setTool('hand');
  documentStore.getState().close();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function showOverlay() {
  const target = document.body.appendChild(document.createElement('div'));
  mounted.push(
    mount(EditOverlay, { target, props: { pageIndex: 0, cssScale: 1, paintedRevision: 0 } }),
  );
  flushSync();
  return within(target);
}
const runs = () => editorStore.getState().pages[0]!.runs;

async function savedPage() {
  const bytes = (await currentDocumentBytes())!;
  const plain = await PdfDocument.open(bytes);
  const session = await openForEditing(bytes);
  try {
    return { text: extractPageText(plain, 0), runs: readPage(session.store, 0).runs };
  } finally {
    plain.dispose();
    session.pdf.dispose();
  }
}

it('Add text: a click on the page inserts "New text" there, selects it and returns to editing; Undo removes it', async () => {
  viewStore.getState().setTool('addText');
  const ui = showOverlay();
  const page = editorStore.getState().pages[0]!;
  const overlay = ui.getByTestId('edit-overlay-0');
  // jsdom lays the overlay out at (0, 0): the click is 100 pt right and 300 pt down the page.
  flushSync(() => fireEvent.click(overlay, { clientX: 100, clientY: 300 }));
  const added = runs().find((r) => r.text === 'New text');
  expect(added).toBeDefined();
  expect(added!.matrix.e).toBeCloseTo(100, 3);
  expect(added!.matrix.f).toBeCloseTo(page.height - 300, 3);
  expect(editorStore.selection.value.runIds).toEqual([added!.id]);
  expect(viewStore.getState().tool).toBe('edit');
  expect(await undoEditorOp()).toBe(true);
  expect(runs().some((r) => r.text === 'New text')).toBe(false);
  // Inserted again, it reaches the saved PDF.
  viewStore.getState().setTool('addText');
  flushSync();
  flushSync(() => fireEvent.click(overlay, { clientX: 100, clientY: 300 }));
  const saved = await savedPage();
  expect(saved.text).toContain('New text');
  const reread = saved.runs.find((r) => r.text === 'New text')!;
  expect(reread.matrix.e).toBeCloseTo(100, 0);
  expect(reread.matrix.f).toBeCloseTo(page.height - 300, 0);
});

it('a click on the page outside the add-text tool inserts nothing', () => {
  viewStore.getState().setTool('edit');
  const ui = showOverlay();
  const before = runs().length;
  flushSync(() =>
    fireEvent.click(ui.getByTestId('edit-overlay-0'), { clientX: 100, clientY: 300 }),
  );
  expect(runs()).toHaveLength(before);
});

it('Ctrl+drag of a text run moves it by the drag distance, Undo moves it back, the saved PDF has it moved', async () => {
  viewStore.getState().setTool('edit');
  const ui = showOverlay();
  const fox = runs().find((r) => r.text === FOX)!;
  const box = ui.getByTestId(`pdf-editor-run-${fox.id}`);
  fireEvent.pointerDown(box, { ctrlKey: true, clientX: 10, clientY: 10 });
  window.dispatchEvent(new MouseEvent('pointermove', { clientX: 60, clientY: 40 }));
  flushSync(() => window.dispatchEvent(new MouseEvent('pointerup', { clientX: 60, clientY: 40 })));
  // Screen y runs down, PDF y runs up: 50 px right, 30 px down at scale 1.
  const moved = runs().find((r) => r.id === fox.id)!;
  expect(moved.bounds.x).toBeCloseTo(fox.bounds.x + 50, 3);
  expect(moved.bounds.y).toBeCloseTo(fox.bounds.y - 30, 3);
  expect(await undoEditorOp()).toBe(true);
  const back = runs().find((r) => r.id === fox.id)!;
  expect(back.bounds.x).toBeCloseTo(fox.bounds.x, 3);
  expect(back.bounds.y).toBeCloseTo(fox.bounds.y, 3);
  fireEvent.pointerDown(ui.getByTestId(`pdf-editor-run-${fox.id}`), {
    ctrlKey: true,
    clientX: 10,
    clientY: 10,
  });
  window.dispatchEvent(new MouseEvent('pointermove', { clientX: 60, clientY: 40 }));
  flushSync(() => window.dispatchEvent(new MouseEvent('pointerup', { clientX: 60, clientY: 40 })));
  const reread = (await savedPage()).runs.find((r) => r.text === FOX)!;
  expect(reread.bounds.x).toBeCloseTo(fox.bounds.x + 50, 0);
  expect(reread.bounds.y).toBeCloseTo(fox.bounds.y - 30, 0);
});

it('Wrap: on rewraps an edited run that outgrew its box when the edit ends', async () => {
  viewStore.getState().setTool('edit');
  editorStore.setWidthMode('wrap');
  const ui = showOverlay();
  const fox = runs().find((r) => r.text === FOX)!;
  const box = ui.getByTestId(`pdf-editor-run-${fox.id}`);
  Object.defineProperty(box, 'innerText', {
    set(text: string) {
      this.textContent = text;
    },
  });
  const dispatch = vi.spyOn(editorStore, 'dispatch');
  box.focus();
  flushSync();
  box.textContent = `${FOX} And then it ran far past the edge of its box.`;
  flushSync(() => fireEvent.input(box));
  await vi.waitFor(() => expect(runs().find((r) => r.id === fox.id)!.text).toContain('far past'));
  vi.mocked(measureMaxLineWidth).mockReturnValue(fox.bounds.width * 3);
  flushSync(() => box.blur());
  await vi.waitFor(() =>
    expect(dispatch.mock.calls.some(([cmd]) => cmd instanceof ReflowWrapCommand)).toBe(true),
  );
  const wrap = dispatch.mock.calls.map(([cmd]) => cmd).find((c) => c instanceof ReflowWrapCommand)!;
  // It wraps to the box the run had, at scale 1 (one CSS pixel per point).
  expect((wrap as unknown as { maxWidthPt: number }).maxWidthPt).toBeCloseTo(fox.bounds.width, 0);
});

it.each(['while typing', 'when the edit ends'])(
  "Wrap: off breaks lines that an edit joined within the paragraph's width, %s",
  async (when) => {
    const bytes = new Uint8Array(readFileSync('tests/fixtures/libreoffice-paragraphs.pdf'));
    await documentStore.getState().openBytes({ name: 'paragraphs.pdf', bytes });
    await enterEditMode();
    readPage(editorStore, 0);
    viewStore.getState().setTool('edit');
    const ui = showOverlay();
    const { id, text, bounds } = runs().find((r) => r.text.startsWith('The board'))!;
    const run = () => runs().find((r) => r.id === id)!;
    const longest = (of: string) => Math.max(...of.split('\n').map((line) => line.length));
    vi.mocked(measureMaxLineWidth).mockImplementation(
      (of) => (longest(of) / longest(text)) * bounds.width,
    );
    const box = ui.getByTestId(`pdf-editor-run-${id}`);
    Object.defineProperty(box, 'innerText', {
      set(value: string) {
        this.textContent = value;
      },
    });
    box.focus();
    flushSync();
    // the first letter replaces the selected words, the others follow it
    for (const typed of ['w', 'we have agreed']) {
      box.textContent = text.replace('the members\nagreed', typed);
      flushSync(() => fireEvent.input(box));
    }
    if (when === 'when the edit ends') flushSync(() => box.blur());
    await vi.waitFor(() => expect(run().text.split('\n')).toHaveLength(3), 3000);
    expect(run().text.replace(/\n/g, ' ')).toBe(
      text.replace('the members\nagreed', 'we have agreed').replace(/\n/g, ' '),
    );
    // its first word goes up when there is room for it
    expect(text.split('\n')[2]).toContain(run().text.split('\n')[2]);
    expect(run().text.split('\n')[2]).toMatch(/^(chair )?thanked/);
    expect(run().bounds.width).toBeLessThan(bounds.width + 1);
    expect(await undoEditorOp()).toBe(true);
    expect(run().text).toBe(text);
  },
);

it('Wrap: off leaves an edited run that outgrew its box as it is', async () => {
  viewStore.getState().setTool('edit');
  editorStore.setWidthMode('grow');
  const ui = showOverlay();
  const fox = runs().find((r) => r.text === FOX)!;
  const box = ui.getByTestId(`pdf-editor-run-${fox.id}`);
  const dispatch = vi.spyOn(editorStore, 'dispatch');
  box.focus();
  flushSync();
  box.textContent = `${FOX} And then it ran far past the edge of its box.`;
  flushSync(() => fireEvent.input(box));
  vi.mocked(measureMaxLineWidth).mockReturnValue(fox.bounds.width * 3);
  flushSync(() => box.blur());
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(dispatch.mock.calls.some(([cmd]) => cmd instanceof ReflowWrapCommand)).toBe(false);
});
