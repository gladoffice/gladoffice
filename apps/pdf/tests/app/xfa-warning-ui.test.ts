// SPDX-License-Identifier: Apache-2.0
import { fireEvent } from '@testing-library/dom';
import { renderSvelte, cleanupSvelte } from './svelte-render';
import { createComponentProps } from '@gladoffice/ui/svelte/component-props';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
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
afterEach(async () => {
  await cleanupSvelte();
  vi.restoreAllMocks();
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
  document.body.replaceChildren();
});

it('PDF XFA dialog keeps focus across live labels and cancels on Escape', () => {
  const state: XfaWarningState = { kind: 'save' };
  const onRespond = vi.fn();
  const props = createComponentProps({ state, labels, onRespond });
  const view = renderSvelte(XfaWarning, props);
  const cancel = view.getByRole('button', { name: 'Cancel' });
  expect(cancel).toHaveFocus();
  expect(view.getByRole('dialog', { name: labels.saveTitle })).toHaveTextContent(
    labels.saveMessage,
  );
  flushSync(() => {
    props.labels = { ...labels, cancel: 'Cancel updated', saveTitle: 'Updated title' };
  });
  expect(view.getByRole('button', { name: 'Cancel updated' })).toBe(cancel);
  expect(cancel).toHaveFocus();
  fireEvent(view.getByRole('dialog'), new Event('cancel', { cancelable: true }));
  expect(onRespond).toHaveBeenLastCalledWith(state, false);
});

it('confirmation returns the exact current state and open notice has only Close buttons', () => {
  const onRespond = vi.fn();
  const opened: XfaWarningState = { kind: 'open' };
  const props = createComponentProps<{
    state: XfaWarningState;
    labels: XfaWarningLabels;
    onRespond: typeof onRespond;
  }>({ state: opened, labels, onRespond });
  const view = renderSvelte(XfaWarning, props);
  expect(view.queryByRole('button', { name: 'Save anyway' })).toBeNull();
  // the title bar's close button and the footer's Close; no other action
  const closers = view.getAllByRole('button', { name: 'Close' });
  expect(closers).toHaveLength(2);
  expect(view.getAllByRole('button')).toHaveLength(2);
  fireEvent.click(closers[0]!);
  expect(onRespond).toHaveBeenLastCalledWith(opened, false);
  fireEvent.click(closers[1]!);
  expect(onRespond).toHaveBeenLastCalledWith(opened, false);
  const save: XfaWarningState = { kind: 'save' };
  flushSync(() => {
    props.state = save;
  });
  fireEvent.click(view.getByRole('button', { name: 'Save anyway' }));
  expect(onRespond).toHaveBeenLastCalledWith(save, true);
});

it('unmount cancels the current request and restores its launcher', async () => {
  const launcher = document.createElement('button');
  document.body.append(launcher);
  launcher.focus();
  const onRespond = vi.fn();
  const state: XfaWarningState = { kind: 'save' };
  const props = createComponentProps({ state, labels, onRespond });
  const view = renderSvelte(XfaWarning, props);
  await view.unmount();
  flushSync();
  expect(onRespond).toHaveBeenCalledWith(state, false);
  expect(launcher).toHaveFocus();
});
