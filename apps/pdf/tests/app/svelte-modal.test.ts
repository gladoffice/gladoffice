// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/dom';
import { createRawSnippet, flushSync, mount, unmount } from 'svelte';
import { changeLanguage, initI18n } from '@/app/i18n.svelte';
import Modal from '@/app/components/dialogs/Modal.svelte';

const mounted: ReturnType<typeof mount>[] = [];
beforeEach(async () => {
  await initI18n();
  await changeLanguage('en');
  // jsdom does not implement the browser's autofocus step when opening a dialog.
  vi.spyOn(HTMLDialogElement.prototype, 'showModal').mockImplementation(function (
    this: HTMLDialogElement,
  ) {
    this.open = true;
    this.querySelector<HTMLElement>('[autofocus]')?.focus();
  });
});
afterEach(async () => {
  for (const component of mounted.splice(0)) await unmount(component);
  document.body.replaceChildren();
  vi.restoreAllMocks();
});
function setup(autofocus = false) {
  const onClose = vi.fn();
  const component = mount(Modal, {
    target: document.body,
    props: {
      title: 'PDF modal',
      onClose,
      children: createRawSnippet(() => ({
        render: () =>
          `<div><input aria-label="Content"><input aria-label="Second" ${autofocus ? 'data-autofocus' : ''}></div>`,
      })),
    },
  });
  mounted.push(component);
  flushSync();
  return { component, onClose, dialog: screen.getByRole('dialog') };
}
it('PDF modal closes on Escape, the close button and a backdrop click but not on its padding', () => {
  const { dialog, onClose } = setup();
  expect(dialog).toHaveAccessibleName('PDF modal');
  expect(dialog).toHaveAccessibleDescription('PDF modal');
  vi.spyOn(dialog, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 100, 380, 200));
  fireEvent.click(dialog, { clientX: 110, clientY: 110 });
  fireEvent.click(screen.getByRole('textbox', { name: 'Content' }));
  expect(onClose).not.toHaveBeenCalled();
  // Browsers dispatch cancel for Escape; jsdom has no native dialog keyboard handling.
  const escape = new Event('cancel', { cancelable: true });
  dialog.dispatchEvent(escape);
  expect(escape.defaultPrevented).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  fireEvent.click(dialog, { clientX: 20, clientY: 20 });
  expect(onClose).toHaveBeenCalledTimes(3);
  expect(dialog).toHaveAttribute('open');
});
it('a PDF dialog keeps Tab inside, closes on Escape and gives focus back to its opener', async () => {
  const launcher = document.createElement('button');
  document.body.append(launcher);
  launcher.focus();
  const { component, dialog, onClose } = setup();
  // the first control after the close button takes the focus (the shared modal contract)
  const content = screen.getByRole('textbox', { name: 'Content' });
  const last = screen.getByRole('textbox', { name: 'Second' });
  const close = screen.getByRole('button', { name: 'Close' });
  expect(content).toHaveFocus();
  // Tab at the last control wraps to the first instead of leaving the editor frame
  last.focus();
  const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
  last.dispatchEvent(tab);
  expect(tab.defaultPrevented).toBe(true);
  expect(close).toHaveFocus();
  const back = new KeyboardEvent('keydown', {
    key: 'Tab',
    shiftKey: true,
    bubbles: true,
    cancelable: true,
  });
  close.dispatchEvent(back);
  expect(last).toHaveFocus();
  // the Escape keydown itself closes (in a search field with text Chromium fires no cancel)
  const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  content.dispatchEvent(escape);
  expect(escape.defaultPrevented).toBe(true);
  expect(onClose).toHaveBeenCalledTimes(1);
  await unmount(component);
  mounted.splice(mounted.indexOf(component), 1);
  expect(dialog).not.toHaveAttribute('open');
  expect(launcher).toHaveFocus();
});
it("a PDF dialog's data-autofocus control takes the first focus", () => {
  setup(true);
  expect(screen.getByRole('textbox', { name: 'Second' })).toHaveFocus();
});
