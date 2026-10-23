// SPDX-License-Identifier: Apache-2.0
import '../engine/helpers/pdfium';
import { readFileSync } from 'node:fs';
import { fireEvent, screen } from '@testing-library/dom';
import { flushSync, mount, unmount } from 'svelte';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import FindBar from '@/app/components/FindBar.svelte';
import { useDocumentStore } from '@/app/stores/documentStore';
import { createBlankDocument } from '@/engine/pdfium/create';
import { useAnnotationStore } from '@/app/stores/annotationStore';
import { useViewStore } from '@/app/stores/viewStore';
import { initI18n, changeLanguage } from '@/app/i18n';

let component: ReturnType<typeof mount>;
beforeEach(async () => {
  await initI18n();
  await changeLanguage('en');
  useAnnotationStore.setState({
    findOpen: true,
    findQuery: '',
    findMatchCase: false,
    findWholeWord: false,
    findHits: [],
    findCurrent: -1,
  });
});
afterEach(async () => {
  await unmount(component);
  useDocumentStore.getState().close();
  document.body.replaceChildren();
  vi.useRealTimers();
});

function render() {
  const target = document.createElement('div');
  document.body.append(target);
  component = mount(FindBar, { target });
  flushSync();
  return screen;
}

it('PDF Find wraps narrow controls and preserves keyboard search navigation', () => {
  const view = render();
  const bar = view.getByTestId('find-bar');
  const input = view.getByTestId('find-input');
  expect(bar).toHaveClass(
    'min-w-0',
    'flex-wrap',
    'sm:flex-nowrap',
    'max-h-[50%]',
    'overflow-y-auto',
  );
  expect(input).toHaveClass('min-w-0', 'w-full', 'sm:w-56');
  expect(input).toHaveFocus();
  fireEvent.input(input, { target: { value: 'Mobile' } });
  expect(useAnnotationStore.getState().findQuery).toBe('Mobile');
  flushSync();
  flushSync(() => {
    useAnnotationStore.getState().setFindHits(
      [
        { pageIndex: 0, start: 0, count: 6, rects: [] },
        { pageIndex: 1, start: 0, count: 6, rects: [] },
      ],
      0,
    );
  });
  flushSync(() => fireEvent.keyDown(input, { key: 'Enter' }));
  expect(useAnnotationStore.getState().findCurrent).toBe(1);
  expect(useViewStore.getState().currentPage).toBe(1);
  flushSync(() => fireEvent.keyDown(input, { key: 'Enter', shiftKey: true }));
  expect(useAnnotationStore.getState().findCurrent).toBe(0);
  fireEvent.click(view.getByTestId('find-next'));
  expect(useAnnotationStore.getState().findCurrent).toBe(1);
  for (const checkbox of view.getAllByRole('checkbox')) fireEvent.click(checkbox);
  expect(useAnnotationStore.getState()).toMatchObject({
    findMatchCase: true,
    findWholeWord: true,
  });
  flushSync(() => fireEvent.keyDown(input, { key: 'Escape' }));
  expect(view.queryByTestId('find-bar')).not.toBeInTheDocument();
  flushSync(() => useAnnotationStore.getState().setFindOpen(true));
  expect(view.getByTestId('find-input')).toHaveFocus();
  expect(view.getByTestId('find-input')).toHaveValue('Mobile');
  flushSync(() => fireEvent.click(view.getByRole('button', { name: 'Close' })));
  expect(view.queryByTestId('find-bar')).not.toBeInTheDocument();
});

it('PDF Find searches real text again after query, option and document changes', async () => {
  await useDocumentStore.getState().openBytes({
    name: 'subset-fonts.pdf',
    bytes: new Uint8Array(readFileSync('tests/fixtures/subset-fonts.pdf')),
  });
  vi.useFakeTimers();
  const view = render();
  const input = view.getByTestId('find-input');
  const search = () => flushSync(() => vi.advanceTimersByTime(150));
  flushSync(() => fireEvent.input(input, { target: { value: 'FOX' } }));
  expect(useAnnotationStore.getState().findHits).toHaveLength(0);
  search();
  expect(view.getByTestId('find-count')).toHaveTextContent('1 of 1');
  flushSync(() => fireEvent.click(view.getByRole('checkbox', { name: 'Match case' })));
  search();
  expect(view.getByTestId('find-count')).toHaveTextContent('No matches');
  flushSync(() => fireEvent.input(input, { target: { value: 'fo' } }));
  search();
  expect(view.getByTestId('find-count')).toHaveTextContent('1 of 1');
  flushSync(() => fireEvent.click(view.getByRole('checkbox', { name: 'Whole word' })));
  search();
  expect(view.getByTestId('find-count')).toHaveTextContent('No matches');
  flushSync(() => fireEvent.input(input, { target: { value: 'fox' } }));
  search();
  expect(view.getByTestId('find-count')).toHaveTextContent('1 of 1');
  await useDocumentStore.getState().replaceBytes(await createBlankDocument());
  flushSync();
  search();
  expect(view.getByTestId('find-count')).toHaveTextContent('No matches');
  flushSync(() => fireEvent.input(input, { target: { value: '   ' } }));
  expect(useAnnotationStore.getState().findHits).toHaveLength(0);
  flushSync(() => fireEvent.keyDown(input, { key: 'Escape' }));
  search();
  expect(view.queryByTestId('find-bar')).toBeNull();
});
