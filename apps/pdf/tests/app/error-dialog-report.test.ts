// SPDX-License-Identifier: Apache-2.0
// The PDF error dialog's Report on GitHub (docs/spec/quality.md, Bug reports).
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/dom';
import { flushSync, mount, unmount } from 'svelte';
import { loadReportPage } from '@gladoffice/platform/error-report';
import { errorMessage, isInputMistake } from '@/app/error-message';
import { changeLanguage, initI18n } from '@/app/i18n.svelte';
import { uiStore } from '@/app/stores/uiStore';
import ErrorDialog from '@/app/components/dialogs/ErrorDialog.svelte';
import { PdfError } from '@/engine/errors';
import { FallbackFontError } from '@/engine/fonts/fallback';

let component: ReturnType<typeof mount> | undefined;
let clipboard: string[];
beforeEach(async () => {
  await initI18n();
  await changeLanguage('en');
  // as the editor frame does after its first paint
  await loadReportPage();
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

it('the PDF error dialog opens the issue page and copies an error report without the file name', async () => {
  const opened: { url: string; features: string; copiedBefore: number }[] = [];
  vi.spyOn(window, 'open').mockImplementation((url, _target, features) => {
    opened.push({ url: String(url), features: features ?? '', copiedBefore: clipboard.length });
    return null;
  });
  uiStore.getState().showError('Something went wrong', '"scan.pdf" is not a valid PDF file.');
  component = mount(ErrorDialog, { target: document.body });
  flushSync();
  const dialog = screen.getByTestId('error-dialog');
  expect(
    dialog.querySelector('a[href="https://github.com/gladoffice/gladoffice/issues"]'),
  ).not.toBeNull();
  expect(dialog.querySelector('a[href="mailto:contact@gladoffice.com"]')).not.toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Report on GitHub' }));
  // the tab opens in the click, before the copy
  expect(opened).toHaveLength(1);
  expect(opened[0]).toMatchObject({ features: 'noopener,noreferrer', copiedBefore: 0 });
  const issue = new URL(opened[0]!.url);
  expect(`${issue.origin}${issue.pathname}`).toBe(
    'https://github.com/gladoffice/gladoffice/issues/new',
  );
  expect(issue.searchParams.get('title')).toBe(
    '[pdf] Something went wrong: "<file>" is not a valid PDF file.',
  );
  expect(opened[0]!.url).not.toContain('scan');
  await waitFor(() => expect(clipboard).toHaveLength(1));
  expect(clipboard[0]).toContain('Editor: pdf');
  expect(clipboard[0]).toContain('Language: en');
  expect(clipboard[0]).toContain('Error: Something went wrong: "<file>" is not a valid PDF file.');
  expect(clipboard[0]).not.toContain('scan');
  await waitFor(() =>
    expect(screen.getByRole('status')).toHaveTextContent(
      'A GitHub issue with the error details opened in a new tab.',
    ),
  );
  // the dialog still closes with OK
  fireEvent.click(screen.getByRole('button', { name: 'OK' }));
  expect(uiStore.getState().errorDialog).toBeNull();
  vi.restoreAllMocks();
});

it('a mistake in what was entered asks for no report', () => {
  const wrong = new PdfError('WRONG_PASSWORD', 'The owner password is required');
  expect(isInputMistake(wrong)).toBe(true);
  expect(isInputMistake(new FallbackFontError('coverage', 'م'))).toBe(true);
  // a font that did not load, or an error of ours, is no mistake of the user's
  expect(isInputMistake(new FallbackFontError('download', 'م'))).toBe(false);
  expect(isInputMistake(new Error('boom'))).toBe(false);
  uiStore.getState().showError('Something went wrong', errorMessage(wrong), true);
  component = mount(ErrorDialog, { target: document.body });
  flushSync();
  const dialog = screen.getByTestId('error-dialog');
  expect(dialog).toHaveTextContent('The password is incorrect. Try again.');
  expect(dialog.querySelector('a')).toBeNull();
  expect(screen.queryByTestId('error-dialog-copy')).toBeNull();
  expect(screen.getByRole('button', { name: 'OK' })).toBeInTheDocument();
});

it('a wrong password is named as the reason', () => {
  expect(errorMessage(new PdfError('WRONG_PASSWORD', 'The owner password is required'))).toBe(
    'The password is incorrect. Try again.',
  );
});

it('work whose result cannot be held says so, and not to try again', () => {
  expect(errorMessage(new PdfError('OUT_OF_MEMORY', 'malloc failed'))).toBe(
    'The result would be too large to save, so nothing was changed. Split the PDF and try again with each part.',
  );
});
