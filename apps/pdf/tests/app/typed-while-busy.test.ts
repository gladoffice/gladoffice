// SPDX-License-Identifier: Apache-2.0
// Text typed and left while the document is busy (docs/spec/editors/pdf.md, One after the other).
import '../engine/helpers/pdfium';
import { fireEvent } from '@testing-library/dom';
import { flushSync } from 'svelte';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { EditorContext } from '@gladoffice/platform';
import { cleanupSvelte, renderSvelte } from './svelte-render';
import { command } from './helpers/commands';
import { numberedPages } from '../engine/helpers/page-tools';
import BookmarksPanel from '@/app/components/panels/BookmarksPanel.svelte';
import { annotationActions, pageAnnotations } from '@/app/annotations/annotationActions';
import { DocumentOpCancelled, runDocumentOp, undoEditorOp } from '@/app/document/runDocumentOp';
import { formActions } from '@/app/forms/formActions';
import { documentStore } from '@/app/stores/documentStore';
import { uiStore } from '@/app/stores/uiStore';
import { ANNOT, createAnnotation, readAnnotations } from '@/engine/pdfium/annots';
import { readBookmarks, writeBookmarks } from '@/engine/pdfium/bookmarks';
import { PdfDocument } from '@/engine/pdfium/document';
import { createField, FIELD, readFields } from '@/engine/pdfium/forms';
import { deletePages, rotatePages } from '@/engine/pdfium/pages';
import { mountEditor, type PdfEditorHandle } from '@/web/index';

vi.mock('@/app/App.svelte', () => ({ default: () => ({}) }));
let handle: PdfEditorHandle | undefined;

const field = (name: string, bottom: number) => ({
  type: FIELD.TEXTFIELD,
  rect: { left: 20, bottom, right: 200, top: bottom + 20 },
  name,
});
const box = (contents: string, bottom: number) => ({
  subtype: ANNOT.FREETEXT,
  rect: { left: 20, bottom, right: 200, top: bottom + 30 },
  fontSize: 12,
  contents,
});

beforeEach(async () => {
  const doc = await PdfDocument.open(await numberedPages(3));
  createField(doc, 0, field('other', 100));
  createAnnotation(doc, 0, box('elsewhere', 200));
  createField(doc, 1, field('name', 100));
  createAnnotation(doc, 1, box('', 200));
  writeBookmarks(doc, [{ title: 'Old', pageIndex: 1, children: [] }]);
  const bytes = doc.save();
  doc.dispose();
  handle = await mountEditor(document.createElement('div'), {
    file: { id: 'a', name: 'a.pdf', bytes, mimeType: 'application/pdf', lastModified: 0 },
    platform: { files: {} },
    lang: 'en',
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    onEdit: vi.fn(),
  } as unknown as EditorContext);
});
afterEach(async () => {
  await cleanupSvelte();
  flushSync(() => handle?.dispose());
  handle = undefined;
});

const tasks = () => new Promise((resolve) => setTimeout(resolve, 20));
/** An operation that stays open until it is told to end. */
async function begin(change: (doc: PdfDocument) => void) {
  let end!: () => void;
  const until = new Promise<void>((resolve) => (end = resolve));
  const done = runDocumentOp('test', async (doc) => {
    await until;
    change(doc);
  });
  await tasks();
  return { done, end };
}
/** Leaves a text everywhere one can be typed on the second page. */
function typeEverywhere() {
  const doc = documentStore.getState().doc!;
  const name = readFields(doc, 1)[0]!.index;
  const mark = pageAnnotations(doc, 1, documentStore.getState().pageRevisions[1]!)[0]!.index;
  return Promise.all([
    formActions.setValue(1, name, 'a value'),
    annotationActions.update(1, mark, { contents: 'a text box' }),
    annotationActions.reply(1, mark, 'a reply'),
    formActions.update(1, name, { alternateName: 'a tooltip' }),
  ]);
}
const typedOn = (doc: PdfDocument, page: number) => ({
  fields: readFields(doc, page).map((item) => [item.name, item.value, item.alternateName]),
  marks: readAnnotations(doc, page).map((item) => item.contents),
});
const TYPED = {
  fields: [['name', 'a value', 'a tooltip']],
  marks: ['a text box', 'a reply'],
};

it('text left in a field, a text box, a reply or a field property during an operation is kept, and saved', async () => {
  const op = await begin((doc) => rotatePages(doc, [0], 1));
  const typed = typeEverywhere();
  const saving = handle!.save();
  await tasks();
  op.end();
  expect(await op.done).toBe(true);
  expect(await typed).toEqual([true, true, true, true]);
  const saved = await PdfDocument.open((await saving).bytes);
  expect(typedOn(saved, 1)).toEqual(TYPED);
  expect(saved.pageInfo(0).rotation).toBe(1);
  saved.dispose();
  expect(await undoEditorOp()).toBe(true);
  expect(typedOn(documentStore.getState().doc!, 1).fields).toEqual([['name', 'a value', '']]);
});

it('text left while pages are deleted goes where its field or mark went, never into another', async () => {
  let op = await begin((doc) => deletePages(doc, [0]));
  let typed = typeEverywhere();
  op.end();
  expect(await typed).toEqual([true, true, true, true]);
  expect(typedOn(documentStore.getState().doc!, 0)).toEqual(TYPED);
  expect(await undoEditorOp()).toBe(true);
  op = await begin((doc) => deletePages(doc, [0]));
  // its own page is deleted now
  typed = Promise.all([
    formActions.setValue(0, 0, 'gone'),
    annotationActions.update(0, 1, { contents: 'gone' }),
  ]) as never;
  op.end();
  expect(await typed).toEqual([false, false]);
  expect(JSON.stringify(typedOn(documentStore.getState().doc!, 0))).not.toContain('gone');
});

it('text left during a print or an operation that is given up is kept', async () => {
  uiStore.getState().setBusy('print');
  const typed = typeEverywhere();
  await tasks();
  uiStore.getState().setBusy(null);
  expect(await typed).toEqual([true, true, true, true]);
  expect(typedOn(documentStore.getState().doc!, 1)).toEqual(TYPED);
  const op = await begin(() => {
    throw new DocumentOpCancelled();
  });
  const again = formActions.setValue(1, 0, 'later');
  op.end();
  expect(await op.done).toBe(false);
  expect(await again).toBe(true);
  expect(readFields(documentStore.getState().doc!, 1)[0]!.value).toBe('later');
});

it('text left as another file is opened goes nowhere', async () => {
  const op = await begin((doc) => rotatePages(doc, [0], 1));
  const typed = typeEverywhere();
  await documentStore.getState().openBytes({ ...documentStore.getState().file! });
  op.end();
  expect(await typed).toEqual([false, false, false, false]);
  expect(typedOn(documentStore.getState().doc!, 1).marks).toEqual(['']);
});

it('a bookmark renamed during an operation has its new name', async () => {
  renderSvelte(BookmarksPanel, {});
  fireEvent.dblClick(document.querySelector('[data-testid="bookmark-0"]')!);
  flushSync();
  const op = await begin((doc) => rotatePages(doc, [0], 1));
  const input = command<HTMLInputElement>('bookmarks.Rename.input');
  fireEvent.input(input, { target: { value: 'New' } });
  fireEvent.blur(input);
  op.end();
  await op.done;
  await vi.waitFor(() =>
    expect(readBookmarks(documentStore.getState().doc!).map((b) => b.title)).toEqual(['New']),
  );
});
