// SPDX-License-Identifier: Apache-2.0
// The Bookmarks panel's six actions and the Pages tab's Bookmarks and Attachments buttons,
// asserted on the outline of the saved PDF and on undo.
import '../engine/helpers/pdfium';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, waitFor } from '@testing-library/dom';
import { flushSync } from 'svelte';
import { renderSvelte, cleanupSvelte } from './svelte-render';
import { command } from './helpers/commands';
import Ribbon from '@/app/components/ribbon/Ribbon.svelte';
import LeftPanel from '@/app/components/panels/LeftPanel.svelte';
import { initI18n, changeLanguage } from '@/app/i18n.svelte';
import { documentStore } from '@/app/stores/documentStore';
import { viewStore } from '@/app/stores/viewStore';
import { uiStore } from '@/app/stores/uiStore';
import { undoDocumentOp } from '@/app/document/runDocumentOp';
import { PdfDocument } from '@/engine/pdfium/document';
import { readBookmarks, type Bookmark } from '@/engine/pdfium/bookmarks';
import { numberedPages } from '../engine/helpers/page-tools';

beforeEach(async () => {
  await initI18n();
  await changeLanguage('en');
  viewStore.setState({
    leftPanel: 'pages',
    tool: 'hand',
    tab: 'pages',
    ribbonCollapsed: false,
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
  await documentStore.getState().openBytes({ name: 'outline.pdf', bytes: await numberedPages(4) });
});
afterEach(async () => {
  await cleanupSvelte();
  documentStore.getState().close();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

type Node = { title: string; page: number | null; children: Node[] };
const simplify = (list: Bookmark[]): Node[] =>
  list.map((b) => ({ title: b.title, page: b.pageIndex, children: simplify(b.children) }));
/** The outline of the current saved bytes. */
async function savedOutline() {
  const doc = await PdfDocument.open(documentStore.getState().file!.bytes);
  try {
    return simplify(readBookmarks(doc));
  } finally {
    doc.dispose();
  }
}
const leaf = (title: string, page: number, children: Node[] = []): Node => ({
  title,
  page,
  children,
});
async function outlineIs(expected: Node[]) {
  await waitFor(async () => expect(await savedOutline()).toEqual(expected));
  await waitFor(() => expect(uiStore.getState().busy).toBeNull());
}

it('PDF Pages tab Bookmarks and Attachments buttons show their panels', async () => {
  renderSvelte(Ribbon, {});
  const side = renderSvelte(LeftPanel, {});
  expect(side.getByTestId('pages-panel')).toBeInTheDocument();
  fireEvent.click(command('ribbon.layout.bookmarks'));
  flushSync();
  expect(viewStore.getState().leftPanel).toBe('bookmarks');
  expect(side.getByTestId('bookmarks-panel')).toHaveTextContent('No bookmarks.');
  expect(side.queryByTestId('pages-panel')).toBeNull();
  expect(command('ribbon.layout.bookmarks')).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(command('bookmarks.Add'));
  await outlineIs([leaf('Page 1', 0)]);
  fireEvent.click(command('ribbon.layout.attachments'));
  flushSync();
  expect(viewStore.getState().leftPanel).toBe('attachments');
  expect(side.getByTestId('attachments-panel')).toHaveTextContent('No attached files.');
  expect(command('ribbon.layout.attachments')).toHaveAttribute('aria-pressed', 'true');
  expect(command('ribbon.layout.bookmarks')).toHaveAttribute('aria-pressed', 'false');
  expect(side.queryByTestId('bookmarks-panel')).toBeNull();
  fireEvent.click(command('ribbon.layout.bookmarks'));
  flushSync();
  expect(side.getByTestId('bookmark-0')).toHaveTextContent('Page 1');
});

it('PDF Bookmarks panel adds, renames, retargets, indents, outdents and deletes in the saved outline with undo', async () => {
  viewStore.setState({ leftPanel: 'bookmarks' });
  const side = renderSvelte(LeftPanel, {});
  const button = (id: string) => command(id);
  const pick = (key: string) => {
    fireEvent.click(side.getByTestId(`bookmark-${key}`));
    flushSync();
  };
  expect(button('bookmarks.Rename')).toBeDisabled();

  // Add: one for page 1, one for page 3
  fireEvent.click(button('bookmarks.Add'));
  await outlineIs([leaf('Page 1', 0)]);
  viewStore.getState().goToPage(2);
  flushSync();
  fireEvent.click(button('bookmarks.Add'));
  await outlineIs([leaf('Page 1', 0), leaf('Page 3', 2)]);

  // Rename: commit with Enter
  pick('1');
  fireEvent.click(button('bookmarks.Rename'));
  flushSync();
  const input = command<HTMLInputElement>('bookmarks.Rename.input');
  fireEvent.input(input, { target: { value: '  Chapter  ' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  flushSync();
  await outlineIs([leaf('Page 1', 0), leaf('Chapter', 2)]);
  expect(side.getByText('Chapter')).toHaveAttribute('title', 'Chapter');

  // Set target: clicking a bookmark goes to its page; then point it at page 4
  pick('1');
  expect(viewStore.getState().currentPage).toBe(2);
  viewStore.getState().goToPage(3);
  flushSync();
  fireEvent.click(button('bookmarks.SetTarget'));
  await outlineIs([leaf('Page 1', 0), leaf('Chapter', 3)]);

  // Indent: the first bookmark cannot be indented; the second becomes its child
  pick('0');
  fireEvent.click(button('bookmarks.Indent'));
  expect(await savedOutline()).toEqual([leaf('Page 1', 0), leaf('Chapter', 3)]);
  pick('1');
  expect(button('bookmarks.Outdent')).toBeDisabled();
  fireEvent.click(button('bookmarks.Indent'));
  await outlineIs([leaf('Page 1', 0, [leaf('Chapter', 3)])]);

  // Outdent: the child moves back after its parent
  pick('0.0');
  fireEvent.click(button('bookmarks.Outdent'));
  await outlineIs([leaf('Page 1', 0), leaf('Chapter', 3)]);

  // Delete
  pick('0');
  fireEvent.click(button('bookmarks.Delete'));
  await outlineIs([leaf('Chapter', 3)]);
  expect(side.getByTestId('bookmark-0')).toHaveTextContent('Chapter');

  // Undo walks back through each committed edit
  expect(await undoDocumentOp()).toBe(true);
  expect(await savedOutline()).toEqual([leaf('Page 1', 0), leaf('Chapter', 3)]);
  expect(await undoDocumentOp()).toBe(true);
  expect(await savedOutline()).toEqual([leaf('Page 1', 0, [leaf('Chapter', 3)])]);
  await waitFor(() => expect(side.getByTestId('bookmark-0.0')).toHaveTextContent('Chapter'));
});

// docs/spec/accessibility.md, Keyboard: a row a pointer selects has a focusable control
it('PDF Bookmarks from the keyboard: the title is a button that goes to its page, F2 renames, the fold button is named', async () => {
  viewStore.setState({ leftPanel: 'bookmarks' });
  const side = renderSvelte(LeftPanel, {});
  fireEvent.click(command('bookmarks.Add'));
  await outlineIs([leaf('Page 1', 0)]);
  viewStore.getState().goToPage(2);
  flushSync();
  fireEvent.click(command('bookmarks.Add'));
  await outlineIs([leaf('Page 1', 0), leaf('Page 3', 2)]);
  const title = side.getByRole('button', { name: 'Page 3' });
  viewStore.getState().goToPage(0);
  flushSync();
  // a keyboard press on a button arrives as its click
  title.click();
  flushSync();
  expect(viewStore.getState().currentPage).toBe(2);
  expect(title).toHaveAttribute('aria-current', 'true');
  fireEvent.keyDown(title, { key: 'F2' });
  flushSync();
  expect(command<HTMLInputElement>('bookmarks.Rename.input').value).toBe('Page 3');
  expect(side.getAllByRole('button', { name: /^(Expand|Collapse) Page 1$/ })).toHaveLength(1);
  // Escape gives the name up and Enter takes it; either way the focus is back on the title
  const rename = (value: string, key: string) => {
    const field = side.getByRole('textbox', { name: 'Rename' });
    fireEvent.input(field, { target: { value } });
    fireEvent.keyDown(field, { key });
  };
  rename('Dropped', 'Escape');
  await waitFor(() => expect(side.getByRole('button', { name: 'Page 3' })).toHaveFocus());
  fireEvent.keyDown(side.getByRole('button', { name: 'Page 3' }), { key: 'F2' });
  flushSync();
  rename('Results', 'Enter');
  await outlineIs([leaf('Page 1', 0), leaf('Results', 2)]);
  await waitFor(() => expect(side.getByRole('button', { name: 'Results' })).toHaveFocus());
  // Delete turns itself off, and most of its toolbar: the next control of the panel
  const remove = command<HTMLButtonElement>('bookmarks.Delete');
  remove.focus();
  fireEvent.keyDown(remove, { key: 'Enter' });
  remove.click();
  await outlineIs([leaf('Page 1', 0)]);
  await waitFor(() => expect(side.getByRole('button', { name: 'Page 1' })).toHaveFocus());
});
