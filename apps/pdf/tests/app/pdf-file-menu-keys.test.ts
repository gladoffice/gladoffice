// SPDX-License-Identifier: Apache-2.0
import { flushSync } from 'svelte';
import { fireEvent } from '@testing-library/dom';
import { afterEach, expect, it } from 'vitest';
import { renderSvelte, cleanupSvelte } from './svelte-render';
import type {} from '@gladoffice/ui/file-menu-host';
import PdfFileMenu from '@/web-svelte/PdfFileMenu.svelte';
import { changeLanguage, initI18n } from '@/app/i18n.svelte';

afterEach(async () => {
  await cleanupSvelte();
  globalThis.gladofficeFileMenu = undefined;
});

async function newItem(inApp: boolean) {
  await initI18n();
  await changeLanguage('en');
  const noop = () => {};
  // the shell's editor frame says whether a GladOffice app hosts it
  globalThis.gladofficeFileMenu = { app: inApp, fromTemplate: false, openWith: [] };
  const view = renderSvelte(PdfFileMenu, {
    lang: 'en',
    hasDoc: true,
    canNew: true,
    onNew: noop,
    onOpen: noop,
    onSave: noop,
    onSaveAs: noop,
    onPrint: noop,
    onProperties: noop,
    preference: 'auto',
    onPreference: noop,
  });
  fireEvent.click(view.getByRole('button', { name: 'File' }));
  flushSync();
  // the shared File › New, PDF's own command behind it (docs/spec/shell.md, New and Open with)
  return view.findByRole('menuitem', { name: /^New/ });
}

it('PDF File menu shows the New key only in the app, as a browser keeps Ctrl+N', async () => {
  expect((await newItem(false)).textContent).not.toMatch(/Ctrl|⌘/);
  await cleanupSvelte();
  expect((await newItem(true)).textContent).toMatch(/Ctrl\+N|⌘N/);
});
