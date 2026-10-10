// SPDX-License-Identifier: Apache-2.0
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { SvelteFeature } from '@/app/components/SvelteFeature';
import XfaWarning from '@/web-svelte/XfaWarning.svelte';
import type { XfaWarningLabels, XfaWarningState } from '@/app/forms/xfa-warning';

const labels: XfaWarningLabels = {
  title: 'XFA form',
  openMessage: 'Only AcroForms are supported.',
  saveTitle: 'Save this XFA form?',
  saveMessage: 'XFA data may be lost.',
  continueSave: 'Save anyway',
  close: 'Close',
  cancel: 'Cancel',
};
beforeEach(() => {
  // jsdom has no modal top layer; the browser supplies its focus trap/inertness.
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.open = true;
      },
    },
    close: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.open = false;
      },
    },
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
  document.body.replaceChildren();
});

it('PDF XFA dialog keeps focus across live labels and cancels on Escape', () => {
  const state: XfaWarningState = { kind: 'save' };
  const onRespond = vi.fn();
  const view = render(
    <SvelteFeature component={XfaWarning} props={{ state, labels, onRespond }} />,
  );
  const cancel = view.getByRole('button', { name: 'Cancel' });
  expect(cancel).toHaveFocus();
  expect(view.getByRole('dialog', { name: labels.saveTitle })).toHaveTextContent(
    labels.saveMessage,
  );
  view.rerender(
    <SvelteFeature
      component={XfaWarning}
      props={{
        state,
        labels: { ...labels, cancel: 'Cancel updated', saveTitle: 'Updated title' },
        onRespond,
      }}
    />,
  );
  expect(view.getByRole('button', { name: 'Cancel updated' })).toBe(cancel);
  expect(cancel).toHaveFocus();
  fireEvent(view.getByRole('dialog'), new Event('cancel', { cancelable: true }));
  expect(onRespond).toHaveBeenLastCalledWith(state, false);
});

it('confirmation returns the exact current state and open notice has only Close', () => {
  const onRespond = vi.fn();
  const opened: XfaWarningState = { kind: 'open' };
  const view = render(
    <SvelteFeature component={XfaWarning} props={{ state: opened, labels, onRespond }} />,
  );
  expect(view.queryByRole('button', { name: 'Save anyway' })).toBeNull();
  fireEvent.click(view.getByRole('button', { name: 'Close' }));
  expect(onRespond).toHaveBeenLastCalledWith(opened, false);
  const save: XfaWarningState = { kind: 'save' };
  view.rerender(
    <SvelteFeature component={XfaWarning} props={{ state: save, labels, onRespond }} />,
  );
  fireEvent.click(view.getByRole('button', { name: 'Save anyway' }));
  expect(onRespond).toHaveBeenLastCalledWith(save, true);
});

it('unmount cancels the current request and restores its launcher', () => {
  const launcher = document.createElement('button');
  document.body.append(launcher);
  launcher.focus();
  const onRespond = vi.fn();
  const state: XfaWarningState = { kind: 'save' };
  const view = render(
    <SvelteFeature component={XfaWarning} props={{ state, labels, onRespond }} />,
  );
  view.unmount();
  flushSync();
  expect(onRespond).toHaveBeenCalledWith(state, false);
  expect(launcher).toHaveFocus();
});
