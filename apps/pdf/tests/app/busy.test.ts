// SPDX-License-Identifier: Apache-2.0
import { fireEvent, screen } from '@testing-library/dom';
import { flushSync, mount, unmount } from 'svelte';
import { afterEach, expect, it, vi } from 'vitest';
import Busy from '@/app/components/Busy.svelte';
import { uiStore } from '@/app/stores/uiStore';
import { changeLanguage, i18next, initI18n } from '@/app/i18n';

let component: ReturnType<typeof mount>;
afterEach(async () => {
  await unmount(component);
  uiStore.getState().setBusy(null);
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

it('PDF busy progress stays above dialogs and cancels the operation', async () => {
  await initI18n('en');
  const dialog = document.body.appendChild(document.createElement('dialog'));
  dialog.showModal();
  // A popover outside an open modal dialog is inert; only a later modal dialog takes over.
  const shown = vi.spyOn(HTMLDialogElement.prototype, 'showModal');
  const target = document.body.appendChild(document.createElement('div'));
  component = mount(Busy, { target });
  flushSync(() => {
    uiStore.getState().setBusy('textFonts');
    uiStore.getState().setBusyDetail('1 / 3');
    uiStore.getState().setBusyCancel(() => uiStore.getState().setBusy(null));
  });
  const busy = screen.getByTestId('busy');
  expect(busy.tagName).toBe('DIALOG');
  expect(shown.mock.contexts).toEqual([busy]);
  const escape = new Event('cancel', { cancelable: true });
  busy.dispatchEvent(escape);
  expect(escape.defaultPrevented).toBe(true);
  expect(busy).toHaveTextContent(i18next.t('status.loadingTextFont'));
  expect(screen.getByTestId('busy-detail')).toHaveTextContent('1 / 3');
  await changeLanguage('fr');
  flushSync();
  expect(busy).toHaveTextContent(i18next.t('status.loadingTextFont'));
  expect(screen.getByTestId('busy-cancel')).toHaveTextContent(i18next.t('common.cancel'));
  flushSync(() => fireEvent.click(screen.getByTestId('busy-cancel')));
  expect(screen.queryByTestId('busy')).toBeNull();
  expect(dialog.open).toBe(true);
});

it('PDF busy progress outside dialogs is a popover that leaves focus alone', async () => {
  await initI18n('en');
  const shown = vi.spyOn(HTMLElement.prototype, 'showPopover');
  const target = document.body.appendChild(document.createElement('div'));
  component = mount(Busy, { target });
  flushSync(() => uiStore.getState().setBusy('textFonts'));
  const busy = screen.getByTestId('busy');
  expect(busy).toHaveAttribute('popover', 'manual');
  expect(shown.mock.contexts).toEqual([busy]);
});
