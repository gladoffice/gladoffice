// SPDX-License-Identifier: Apache-2.0
// The PDF error dialog's Copy error details (docs/spec/quality.md, Bug reports).
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/dom';
import { flushSync, mount, unmount } from 'svelte';
import { changeLanguage, initI18n } from '@/app/i18n';
import { uiStore } from '@/app/stores/uiStore';
import ErrorDialog from '@/app/components/dialogs/ErrorDialog.svelte';

let component: ReturnType<typeof mount> | undefined;
let clipboard: string[];
beforeEach(async () => {
  await initI18n();
  await changeLanguage('en');
  clipboard = [];
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: async (text: string) => void clipboard.push(text) },
  });
  uiStore.setState({ errorDialog: null });
});
afterEach(async () => {
  if (component) await unmount(component);
  component = undefined;
  document.body.replaceChildren();
  uiStore.setState({ errorDialog: null });
});

it('the PDF error dialog copies an error report', async () => {
  uiStore.getState().showError('Something went wrong', '"scan.pdf" is not a valid PDF file.');
  component = mount(ErrorDialog, { target: document.body });
  flushSync();
  const dialog = screen.getByTestId('error-dialog');
  expect(
    dialog.querySelector('a[href="https://github.com/gladoffice/gladoffice/issues"]'),
  ).not.toBeNull();
  expect(dialog.querySelector('a[href="mailto:contact@gladoffice.com"]')).not.toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Copy error details' }));
  await waitFor(() => expect(clipboard).toHaveLength(1));
  expect(clipboard[0]).toContain('Editor: pdf');
  expect(clipboard[0]).toContain('Language: en');
  expect(clipboard[0]).toContain(
    'Error: Something went wrong: "scan.pdf" is not a valid PDF file.',
  );
  await waitFor(() =>
    expect(screen.getByRole('status')).toHaveTextContent('Error details copied.'),
  );
  // the dialog still closes with OK
  fireEvent.click(screen.getByRole('button', { name: 'OK' }));
  expect(uiStore.getState().errorDialog).toBeNull();
  vi.restoreAllMocks();
});
