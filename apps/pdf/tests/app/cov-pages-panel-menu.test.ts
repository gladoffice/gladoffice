// SPDX-License-Identifier: Apache-2.0
// The Pages panel context menu and the ribbon Rotate menu, asserted on the real document
// (docs/spec/pdf-reading-ui.md, Pages panel context menu).
import '../engine/helpers/pdfium';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, waitFor, within } from '@testing-library/dom';
import { flushSync, mount, unmount } from 'svelte';
import LeftPanel from '@/app/components/panels/LeftPanel.svelte';
import { initI18n, changeLanguage } from '@/app/i18n.svelte';
import { documentStore } from '@/app/stores/documentStore';
import { viewStore } from '@/app/stores/viewStore';
import { uiStore } from '@/app/stores/uiStore';
import { historyStore } from '@/app/stores/historyStore';
import { pageActions, rotateEntries } from '@/app/document/pageActions';
import { undoDocumentOp } from '@/app/document/runDocumentOp';
import { PdfDocument } from '@/engine/pdfium/document';
import { ALL_PERMISSIONS, PERMISSION } from '@/engine/pdfium/security';
import { protectActions } from '@/app/protect/protectActions';
import { extractPageText } from '@/engine/pdfium/text';
import { numberedPages } from '../engine/helpers/page-tools';
import type { ActionMenuEntry } from '@/web-svelte/action-menu-entry';
import { command } from './helpers/commands';

const mounted: ReturnType<typeof mount>[] = [];
beforeEach(async () => {
  await initI18n();
  await changeLanguage('en');
  viewStore.setState({
    leftPanel: 'pages',
    tool: 'hand',
    tab: 'home',
    selectedPages: [],
    currentPage: 0,
  });
  uiStore.setState({ busy: null, dialog: null });
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  await documentStore.getState().openBytes({ name: 'menu.pdf', bytes: await numberedPages(4) });
  historyStore.setState({ past: [], future: [] });
});
afterEach(async () => {
  for (const item of mounted.splice(0)) await unmount(item);
  document.body.replaceChildren();
  documentStore.getState().close();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function setup() {
  const target = document.createElement('div');
  document.body.append(target);
  mounted.push(mount(LeftPanel, { target }));
  flushSync();
  return within(target);
}
const rotations = () => documentStore.getState().pages.map((p) => p.rotation);
const idle = () => waitFor(() => expect(uiStore.getState().busy).toBeNull());
/** The page labels (P01…) of the saved bytes, in order. */
async function savedLabels() {
  const doc = await PdfDocument.open(documentStore.getState().file!.bytes);
  try {
    return Array.from({ length: doc.pageCount }, (_, i) => extractPageText(doc, i).trim());
  } finally {
    doc.dispose();
  }
}
async function savedRotations() {
  const doc = await PdfDocument.open(documentStore.getState().file!.bytes);
  try {
    return Array.from({ length: doc.pageCount }, (_, i) => doc.pageInfo(i).rotation);
  } finally {
    doc.dispose();
  }
}
function menuOn(_ui: ReturnType<typeof setup>, target: HTMLElement, id: string) {
  fireEvent.contextMenu(target, { clientX: 50, clientY: 50 });
  flushSync();
  fireEvent.click(command(id));
}
function select(entries: ActionMenuEntry[], id: string) {
  const entry = entries.find((e) => e !== 'separator' && e.command === id);
  if (!entry || entry === 'separator') throw new Error(`Missing menu entry ${id}`);
  entry.onSelect();
}

it('PDF Pages panel thumbnail menu rotates left 90° and 180° and undo restores the rotation', async () => {
  const ui = setup();
  menuOn(ui, ui.getByTestId('thumb-1'), 'pages-menu.rotateLeft');
  await waitFor(() => expect(rotations()).toEqual([0, 3, 0, 0]));
  await idle();
  expect(await savedRotations()).toEqual([0, 3, 0, 0]);
  menuOn(ui, ui.getByTestId('thumb-2'), 'pages-menu.rotate180');
  await waitFor(() => expect(rotations()).toEqual([0, 3, 2, 0]));
  await idle();
  expect(await savedRotations()).toEqual([0, 3, 2, 0]);
  expect(await undoDocumentOp()).toBe(true);
  expect(rotations()).toEqual([0, 3, 0, 0]);
  expect(await undoDocumentOp()).toBe(true);
  expect(rotations()).toEqual([0, 0, 0, 0]);
});

it('PDF ribbon Rotate menu turns the selection left and 180° and every page right or left', async () => {
  viewStore.setState({ selectedPages: [0, 2], currentPage: 3 });
  select(rotateEntries(), 'ribbon-menu.rotateLeft');
  await waitFor(() => expect(rotations()).toEqual([3, 0, 3, 0]));
  await idle();
  // without a selection the current page is the target
  viewStore.setState({ selectedPages: [], currentPage: 1 });
  select(rotateEntries(), 'ribbon-menu.rotate180');
  await waitFor(() => expect(rotations()).toEqual([3, 2, 3, 0]));
  await idle();
  select(rotateEntries(), 'ribbon-menu.rotateAllRight');
  await waitFor(() => expect(rotations()).toEqual([0, 3, 0, 1]));
  await idle();
  select(rotateEntries(), 'ribbon-menu.rotateAllLeft');
  await waitFor(() => expect(rotations()).toEqual([3, 2, 3, 0]));
  await idle();
  expect(await savedRotations()).toEqual([3, 2, 3, 0]);
  expect(historyStore.getState().past).toHaveLength(4);
  expect(await undoDocumentOp()).toBe(true);
  expect(rotations()).toEqual([0, 3, 0, 1]);
  expect(await undoDocumentOp()).toBe(true);
  expect(rotations()).toEqual([3, 2, 3, 0]);
});

it('PDF Pages panel menu on empty space rotates, duplicates and deletes the selection or current page', async () => {
  const ui = setup();
  const pane = ui.getByTestId('pages-panel');
  // no selection: the current page
  viewStore.setState({ selectedPages: [], currentPage: 2 });
  menuOn(ui, pane, 'pages-menu.rotateRight');
  await waitFor(() => expect(rotations()).toEqual([0, 0, 1, 0]));
  await idle();
  // a selection: the selected pages
  viewStore.setState({ selectedPages: [0, 1], currentPage: 3 });
  menuOn(ui, pane, 'pages-menu.duplicate');
  await waitFor(() => expect(documentStore.getState().pages).toHaveLength(6));
  await idle();
  expect(await savedLabels()).toEqual(['P01', 'P02', 'P01', 'P02', 'P03', 'P04']);
  viewStore.setState({ selectedPages: [], currentPage: 4 });
  menuOn(ui, pane, 'pages-menu.delete');
  await waitFor(() => expect(documentStore.getState().pages).toHaveLength(5));
  await idle();
  expect(await savedLabels()).toEqual(['P01', 'P02', 'P01', 'P02', 'P04']);
  expect(await undoDocumentOp()).toBe(true);
  expect(await savedLabels()).toEqual(['P01', 'P02', 'P01', 'P02', 'P03', 'P04']);
});

it('PDF Pages panel thumbnail menu deletes the selected pages, saves them gone and undo brings them back', async () => {
  const ui = setup();
  fireEvent.click(ui.getByTestId('thumb-1'));
  fireEvent.click(ui.getByTestId('thumb-3'), { ctrlKey: true });
  flushSync();
  expect(viewStore.getState().selectedPages).toEqual([1, 3]);
  menuOn(ui, ui.getByTestId('thumb-3'), 'pages-menu.delete');
  await waitFor(() => expect(documentStore.getState().pages).toHaveLength(2));
  await idle();
  expect(await savedLabels()).toEqual(['P01', 'P03']);
  expect(viewStore.getState().selectedPages).toEqual([]);
  // a thumbnail outside the selection deletes only itself
  viewStore.setState({ selectedPages: [] });
  menuOn(ui, ui.getByTestId('thumb-0'), 'pages-menu.delete');
  await waitFor(() => expect(documentStore.getState().pages).toHaveLength(1));
  await idle();
  expect(await savedLabels()).toEqual(['P03']);
  // the last page cannot be deleted
  fireEvent.contextMenu(ui.getByTestId('thumb-0'), { clientX: 50, clientY: 50 });
  flushSync();
  expect(command('pages-menu.delete')).toBeDisabled();
  expect(await undoDocumentOp()).toBe(true);
  expect(await savedLabels()).toEqual(['P01', 'P03']);
  expect(await undoDocumentOp()).toBe(true);
  expect(await savedLabels()).toEqual(['P01', 'P02', 'P03', 'P04']);
  expect(documentStore.getState().pages).toHaveLength(4);
});

it('PDF Pages panel menu on empty space inserts relative to the current page', async () => {
  const ui = setup();
  const pane = ui.getByTestId('pages-panel');
  viewStore.setState({ selectedPages: [], currentPage: 2 });
  menuOn(ui, pane, 'pages-menu.insertAfter');
  await waitFor(() => expect(documentStore.getState().pages).toHaveLength(5));
  await idle();
  expect(await savedLabels()).toEqual(['P01', 'P02', 'P03', '', 'P04']);
  viewStore.setState({ selectedPages: [], currentPage: 1 });
  menuOn(ui, pane, 'pages-menu.insertBefore');
  await waitFor(() => expect(documentStore.getState().pages).toHaveLength(6));
  await idle();
  expect(await savedLabels()).toEqual(['P01', '', 'P02', 'P03', '', 'P04']);
  // the panel shows a thumbnail for every page
  await waitFor(() => expect(ui.getAllByTestId(/^thumb-\d+$/)).toHaveLength(6));
  // each insert is one undo step
  expect(await undoDocumentOp()).toBe(true);
  expect(await savedLabels()).toEqual(['P01', 'P02', 'P03', '', 'P04']);
  expect(await undoDocumentOp()).toBe(true);
  expect(await savedLabels()).toEqual(['P01', 'P02', 'P03', 'P04']);
  await waitFor(() => expect(ui.getAllByTestId(/^thumb-\d+$/)).toHaveLength(4));
});

it('PDF Pages panel menu rows are off only where the document forbids their work', async () => {
  let gapOff: boolean | undefined;
  let pagesRefused: boolean | undefined;
  let filesRefused: boolean | undefined;
  const off = () => {
    const ui = setup();
    const thumb = ui.getByTestId('thumb-1');
    gapOff = ui.getByTestId<HTMLButtonElement>('insert-gap-1').disabled;
    // an accepted drag is a cancelled dragover
    [pagesRefused, filesRefused] = ['application/x-gladoffice-pdf-pages', 'Files'].map((type) =>
      fireEvent.dragOver(thumb, { dataTransfer: { types: [type] } }),
    );
    fireEvent.contextMenu(thumb, { clientX: 50, clientY: 50 });
    flushSync();
    return [...document.querySelectorAll<HTMLButtonElement>('[data-command^="pages-menu."]')]
      .filter((row) => row.disabled)
      .map((row) => row.dataset.command!.slice('pages-menu.'.length));
  };
  const turns = ['rotateRight', 'rotateLeft', 'rotate180'];
  const inserts = ['insertBefore', 'insertAfter', 'insertFile'];
  const source = documentStore.getState().file!;
  for (const [denied, rows] of [
    [PERMISSION.ASSEMBLE, []],
    [PERMISSION.MODIFY, []],
    [PERMISSION.MODIFY | PERMISSION.ASSEMBLE, [...turns, ...inserts, 'duplicate', 'delete']],
    [PERMISSION.COPY, ['extract']],
  ] as const) {
    await documentStore.getState().openBytes(source);
    const permissions = (ALL_PERMISSIONS | PERMISSION.ASSEMBLE) & ~denied;
    await protectActions.protect({ userPassword: '', ownerPassword: 'owner', permissions });
    const { bytes } = documentStore.getState().file!;
    await documentStore.getState().openBytes({ name: 'locked.pdf', bytes });
    expect(off()).toEqual(rows);
    const locked = denied === (PERMISSION.MODIFY | PERMISSION.ASSEMBLE);
    // files dropped there are refused with a message (add-files-build.test.ts)
    expect([gapOff, pagesRefused, filesRefused]).toEqual([locked, locked, false]);
    for (const item of mounted.splice(0)) await unmount(item);
  }
});

it('PDF page duplicate with no pages leaves the document and history unchanged', async () => {
  const before = documentStore.getState().file!.bytes;
  expect(await pageActions.duplicate([])).toBe(false);
  expect(documentStore.getState().file!.bytes).toBe(before);
  expect(documentStore.getState().pages).toHaveLength(4);
  expect(historyStore.getState().past).toHaveLength(0);
});
