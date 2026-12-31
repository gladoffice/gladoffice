// SPDX-License-Identifier: Apache-2.0
// What the person does while a typed change is made in the PDFium worker
// (docs/spec/editors/pdf.md, One after the other).
import '../engine/helpers/pdfium';
import { randomBytes } from 'node:crypto';
import { fireEvent } from '@testing-library/dom';
import { flushSync } from 'svelte';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { numberedPages } from '../engine/helpers/page-tools';
import { command } from './helpers/commands';
import { FakePdfiumWorker, stubPdfiumWorker } from './helpers/pdfium-worker';
import { cleanupSvelte, renderSvelte } from './svelte-render';
import { annotationActions, pageAnnotations, placeOf } from '@/app/annotations/annotationActions';
import BookmarksPanel from '@/app/components/panels/BookmarksPanel.svelte';
import CommentsPanel from '@/app/components/panels/CommentsPanel.svelte';
import AnnotLayer from '@/app/components/stage/AnnotLayer.svelte';
import { attachToCurrentDocument, editorStore, ensurePageRead } from '@/app/editor/editorSession';
import { DocumentOpCancelled, undoDocumentOp } from '@/app/document/runDocumentOp';
import { typedIn } from '@/app/document/turns';
import { initI18n } from '@/app/i18n.svelte';
import { annotationStore } from '@/app/stores/annotationStore';
import { documentStore } from '@/app/stores/documentStore';
import { viewStore } from '@/app/stores/viewStore';
import { ANNOT, createAnnotation, readAnnotations } from '@/engine/pdfium/annots';
import { addAttachment } from '@/engine/pdfium/attachments';
import { readBookmarks, writeBookmarks } from '@/engine/pdfium/bookmarks';
import { PdfDocument } from '@/engine/pdfium/document';
import { extractPageText } from '@/engine/pdfium/text';
import { EditTextCommand } from '@/engine/text/commands/EditTextCommand';

const RECT = { left: 20, bottom: 300, right: 120, top: 340 };
let starts: (() => void)[] = [];
beforeEach(async () => {
  await initI18n();
  starts = [];
  stubPdfiumWorker();
  viewStore.getState().setTool('hand');
  const doc = await PdfDocument.open(await numberedPages(3));
  createAnnotation(doc, 0, { subtype: ANNOT.SQUARE, contents: 'note', rect: RECT });
  writeBookmarks(
    doc,
    ['A', 'B', 'C'].map((title, pageIndex) => ({ title, pageIndex, children: [] })),
  );
  addAttachment(doc, 'data.bin', new Uint8Array(randomBytes(600_000)));
  const bytes = doc.save();
  doc.dispose();
  await documentStore.getState().openBytes({ name: 'large.pdf', bytes });
  FakePdfiumWorker.hold = (start) => starts.push(start);
});
afterEach(async () => {
  await cleanupSvelte();
  documentStore.getState().close();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const now = () => documentStore.getState().doc!;
const notes = () => readAnnotations(now(), 0);
const inWorker = () => vi.waitFor(() => expect(starts).toHaveLength(1));
/** Lets the worker go on, with what it is asked for from now on too. */
const goOn = () => {
  FakePdfiumWorker.hold = null;
  starts.splice(0).forEach((start) => start());
};
const testid = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;

it('a reply that an edit of the page overtakes is made on the newest document', async () => {
  await attachToCurrentDocument();
  ensurePageRead(0);
  const replied = annotationActions.reply(0, 0, 'yes');
  await inWorker();
  const run = editorStore.getState().pages[0]!.runs[0]!;
  editorStore.dispatch(new EditTextCommand({ pageIndex: 0, runId: run.id, nextText: 'P99' }));
  goOn();
  expect(await replied).toBe(true);
  expect(notes().map((note) => note.contents)).toEqual(['note', 'yes']);
  expect(extractPageText(now(), 0)).toContain('P99');
  // each is a step of its own
  await undoDocumentOp();
  expect(notes()).toHaveLength(1);
  expect(extractPageText(now(), 0)).toContain('P99');
  await undoDocumentOp();
  expect(extractPageText(now(), 0)).toContain('P01');
});

/** Gives the first bookmark a new name, which waits in the worker. */
async function rename() {
  renderSvelte(BookmarksPanel, {});
  flushSync(() => fireEvent.click(testid('bookmark-0')));
  flushSync(() => fireEvent.dblClick(testid('bookmark-0')));
  const name = command<HTMLInputElement>('bookmarks.Rename.input');
  fireEvent.input(name, { target: { value: 'New' } });
  flushSync(() => fireEvent.blur(name));
  await inWorker();
}

it('Delete pressed while a bookmark gets its name takes the one selected at the press', async () => {
  await rename();
  flushSync(() => fireEvent.click(testid('bookmark-1')));
  fireEvent.click(command('bookmarks.Delete'));
  flushSync(() => fireEvent.click(testid('bookmark-2')));
  goOn();
  const titles = () => readBookmarks(now()).map(({ title }) => title);
  await vi.waitFor(() => expect(titles()).toHaveLength(2));
  expect(titles()).toEqual(['New', 'C']);
});

it('a bookmark selected while another gets its name is still selected after', async () => {
  await rename();
  flushSync(() => fireEvent.click(testid('bookmark-1')));
  goOn();
  await typedIn();
  flushSync();
  expect(testid('bookmark-1')).toHaveClass('selected');
  expect(testid('bookmark-0')).toHaveTextContent('New');
});

function drag(element: HTMLElement, dx: number) {
  element.setPointerCapture = vi.fn();
  for (const [type, clientX] of [
    ['pointerdown', 50],
    ['pointermove', 50 + dx],
    ['pointerup', 50 + dx],
  ] as const)
    flushSync(() => fireEvent(element, new MouseEvent(type, { bubbles: true, clientX })));
}

it('a rectangle resized while its move is made keeps the move', async () => {
  annotationStore.getState().select(placeOf(0, notes()[0]!));
  renderSvelte(AnnotLayer, { pageIndex: 0, zoom: 1, revision: 0 });
  drag(testid('annot-0-0'), 30);
  await inWorker();
  expect(parseFloat(testid('annot-0-0').style.left)).toBeCloseTo(50);
  drag(testid('annot-0-0').querySelector<HTMLElement>('[data-handle="e"]')!, 10);
  goOn();
  await typedIn();
  const { left, right } = notes()[0]!.rect;
  expect([Math.round(left), Math.round(right)]).toEqual([50, 160]);
});

it('a comment shows its new text while it is made, and the old one when it could not be', async () => {
  const shown = () =>
    pageAnnotations(now(), 0, documentStore.getState().pageRevisions[0]!)[0]!.contents;
  let stopped = false;
  const assertCurrent = () => {
    if (stopped) throw new DocumentOpCancelled();
  };
  const changed = annotationActions.update(0, 0, { contents: 'new' }, { assertCurrent });
  await inWorker();
  expect([shown(), notes()[0]!.contents]).toEqual(['new', 'note']);
  stopped = true;
  goOn();
  expect(await changed).toBe(false);
  expect(shown()).toBe('note');
});

it('the draft of a reply goes only once the PDF has it', async () => {
  renderSvelte(CommentsPanel, {});
  const input = () => testid('reply-input') as HTMLInputElement | null;
  flushSync(() => fireEvent.click(command('comments.reply')));
  flushSync(() => fireEvent.input(input()!, { target: { value: 'yes' } }));
  const reply = vi.spyOn(annotationActions, 'reply').mockResolvedValueOnce(false);
  fireEvent.keyDown(input()!, { key: 'Enter' });
  await new Promise((resolve) => setTimeout(resolve));
  flushSync();
  expect(reply).toHaveBeenCalledOnce();
  expect(input()).toHaveValue('yes');
  fireEvent.keyDown(input()!, { key: 'Enter' });
  await inWorker();
  // pressed again: still one reply
  fireEvent.keyDown(input()!, { key: 'Enter' });
  expect(input()).toHaveValue('yes');
  goOn();
  await vi.waitFor(() => expect(input()).toBeNull());
  await typedIn();
  expect(notes().map((note) => note.contents)).toEqual(['note', 'yes']);
});
