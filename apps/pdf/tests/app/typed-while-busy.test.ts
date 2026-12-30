// SPDX-License-Identifier: Apache-2.0
// Text being typed when an operation, an Undo or a Save is asked for
// (docs/spec/editors/pdf.md, One after the other).
import '../engine/helpers/pdfium';
import { fireEvent } from '@testing-library/dom';
import { flushSync } from 'svelte';
import { afterEach, expect, it, vi } from 'vitest';
import type { EditorContext } from '@gladoffice/platform';
import { cleanupSvelte, renderSvelte } from './svelte-render';
import { command } from './helpers/commands';
import { numberedPages } from '../engine/helpers/page-tools';
import Busy from '@/app/components/Busy.svelte';
import PageNumbersDialog from '@/app/components/dialogs/PageNumbersDialog.svelte';
import BookmarksPanel from '@/app/components/panels/BookmarksPanel.svelte';
import { annotationActions, pageAnnotations } from '@/app/annotations/annotationActions';
import { decorationActions } from '@/app/document/decoration-actions';
import { pageActions } from '@/app/document/pageActions';
import {
  DocumentOpCancelled,
  readDocument,
  runDocumentOp,
  undoEditorOp,
} from '@/app/document/runDocumentOp';
import { commitTyped } from '@/app/document/turns';
import { formActions } from '@/app/forms/formActions';
import {
  captureVisualSignatureTarget,
  placeCapturedVisualSignature,
} from '@/app/forms/signature-placement';
import { documentStore } from '@/app/stores/documentStore';
import { uiStore } from '@/app/stores/uiStore';
import { ANNOT, createAnnotation, readAnnotations } from '@/engine/pdfium/annots';
import { readBookmarks, writeBookmarks } from '@/engine/pdfium/bookmarks';
import { readDecorationGroups } from '@/engine/pdfium/decoration-groups';
import { PdfDocument } from '@/engine/pdfium/document';
import { createField, FIELD, readFields } from '@/engine/pdfium/forms';
import { duplicatePages, rotatePages } from '@/engine/pdfium/pages';
import { getPlatform } from '@/platform';
import { mountEditor, type PdfEditorHandle } from '@/web/index';

vi.mock('@/app/App.svelte', () => ({ default: () => ({}) }));
let handle: PdfEditorHandle | undefined;
const onBusy = vi.fn();

const field = (name: string) => ({
  type: FIELD.TEXTFIELD,
  rect: { left: 20, bottom: 100, right: 200, top: 120 },
  name,
});
const box = (contents: string) => ({
  subtype: ANNOT.FREETEXT,
  rect: { left: 20, bottom: 200, right: 200, top: 230 },
  fontSize: 12,
  contents,
});

async function mount(pages: number, prepare: (doc: PdfDocument) => unknown) {
  const doc = await PdfDocument.open(await numberedPages(pages));
  await prepare(doc);
  const bytes = doc.save();
  doc.dispose();
  handle = await mountEditor(document.createElement('div'), {
    file: { id: 'a', name: 'a.pdf', bytes, mimeType: 'application/pdf', lastModified: 0 },
    platform: { files: {} },
    lang: 'en',
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    onEdit: vi.fn(),
    onBusy,
  } as unknown as EditorContext);
}
/** A field and a text box on the first two of three pages. */
const mountForm = () =>
  mount(3, (doc) => {
    createField(doc, 0, field('other'));
    createAnnotation(doc, 0, box('elsewhere'));
    createField(doc, 1, field('name'));
    createAnnotation(doc, 1, box(''));
  });
afterEach(async () => {
  await cleanupSvelte();
  flushSync(() => handle?.dispose());
  handle = undefined;
  uiStore.setState({ busy: null, inert: false, errorDialog: null });
  onBusy.mockClear();
});

const now = () => documentStore.getState().doc!;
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
/** A text being typed, which `commit` puts in when it is left. */
function typing(commit: () => Promise<unknown>) {
  const input = document.body.appendChild(document.createElement('input'));
  const committed = new Promise<unknown>((resolve) => {
    input.addEventListener('blur', () => resolve(commit()), { once: true });
  });
  input.focus();
  return { input, committed };
}
/** Puts a text everywhere one can be typed on the second page. */
function commitEverywhere() {
  const name = readFields(now(), 1)[0]!.index;
  const mark = pageAnnotations(now(), 1, documentStore.getState().pageRevisions[1]!)[0]!.index;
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

it('an operation puts in the text being typed first, then takes the input until it ends and gives the focus back', async () => {
  await mountForm();
  const { input, committed } = typing(commitEverywhere);
  const seen = new Set<string>();
  const stop = uiStore.subscribe(({ busy, inert }) => {
    seen.add(`${busy} ${inert} ${document.activeElement === input}`);
  });
  const op = pageActions.delete([0]);
  const saving = handle!.save();
  expect(await committed).toEqual([true, true, true, true]);
  expect(await op).toBe(true);
  stop();
  expect([...seen]).toEqual([
    'typing false false',
    'null false false',
    'delete: page 1 true false',
  ]);
  expect(document.activeElement).toBe(input);
  expect(typedOn(now(), 0)).toEqual(TYPED);
  const saved = await PdfDocument.open((await saving).bytes);
  expect(typedOn(saved, 0)).toEqual(TYPED);
  expect(saved.pageCount).toBe(2);
  saved.dispose();
  // the operation is one step, and the text another
  expect(await undoEditorOp()).toBe(true);
  expect(document.activeElement).toBe(input);
  expect(typedOn(now(), 1)).toEqual(TYPED);
  expect(await undoEditorOp()).toBe(true);
  expect(typedOn(now(), 1).fields).toEqual([['name', 'a value', '']]);
});

it('a page background put in while a text is typed keeps both', async () => {
  await mountForm();
  const { committed } = typing(() => formActions.setValue(1, readFields(now(), 1)[0]!.index, 'x'));
  const color = { r: 250, g: 250, b: 250, a: 255 };
  expect(await decorationActions.background({ color, opacity: 1, pages: [0] })).toBe(true);
  expect(await committed).toBe(true);
  expect(typedOn(now(), 1).fields).toEqual([['name', 'x', '']]);
});

it('an Undo that waits for a typed text shows the overlay until it is through', async () => {
  await mountForm();
  renderSvelte(Busy, {});
  const shown = () => (flushSync(), document.querySelector('[data-testid="busy"]') !== null);
  // a save that no worker finishes: the page waits a minute for it
  let answer!: () => void;
  const silent = new Promise<void>((resolve) => (answer = resolve));
  const commit = commitTyped(() =>
    runDocumentOp('typing', (doc) => silent.then(() => rotatePages(doc, [0], 1)), { typing: true }),
  );
  await tasks();
  // the commit alone shows nothing
  expect(shown()).toBe(false);
  const undone = undoEditorOp();
  await tasks();
  expect(shown()).toBe(true);
  answer();
  expect(await Promise.all([commit, undone])).toEqual([true, true]);
  expect(shown()).toBe(false);
});

it('Undo pressed twice over a text being typed takes the text back, then the step before it', async () => {
  await mountForm();
  await runDocumentOp('r', (doc) => rotatePages(doc, [0], 1));
  await runDocumentOp('r', (doc) => rotatePages(doc, [0], 1));
  const index = readFields(now(), 0)[0]!.index;
  const { committed } = typing(() => formActions.setValue(0, index, 'typed'));
  expect(await Promise.all([undoEditorOp(), undoEditorOp()])).toEqual([true, true]);
  expect(await committed).toBe(true);
  expect(typedOn(now(), 0).fields).toEqual([['other', '', '']]);
  expect(now().pageInfo(0).rotation).toBe(1);
});

it('text, then a second Undo, while the first Undo runs', async () => {
  await mount(2, (doc) => createField(doc, 0, field('f')));
  await runDocumentOp('r', (doc) => rotatePages(doc, [0], 1));
  await runDocumentOp('r', (doc) => rotatePages(doc, [0], 1));
  const index = readFields(now(), 0)[0]!.index;
  const result = await Promise.all([
    undoEditorOp(),
    formActions.setValue(0, index, 'typed'),
    undoEditorOp(),
  ]);
  // in the order they were asked for, the second Undo takes the text back
  expect([result, readFields(now(), 0)[0]!.value, now().pageInfo(0).rotation]).toEqual([
    [true, true, true],
    '',
    1,
  ]);
});

it('an Undo that turns its button off gives the focus to the next one on', async () => {
  await mountForm();
  await runDocumentOp('r', (doc) => rotatePages(doc, [0], 1));
  const group = document.body.appendChild(document.createElement('div'));
  const [undo, redo] = [0, 1].map(() => group.appendChild(document.createElement('button')));
  undo!.focus();
  const undone = undoEditorOp();
  // as a browser does when the editor becomes inert
  undo!.blur();
  undo!.disabled = true;
  expect(await undone).toBe(true);
  expect(document.activeElement).toBe(redo);
});

it('closing the tab asks while an operation or an Undo runs', async () => {
  await mountForm();
  const op = await begin((doc) => rotatePages(doc, [0], 1));
  expect(onBusy.mock.calls).toEqual([[expect.any(String)]]);
  op.end();
  await op.done;
  expect(onBusy.mock.lastCall).toEqual([null]);
  onBusy.mockClear();
  await undoEditorOp();
  expect(onBusy.mock.calls).toEqual([[expect.any(String)], [null]]);
});

it('Save after text whose page goes', async () => {
  await mount(3, (doc) => createAnnotation(doc, 0, box('x')));
  const { committed } = typing(() => annotationActions.update(0, 0, { contents: 'typed' }));
  const op = pageActions.delete([0]);
  const saving = handle!.save().then(
    () => 'saved',
    (error: Error) => error.name,
  );
  expect([await op, await committed, await saving]).toEqual([true, true, 'saved']);
});

it('Save writes the file when a text could not be put in', async () => {
  await mountForm();
  void commitTyped(async () => false);
  expect((await handle!.save()).bytes.length).toBeGreaterThan(0);
});

it('a new name, then a tooltip and a value, with no other operation', async () => {
  await mount(1, (doc) => createField(doc, 0, field('old')));
  const index = readFields(now(), 0)[0]!.index;
  const result = await Promise.all([
    formActions.update(0, index, { name: 'new' }),
    formActions.update(0, index, { alternateName: 'tip' }),
    formActions.setValue(0, index, 'value'),
  ]);
  expect(result).toEqual([true, true, true]);
  expect(typedOn(now(), 0).fields).toEqual([['new', 'value', 'tip']]);
});

it('a text box on a duplicated page, the page before it deleted', async () => {
  await mount(2, async (doc) => {
    createAnnotation(doc, 1, box('header'));
    await duplicatePages(doc, [1]);
  });
  const read = () =>
    Array.from({ length: now().pageCount }, (_, page) => typedOn(now(), page).marks);
  expect(read()).toEqual([[], ['header'], ['header']]);
  const index = pageAnnotations(now(), 1, documentStore.getState().pageRevisions[1]!)[0]!.index;
  typing(() => annotationActions.update(1, index, { contents: 'typed' }));
  expect(await pageActions.delete([0])).toBe(true);
  expect(read()).toEqual([['typed'], ['header']]);
});

it('text left during a print or an operation that is given up is kept, and the input comes back', async () => {
  await mountForm();
  uiStore.getState().setBusy('print');
  const typed = commitEverywhere();
  await tasks();
  uiStore.getState().setBusy(null);
  expect(await typed).toEqual([true, true, true, true]);
  expect(typedOn(now(), 1)).toEqual(TYPED);
  const op = await begin(() => {
    throw new DocumentOpCancelled();
  });
  expect(uiStore.getState().inert).toBe(true);
  const again = formActions.setValue(1, 0, 'later');
  op.end();
  expect(await op.done).toBe(false);
  expect(uiStore.getState().inert).toBe(false);
  expect(await again).toBe(true);
  expect(readFields(now(), 1)[0]!.value).toBe('later');
});

/** Types into the field of the second page and leaves it, as a press elsewhere does. */
function leaveField() {
  const index = readFields(now(), 1)[0]!.index;
  const { input, committed } = typing(() => formActions.setValue(1, index, 'x'));
  input.blur();
  return committed;
}

it('a dialog opened by the click that left a text applies to the document with the text', async () => {
  await mountForm();
  const committed = leaveField();
  renderSvelte(PageNumbersDialog, { onClose: () => {} });
  expect(await committed).toBe(true);
  await tasks();
  flushSync();
  const apply = document.querySelector<HTMLElement>('[data-testid="page-numbers-submit"]')!;
  expect(apply).toBeEnabled();
  fireEvent.click(apply);
  await vi.waitFor(() => expect(readDecorationGroups(now())).toHaveLength(1));
  expect(typedOn(now(), 1).fields).toEqual([['name', 'x', '']]);
});

it('a signature asked for by the click that left a text goes into its field, not into another file', async () => {
  await mount(2, (doc) => createField(doc, 1, field('name')));
  await formActions.createSignatureField(0, field('').rect);
  const image = { width: 1, height: 1, rgba: new Uint8Array([0, 0, 0, 255]) };
  const committed = leaveField();
  const target = captureVisualSignatureTarget(0, 0)!;
  expect(await committed).toBe(true);
  const { file } = documentStore.getState();
  expect(await placeCapturedVisualSignature(target, image)).toBe(true);
  expect(readAnnotations(now(), 0).some((mark) => mark.subtype === ANNOT.STAMP)).toBe(true);
  await documentStore.getState().openBytes({ ...file! });
  expect(await placeCapturedVisualSignature(target, image)).toBe(false);
});

it('a print, an export or a new tab asked for while a typed text goes in has it', async () => {
  await mountForm();
  const saveAs = vi.spyOn(getPlatform(), 'saveAs').mockResolvedValue({ ok: true });
  let committed = leaveField();
  expect(await readDocument('print', (doc) => typedOn(doc, 1).fields[0]![1])).toBe('x');
  expect(await committed).toBe(true);
  expect(await undoEditorOp()).toBe(true);
  committed = leaveField();
  expect(await pageActions.extract([1])).toBe(true);
  expect(await committed).toBe(true);
  const copy = await PdfDocument.open(saveAs.mock.lastCall![1] as Uint8Array);
  expect(typedOn(copy, 0).fields).toEqual([['name', 'x', '']]);
  copy.dispose();
  expect(await undoEditorOp()).toBe(true);
  committed = leaveField();
  expect(await formActions.exportXfdf()).toBe(true);
  expect(await committed).toBe(true);
  expect(new TextDecoder().decode(saveAs.mock.lastCall![1] as Uint8Array)).toContain(
    '<value>x</value>',
  );
  expect(await undoEditorOp()).toBe(true);
  const openNew = vi.fn(() => true);
  Object.assign(getPlatform(), { openNew });
  committed = leaveField();
  expect(await pageActions.splitGrid(2)).toBe(true);
  expect(await committed).toBe(true);
  expect(openNew).toHaveBeenCalledOnce();
});

it('a print asked for while a typed text goes in prints nothing of a file opened since', async () => {
  await mountForm();
  const committed = leaveField();
  const read = vi.fn();
  const printed = readDocument('print', read);
  await documentStore.getState().openBytes({ ...documentStore.getState().file! });
  expect([await committed, await printed]).toEqual([false, null]);
  expect(read).not.toHaveBeenCalled();
});

it('Save from a field, then Undo pressed on the page, leaves the focus out of the field', async () => {
  await mountForm();
  const index = readFields(now(), 1)[0]!.index;
  const { committed } = typing(() => formActions.setValue(1, index, 'x'));
  await handle!.save();
  expect(await committed).toBe(true);
  expect(await undoEditorOp()).toBe(true);
  expect(typedOn(now(), 1).fields).toEqual([['name', '', '']]);
  expect(document.activeElement).toBe(document.body);
});

it('an operation refused while another runs takes no focus from it', async () => {
  await mountForm();
  const input = document.body.appendChild(document.createElement('input'));
  input.focus();
  const op = await begin((doc) => rotatePages(doc, [0], 1));
  // as a browser does when the editor becomes inert
  input.blur();
  expect(await pageActions.delete([0])).toBe(false);
  op.end();
  expect(await op.done).toBe(true);
  expect(document.activeElement).toBe(input);
});

it('the input comes back when the document is replaced or closed during an operation', async () => {
  await mountForm();
  for (const change of ['replaced', 'closed']) {
    const op = await begin((doc) => rotatePages(doc, [0], 1));
    expect(uiStore.getState().inert).toBe(true);
    if (change === 'replaced')
      await documentStore.getState().openBytes({ ...documentStore.getState().file! });
    else documentStore.getState().close();
    op.end();
    expect(await op.done).toBe(false);
    expect(uiStore.getState()).toMatchObject({ inert: false, busy: null });
  }
});

it('a refused value shows its message and the operation goes on without it', async () => {
  await mountForm();
  void commitTyped(async () => {
    uiStore.getState().showError('t', 'refused');
    return false;
  });
  expect(await pageActions.delete([0])).toBe(true);
  expect(uiStore.getState().errorDialog?.message).toBe('refused');
  expect(now().pageCount).toBe(2);
});

it('text left as another file is opened goes nowhere', async () => {
  await mountForm();
  const op = await begin((doc) => rotatePages(doc, [0], 1));
  const typed = commitEverywhere();
  await documentStore.getState().openBytes({ ...documentStore.getState().file! });
  op.end();
  expect(await typed).toEqual([false, false, false, false]);
  expect(typedOn(now(), 1).marks).toEqual(['']);
});

const mountOutline = () =>
  mount(3, (doc) =>
    writeBookmarks(doc, [
      { title: 'Old', pageIndex: 1, children: [] },
      { title: 'Two', pageIndex: 2, children: [] },
    ]),
  );
const outline = () => readBookmarks(now()).map((b) => [b.title, b.pageIndex]);
/** Types a new name for the first bookmark. */
function renameFirst() {
  renderSvelte(BookmarksPanel, {});
  fireEvent.dblClick(document.querySelector('[data-testid="bookmark-0"]')!);
  flushSync();
  const input = command<HTMLInputElement>('bookmarks.Rename.input');
  fireEvent.input(input, { target: { value: 'New' } });
  return input;
}

it.each([false, true])(
  'a bookmark renamed while a page is deleted (panel closed: %s)',
  async (closed) => {
    await mountOutline();
    const input = renameFirst();
    expect(document.activeElement).toBe(input);
    const op = pageActions.delete([0]);
    if (closed) await cleanupSvelte();
    expect(await op).toBe(true);
    expect(outline()).toEqual([
      ['New', 0],
      ['Two', 1],
    ]);
  },
);

it('a bookmark renamed by the click that adds another keeps its new name', async () => {
  await mountOutline();
  fireEvent.blur(renameFirst());
  fireEvent.click(command('bookmarks.Add'));
  await vi.waitFor(() =>
    expect(outline()).toEqual([
      ['New', 1],
      ['Two', 2],
      ['Page 1', 0],
    ]),
  );
});
