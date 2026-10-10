// SPDX-License-Identifier: Apache-2.0
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { FindBar } from '@/app/components/FindBar';
import { useAnnotationStore } from '@/app/stores/annotationStore';
import { useViewStore } from '@/app/stores/viewStore';
import { initI18n, changeLanguage } from '@/app/i18n';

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
afterEach(cleanup);

it('PDF Find wraps narrow controls and preserves keyboard search navigation', () => {
  const view = render(<FindBar />);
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
  fireEvent.change(input, { target: { value: 'Mobile' } });
  expect(useAnnotationStore.getState().findQuery).toBe('Mobile');
  act(() => {
    useAnnotationStore.getState().setFindHits(
      [
        { pageIndex: 0, start: 0, count: 6, rects: [] },
        { pageIndex: 1, start: 0, count: 6, rects: [] },
      ],
      0,
    );
  });
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(useAnnotationStore.getState().findCurrent).toBe(1);
  expect(useViewStore.getState().currentPage).toBe(1);
  fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
  expect(useAnnotationStore.getState().findCurrent).toBe(0);
  fireEvent.click(view.getByTestId('find-next'));
  expect(useAnnotationStore.getState().findCurrent).toBe(1);
  for (const checkbox of view.getAllByRole('checkbox')) fireEvent.click(checkbox);
  expect(useAnnotationStore.getState()).toMatchObject({
    findMatchCase: true,
    findWholeWord: true,
  });
  fireEvent.keyDown(input, { key: 'Escape' });
  expect(view.queryByTestId('find-bar')).not.toBeInTheDocument();
  act(() => useAnnotationStore.getState().setFindOpen(true));
  expect(view.getByTestId('find-input')).toHaveFocus();
  expect(view.getByTestId('find-input')).toHaveValue('Mobile');
  fireEvent.click(view.getByRole('button', { name: 'Close' }));
  expect(view.queryByTestId('find-bar')).not.toBeInTheDocument();
});
