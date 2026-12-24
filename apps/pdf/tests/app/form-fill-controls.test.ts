// SPDX-License-Identifier: Apache-2.0
import { fireEvent } from '@testing-library/dom';
import { flushSync } from 'svelte';
import { renderSvelte, cleanupSvelte } from './svelte-render';
import { createComponentProps } from '@gladoffice/ui/svelte/component-props';
import { afterEach, expect, it, vi } from 'vitest';
import FormFillControls from '@/web-svelte/FormFillControls.svelte';
import FormFillControl from '@/app/components/stage/FormFillControl.svelte';
import { FIELD, FIELD_FLAG, type FormField } from '@/engine/pdfium/forms';
const labels = {
  previous: 'Previous field',
  next: 'Next field',
  finish: 'Finish filling',
  progress: '2 / 4',
  check: 'Check mark',
  cross: 'Cross mark',
  group: 'Fill form',
};
afterEach(cleanupSvelte);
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
  const initial = createComponentProps(props());
  const view = renderSvelte(FormFillControls, initial);
  const next = view.getByRole('button', { name: 'Next field' });
  next.focus();
  flushSync(() => {
    initial.labels = { ...labels, next: 'Next updated', progress: '3 / 4' };
    initial.current = 3;
  });
  expect(view.getByRole('button', { name: 'Next updated' })).toBe(next);
  expect(next).toHaveFocus();
  expect(view.getByRole('status')).toHaveTextContent('3 / 4');
  fireEvent.click(next);
  expect(initial.onNext).toHaveBeenCalledOnce();
});
it('form controls route finish and flat marks and disable unavailable actions', () => {
  const initial = createComponentProps(props());
  const view = renderSvelte(FormFillControls, initial);
  fireEvent.click(view.getByRole('button', { name: 'Previous field' }));
  fireEvent.click(view.getByRole('button', { name: 'Finish filling' }));
  fireEvent.click(view.getByRole('button', { name: 'Check mark' }));
  fireEvent.click(view.getByRole('button', { name: 'Cross mark' }));
  expect(initial.onPrevious).toHaveBeenCalledOnce();
  expect(initial.onFinish).toHaveBeenCalledOnce();
  expect(initial.onMark.mock.calls).toEqual([['check'], ['cross']]);
  flushSync(() => {
    initial.busy = true;
  });
  for (const button of view.getAllByRole('button')) expect(button).toBeDisabled();
});
it('a password field of several lines hides its text and keeps its lines', () => {
  const shown = (flags: number) => {
    const field = { type: FIELD.TEXTFIELD, index: 0, name: 'f', flags, value: 'one\ntwo' };
    const view = renderSvelte(FormFillControl, {
      field: { alternateName: '', readOnly: false, checked: false, ...field } as FormField,
      pageIndex: 0,
      style: '',
      zoom: 1,
      signatureTarget: null,
    });
    const area = view.container.querySelector('textarea')!;
    expect(area.value).toBe('one\ntwo');
    const secret = area.classList.contains('secret');
    cleanupSvelte();
    return secret;
  };
  expect(shown(FIELD_FLAG.MULTILINE | FIELD_FLAG.PASSWORD)).toBe(true);
  expect(shown(FIELD_FLAG.MULTILINE)).toBe(false);
});
