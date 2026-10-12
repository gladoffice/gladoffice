// SPDX-License-Identifier: Apache-2.0
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { SvelteFeature } from '@/app/components/SvelteFeature';
import FormFillControls from '@/web-svelte/FormFillControls.svelte';
const labels = {
  previous: 'Previous field',
  next: 'Next field',
  finish: 'Finish filling',
  progress: '2 / 4',
  check: 'Check mark',
  cross: 'Cross mark',
  group: 'Fill form',
};
afterEach(cleanup);
function props() {
  return {
    labels,
    current: 2,
    total: 4,
    canNavigate: true,
    canFinish: true,
    canMark: true,
    busy: false,
    onPrevious: vi.fn(),
    onNext: vi.fn(),
    onFinish: vi.fn(),
    onMark: vi.fn(),
  };
}
it('PDF form controls preserve focus and update labels without remounting', () => {
  const initial = props();
  const view = render(<SvelteFeature component={FormFillControls} props={initial} />);
  const next = view.getByRole('button', { name: 'Next field' });
  next.focus();
  view.rerender(
    <SvelteFeature
      component={FormFillControls}
      props={{
        ...initial,
        labels: { ...labels, next: 'Next updated', progress: '3 / 4' },
        current: 3,
      }}
    />,
  );
  expect(view.getByRole('button', { name: 'Next updated' })).toBe(next);
  expect(next).toHaveFocus();
  expect(view.getByRole('status')).toHaveTextContent('3 / 4');
  fireEvent.click(next);
  expect(initial.onNext).toHaveBeenCalledOnce();
});
it('form controls route finish and flat marks and disable unavailable actions', () => {
  const initial = props();
  const view = render(<SvelteFeature component={FormFillControls} props={initial} />);
  fireEvent.click(view.getByRole('button', { name: 'Previous field' }));
  fireEvent.click(view.getByRole('button', { name: 'Finish filling' }));
  fireEvent.click(view.getByRole('button', { name: 'Check mark' }));
  fireEvent.click(view.getByRole('button', { name: 'Cross mark' }));
  expect(initial.onPrevious).toHaveBeenCalledOnce();
  expect(initial.onFinish).toHaveBeenCalledOnce();
  expect(initial.onMark.mock.calls).toEqual([['check'], ['cross']]);
  view.rerender(<SvelteFeature component={FormFillControls} props={{ ...initial, busy: true }} />);
  for (const button of view.getAllByRole('button')) expect(button).toBeDisabled();
});
