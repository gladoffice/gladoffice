// SPDX-License-Identifier: Apache-2.0
import '../engine/helpers/pdfium';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { BookmarksPanel } from '@/app/components/panels/BookmarksPanel';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useViewStore } from '@/app/stores/viewStore';
import { useHistoryStore } from '@/app/stores/historyStore';
import { writeBookmarks, readBookmarks } from '@/engine/pdfium/bookmarks';
import { headingFixture } from '../engine/helpers/headingFixture';
import { createBlankDocument } from '@/engine/pdfium/create';
import { initI18n, changeLanguage } from '@/app/i18n';

afterEach(() => {
  cleanup();
  useDocumentStore.getState().close();
});
it('PDF narrow bookmark toolbar retains every action without changing the outline', async () => {
  await initI18n();
  await changeLanguage('en');
  await useDocumentStore.getState().openBytes({
    name: 'bookmarks.pdf',
    bytes: await createBlankDocument(1),
  });
  const doc = useDocumentStore.getState().doc!;
  writeBookmarks(doc, [
    {
      title: 'Parent bookmark',
      pageIndex: 0,
      children: [{ title: 'Child bookmark', pageIndex: 0, children: [] }],
    },
  ]);
  const before = doc.save();
  const view = render(<BookmarksPanel />);
  const add = view.getByRole('button', { name: 'Add bookmark for the current page' });
  const toolbar = add.parentElement!;
  expect(toolbar).toHaveClass('flex-wrap', 'sm:flex-nowrap');
  expect(toolbar.querySelectorAll('button')).toHaveLength(6);
  fireEvent.click(view.getByTestId('bookmark-0.0'));
  for (const button of toolbar.querySelectorAll('button')) {
    expect(button).toBeEnabled();
    button.focus();
    expect(button).toHaveFocus();
  }
  fireEvent.click(view.getByRole('button', { name: 'Rename' }));
  const title = view.getByDisplayValue('Child bookmark');
  expect(title).toHaveFocus();
  fireEvent.keyDown(title, { key: 'Escape' });
  expect(view.getByText('Child bookmark')).toBeInTheDocument();
  expect(useDocumentStore.getState().dirty).toBe(false);
  expect(doc.save()).toEqual(before);
});
it('PDF bookmark fallback navigates to heading geometry without changing document bytes', async () => {
  await initI18n();
  await changeLanguage('en');
  await useDocumentStore
    .getState()
    .openBytes({ name: 'headings.pdf', bytes: await headingFixture() });
  const before = useDocumentStore.getState().doc!.save();
  const history = useHistoryStore.getState();
  const view = render(<BookmarksPanel />);
  await waitFor(() => expect(view.getByTestId('heading-outline')).toBeTruthy());
  fireEvent.click(view.getByRole('button', { name: 'Section 2' }));
  expect(useViewStore.getState().scrollTarget).toMatchObject({
    page: 1,
    fraction: expect.any(Number),
  });
  expect(useViewStore.getState().scrollTarget!.fraction).toBeGreaterThan(0.4);
  expect(useDocumentStore.getState().dirty).toBe(false);
  expect(readBookmarks(useDocumentStore.getState().doc!)).toEqual([]);
  expect(useDocumentStore.getState().doc!.save()).toEqual(before);
  expect(useHistoryStore.getState()).toBe(history);
});
it('PDF embedded bookmarks win and stale heading scans cannot replace a new outline', async () => {
  await initI18n();
  await changeLanguage('en');
  await useDocumentStore.getState().openBytes({ name: 'old.pdf', bytes: await headingFixture() });
  const view = render(<BookmarksPanel />);
  const bytes = await createBlankDocument(1);
  await act(async () => {
    await useDocumentStore.getState().openBytes({ name: 'new.pdf', bytes });
    writeBookmarks(useDocumentStore.getState().doc!, [
      { title: 'Authored bookmark', pageIndex: 0, children: [] },
    ]);
    useDocumentStore.getState().bump();
  });
  await waitFor(() => expect(view.getByText('Authored bookmark')).toBeTruthy());
  expect(view.queryByTestId('heading-outline')).toBeNull();
  expect(view.queryByText('Chapter 1')).toBeNull();
});
