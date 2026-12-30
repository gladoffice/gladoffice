// SPDX-License-Identifier: Apache-2.0
import '../engine/helpers/pdfium';
import { readFileSync } from 'node:fs';
import { fireEvent, screen } from '@testing-library/dom';
import { flushSync, mount, unmount } from 'svelte';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import FindBar from '@/app/components/FindBar.svelte';
import { documentStore } from '@/app/stores/documentStore';
import { createBlankDocument } from '@/engine/pdfium/create';
import { annotationStore } from '@/app/stores/annotationStore';
import { viewStore } from '@/app/stores/viewStore';
import { initI18n, changeLanguage } from '@/app/i18n.svelte';
import findBarSource from '@/app/components/FindBar.svelte?raw';

let component: ReturnType<typeof mount>;
beforeEach(async () => {
  await initI18n();
  await changeLanguage('en');
  annotationStore.setState({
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
  documentStore.getState().close();
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function render() {
  const target = document.createElement('div');
  document.body.append(target);
  component = mount(FindBar, { target });
  flushSync();
  return screen;
}

// docs/spec/accessibility.md, Keyboard, Escape
it('PDF Find says its count and gives the focus to the page when it closes', async () => {
  const stage = document.createElement('div');
  stage.tabIndex = 0;
  stage.dataset.testid = 'page-stage';
  document.body.append(stage);
  const view = render();
  expect(view.getByRole('textbox', { name: 'Search this PDF…' })).toHaveFocus();
  // the count that grows during a search is not said, its end is
  expect(view.getByTestId('find-count')).toHaveAttribute('aria-hidden', 'true');
  expect(view.getByRole('status')).toHaveTextContent(/^$/);
  fireEvent.keyDown(view.getByTestId('find-input'), { key: 'Escape' });
  flushSync();
  await vi.waitFor(() => expect(stage).toHaveFocus());
});

it('PDF Find wraps narrow controls and preserves keyboard search navigation', () => {
  const view = render();
  const bar = view.getByTestId('find-bar');
  const input = view.getByTestId('find-input');
  expect(bar).toHaveClass('find-bar');
  expect(input).toHaveClass('find-input');
  // narrow: the bar wraps and scrolls, the field takes a whole line (FindBar's styles)
  const barRule = /\n {2}\.find-bar \{([^}]*)\}/.exec(findBarSource)![1];
  expect(barRule).toContain('flex-wrap: wrap;');
  expect(barRule).toContain('max-height: 50%;');
  expect(barRule).toContain('overflow-y: auto;');
  expect(findBarSource).toMatch(/\.find-input \{[^}]*width: 100%;[^}]*\}/);
  expect(input).toHaveFocus();
  fireEvent.input(input, { target: { value: 'Mobile' } });
  expect(annotationStore.getState().findQuery).toBe('Mobile');
  flushSync();
  flushSync(() => {
    annotationStore.getState().setFindHits(
      [
        { pageIndex: 0, start: 0, count: 6, rects: [] },
        { pageIndex: 1, start: 0, count: 6, rects: [] },
      ],
      0,
    );
  });
  // an input method's keys pick a candidate or cancel the conversion
  for (const key of ['Enter', 'Escape'])
    flushSync(() => fireEvent.keyDown(input, { key, keyCode: 229 }));
  expect(annotationStore.getState()).toMatchObject({ findCurrent: 0, findOpen: true });
  flushSync(() => fireEvent.keyDown(input, { key: 'Enter' }));
  expect(annotationStore.getState().findCurrent).toBe(1);
  expect(viewStore.getState().currentPage).toBe(1);
  flushSync(() => fireEvent.keyDown(input, { key: 'Enter', shiftKey: true }));
  expect(annotationStore.getState().findCurrent).toBe(0);
  fireEvent.click(view.getByTestId('find-next'));
  expect(annotationStore.getState().findCurrent).toBe(1);
  for (const checkbox of view.getAllByRole('checkbox')) fireEvent.click(checkbox);
  expect(annotationStore.getState()).toMatchObject({
    findMatchCase: true,
    findWholeWord: true,
  });
  flushSync(() => fireEvent.keyDown(input, { key: 'Escape' }));
  expect(view.queryByTestId('find-bar')).not.toBeInTheDocument();
  flushSync(() => annotationStore.getState().setFindOpen(true));
  expect(view.getByTestId('find-input')).toHaveFocus();
  expect(view.getByTestId('find-input')).toHaveValue('Mobile');
  flushSync(() => fireEvent.click(view.getByRole('button', { name: 'Close' })));
  expect(view.queryByTestId('find-bar')).not.toBeInTheDocument();
});

it('PDF Find searches real text again after query, option and document changes', async () => {
  await documentStore.getState().openBytes({
    name: 'subset-fonts.pdf',
    bytes: new Uint8Array(readFileSync('tests/fixtures/subset-fonts.pdf')),
  });
  vi.useFakeTimers();
  // fake timers do not hold message tasks: without this the search ends at any time
  vi.stubGlobal('scheduler', { yield: async () => {} });
  const view = render();
  const input = view.getByTestId('find-input');
  // the debounce, then the search's page-by-page steps to its end
  const search = async () => {
    await vi.advanceTimersByTimeAsync(150);
    flushSync();
  };
  flushSync(() => fireEvent.input(input, { target: { value: 'FOX' } }));
  expect(annotationStore.getState().findHits).toHaveLength(0);
  await search();
  expect(view.getByTestId('find-count')).toHaveTextContent('1 of 1');
  flushSync(() => fireEvent.click(view.getByRole('checkbox', { name: 'Match case' })));
  await search();
  expect(view.getByTestId('find-count')).toHaveTextContent('No matches');
  flushSync(() => fireEvent.input(input, { target: { value: 'fo' } }));
  await search();
  expect(view.getByTestId('find-count')).toHaveTextContent('1 of 1');
  flushSync(() => fireEvent.click(view.getByRole('checkbox', { name: 'Whole word' })));
  await search();
  expect(view.getByTestId('find-count')).toHaveTextContent('No matches');
  flushSync(() => fireEvent.input(input, { target: { value: 'fox' } }));
  await search();
  expect(view.getByTestId('find-count')).toHaveTextContent('1 of 1');
  await documentStore.getState().replaceBytes(await createBlankDocument());
  flushSync();
  await search();
  expect(view.getByTestId('find-count')).toHaveTextContent('No matches');
  flushSync(() => fireEvent.input(input, { target: { value: '   ' } }));
  expect(annotationStore.getState().findHits).toHaveLength(0);
  flushSync(() => fireEvent.keyDown(input, { key: 'Escape' }));
  await search();
  expect(view.queryByTestId('find-bar')).toBeNull();
});

it('PDF Find shows no count while a search has found nothing yet', async () => {
  await documentStore.getState().openBytes({
    name: 'subset-fonts.pdf',
    bytes: new Uint8Array(readFileSync('tests/fixtures/subset-fonts.pdf')),
  });
  vi.useFakeTimers();
  // the search stays between two pages until the test lets it go on
  let goOn!: () => void;
  const held = new Promise<void>((resolve) => (goOn = resolve));
  const yielded = vi.fn(() => held);
  vi.stubGlobal('scheduler', { yield: yielded });
  const view = render();
  const input = view.getByTestId('find-input');
  const none = () => {
    expect(view.getByTestId('find-count')).toHaveTextContent(/^$/);
    expect(view.getByRole('status')).toHaveTextContent(/^$/);
  };
  flushSync(() => fireEvent.input(input, { target: { value: 'zebr' } }));
  none();
  await vi.advanceTimersByTimeAsync(150);
  // a key typed while a search runs
  flushSync(() => fireEvent.input(input, { target: { value: 'zebra' } }));
  none();
  // the debounce has passed and the search runs: no verdict yet
  await vi.advanceTimersByTimeAsync(150);
  flushSync();
  expect(yielded).toHaveBeenCalled();
  none();
  goOn();
  await vi.advanceTimersByTimeAsync(0);
  flushSync();
  expect(view.getByRole('status')).toHaveTextContent('No matches');
  expect(view.getByTestId('find-count')).toHaveTextContent('No matches');
});
