// SPDX-License-Identifier: Apache-2.0
import '../engine/helpers/pdfium';
import { fireEvent, waitFor, within } from '@testing-library/dom';
import { flushSync, mount, unmount } from 'svelte';
import { afterEach, expect, it, vi } from 'vitest';
import BookmarksPanel from '@/app/components/panels/BookmarksPanel.svelte';
import { documentStore } from '@/app/stores/documentStore';
import { viewStore } from '@/app/stores/viewStore';
import { historyStore } from '@/app/stores/historyStore';
import {
  MAX_OUTLINE_DEPTH,
  readBookmarks,
  writeBookmarks,
  type Bookmark,
} from '@/engine/pdfium/bookmarks';
import { withUtf16 } from '@/engine/pdfium/memory';
import { uiStore } from '@/app/stores/uiStore';
import { headingFixture } from '../engine/helpers/headingFixture';
import { createBlankDocument } from '@/engine/pdfium/create';
import headingOutlineSource from '@/web-svelte/HeadingOutline.svelte?raw';
import { initI18n, changeLanguage } from '@/app/i18n.svelte';
import HeadingOutline from '@/web-svelte/HeadingOutline.svelte';
import { en } from '@/locales/en';

const mounted: ReturnType<typeof mount>[] = [];
function setup() {
  const target = document.createElement('div');
  document.body.append(target);
  mounted.push(mount(BookmarksPanel, { target }));
  flushSync();
  return { ...within(target), container: target };
}

afterEach(async () => {
  for (const item of mounted.splice(0)) await unmount(item);
  document.body.replaceChildren();
  documentStore.getState().close();
});
it('PDF narrow bookmark toolbar retains every action without changing the outline', async () => {
  await initI18n();
  await changeLanguage('en');
  await documentStore.getState().openBytes({
    name: 'bookmarks.pdf',
    bytes: await createBlankDocument(1),
  });
  const doc = documentStore.getState().doc!;
  writeBookmarks(doc, [
    {
      title: 'Parent bookmark',
      pageIndex: 0,
      children: [{ title: 'Child bookmark', pageIndex: 0, children: [] }],
    },
  ]);
  const before = doc.save();
  const view = setup();
  const add = view.getByRole('button', { name: 'Add bookmark for the current page' });
  const toolbar = add.parentElement!;
  expect(toolbar).toHaveClass('toolbar');
  expect(toolbar.querySelectorAll('button')).toHaveLength(6);
  fireEvent.click(view.getByTestId('bookmark-0.0'));
  flushSync();
  for (const button of toolbar.querySelectorAll('button')) {
    expect(button).toBeEnabled();
    button.focus();
    expect(button).toHaveFocus();
  }
  fireEvent.click(view.getByRole('button', { name: 'Rename' }));
  flushSync();
  const title = view.getByDisplayValue('Child bookmark');
  expect(title).toHaveFocus();
  fireEvent.keyDown(title, { key: 'Escape' });
  flushSync();
  expect(view.getByText('Child bookmark')).toBeInTheDocument();
  expect(documentStore.getState().dirty).toBe(false);
  expect(doc.save()).toEqual(before);
});
it('PDF bookmark rename that the engine refuses leaves the shown outline as the file has it', async () => {
  await initI18n();
  await changeLanguage('en');
  await documentStore.getState().openBytes({
    name: 'deep.pdf',
    bytes: await createBlankDocument(1),
  });
  const doc = documentStore.getState().doc!;
  // an outline one level deeper than a read holds (made elsewhere): edits are refused
  let node: Bookmark = { title: 'Leaf', pageIndex: 0, children: [] };
  for (let i = MAX_OUTLINE_DEPTH - 2; i >= 0; i--)
    node = { title: i ? `Level ${i}` : 'Top', pageIndex: 0, children: [node] };
  writeBookmarks(doc, [node]);
  let leaf = doc.m.FPDFBookmark_GetFirstChild(doc.handle, 0);
  for (let child; (child = doc.m.FPDFBookmark_GetFirstChild(doc.handle, leaf));) leaf = child;
  withUtf16(doc.m, 'Hidden', (ptr) => doc.m.EPDFBookmark_AppendChild(doc.handle, leaf, ptr));
  documentStore.getState().bump();
  const view = setup();
  await waitFor(() => expect(view.getByText('Top')).toBeTruthy());
  fireEvent.click(view.getByTestId('bookmark-0'));
  flushSync();
  fireEvent.click(view.getByRole('button', { name: 'Rename' }));
  flushSync();
  const input = view.getByDisplayValue('Top');
  fireEvent.input(input, { target: { value: 'Renamed' } });
  fireEvent.blur(input);
  flushSync();
  await waitFor(() => expect(uiStore.getState().errorDialog).toBeTruthy());
  flushSync();
  // it says why, not the generic error
  expect(uiStore.getState().errorDialog).toMatchObject({
    message: en['panels.bookmarkOutlineTooLarge'],
  });
  expect(view.queryByText('Renamed')).toBeNull();
  expect(view.getByText('Top')).toBeTruthy();
  expect(readBookmarks(doc)[0]!.title).toBe('Top');
  uiStore.getState().clearError();
});

it('PDF bookmark Add that the engine refuses leaves the selection where it was', async () => {
  await initI18n();
  await changeLanguage('en');
  await documentStore.getState().openBytes({
    name: 'deep.pdf',
    bytes: await createBlankDocument(1),
  });
  const doc = documentStore.getState().doc!;
  let node: Bookmark = { title: 'Leaf', pageIndex: 0, children: [] };
  for (let i = MAX_OUTLINE_DEPTH - 2; i >= 0; i--)
    node = { title: i ? `Level ${i}` : 'Top', pageIndex: 0, children: [node] };
  writeBookmarks(doc, [node, { title: 'Second', pageIndex: 0, children: [] }]);
  let leaf = doc.m.FPDFBookmark_GetFirstChild(doc.handle, 0);
  for (let child; (child = doc.m.FPDFBookmark_GetFirstChild(doc.handle, leaf));) leaf = child;
  withUtf16(doc.m, 'Hidden', (ptr) => doc.m.EPDFBookmark_AppendChild(doc.handle, leaf, ptr));
  documentStore.getState().bump();
  const view = setup();
  await waitFor(() => expect(view.getByText('Second')).toBeTruthy());
  fireEvent.click(view.getByTestId('bookmark-0'));
  flushSync();
  fireEvent.click(view.getByRole('button', { name: en['panels.bookmarkAdd'] }));
  flushSync();
  await waitFor(() => expect(uiStore.getState().errorDialog).toBeTruthy());
  flushSync();
  uiStore.getState().clearError();
  // Delete now would remove the selected bookmark, never its sibling
  expect(view.getByTestId('bookmark-0').classList.contains('selected')).toBe(true);
  expect(view.getByTestId('bookmark-1').classList.contains('selected')).toBe(false);
  expect(readBookmarks(doc).map((b) => b.title)).toEqual(['Top', 'Second']);
});

it('PDF bookmark fallback navigates to heading geometry without changing document bytes', async () => {
  await initI18n();
  await changeLanguage('en');
  await documentStore.getState().openBytes({ name: 'headings.pdf', bytes: await headingFixture() });
  const before = documentStore.getState().doc!.save();
  const history = historyStore.getState();
  const view = setup();
  await waitFor(() => expect(view.getByTestId('heading-outline')).toBeTruthy());
  fireEvent.click(view.getByRole('button', { name: 'Section 2' }));
  flushSync();
  expect(viewStore.getState().scrollTarget).toMatchObject({
    page: 1,
    fraction: expect.any(Number),
  });
  expect(viewStore.getState().scrollTarget!.fraction).toBeGreaterThan(0.4);
  expect(documentStore.getState().dirty).toBe(false);
  expect(readBookmarks(documentStore.getState().doc!)).toEqual([]);
  expect(documentStore.getState().doc!.save()).toEqual(before);
  expect(historyStore.getState()).toBe(history);
});
it('PDF embedded bookmarks win and stale heading scans cannot replace a new outline', async () => {
  await initI18n();
  await changeLanguage('en');
  await documentStore.getState().openBytes({ name: 'old.pdf', bytes: await headingFixture() });
  const view = setup();
  const bytes = await createBlankDocument(1);
  {
    await documentStore.getState().openBytes({ name: 'new.pdf', bytes });
    writeBookmarks(documentStore.getState().doc!, [
      { title: 'Authored bookmark', pageIndex: 0, children: [] },
    ]);
    documentStore.getState().bump();
  }
  flushSync();
  await waitFor(() => expect(view.getByText('Authored bookmark')).toBeTruthy());
  expect(view.queryByTestId('heading-outline')).toBeNull();
  expect(view.queryByText('Chapter 1')).toBeNull();
});

it('PDF heading outline toggles have their own name and indent on the logical start side', async () => {
  await initI18n();
  await changeLanguage('en');
  const nodes = [
    {
      title: 'Introduction',
      pageIndex: 0,
      fraction: 0.1,
      children: [{ title: 'Detail', pageIndex: 0, fraction: 0.3, children: [] }],
    },
  ];
  const target = document.createElement('div');
  document.body.append(target);
  mounted.push(mount(HeadingOutline, { target, props: { nodes, onNavigate: vi.fn() } }));
  flushSync();
  const view = { ...within(target), container: target };
  expect(view.getAllByRole('button', { name: 'Introduction' })).toHaveLength(1);
  expect(view.getByRole('button', { name: en['view.subheadings'] })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  expect(view.getByRole('region', { name: en['view.headingOutline'] })).toBeInTheDocument();
  for (const list of view.container.querySelectorAll('ul')) expect(list).toHaveClass('tree');
  expect(view.getByTestId('heading-.0')).toHaveClass('heading-link');
  // indent and alignment on the logical start side (HeadingOutline's styles)
  expect(headingOutlineSource).toMatch(/\.tree \{[^}]*padding-inline-start: 0\.75rem;[^}]*\}/);
  expect(headingOutlineSource).toMatch(/\.heading-link \{[^}]*text-align: start;[^}]*\}/);
});
