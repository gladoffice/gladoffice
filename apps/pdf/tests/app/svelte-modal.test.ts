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
        render: () => `<input aria-label="Content" ${autofocus ? 'autofocus' : ''}>`,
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
  fireEvent.click(screen.getByRole('textbox'));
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
it('PDF modal focuses its first control and returns focus to the launcher on close', async () => {
  const launcher = document.createElement('button');
  document.body.append(launcher);
  for (const autofocus of [false, true]) {
    launcher.focus();
    const { component, dialog } = setup(autofocus);
    expect(
      autofocus ? screen.getByRole('textbox') : screen.getByRole('button', { name: 'Close' }),
    ).toHaveFocus();
    await unmount(component);
    mounted.splice(mounted.indexOf(component), 1);
    expect(dialog).not.toHaveAttribute('open');
    expect(launcher).toHaveFocus();
  }
});
