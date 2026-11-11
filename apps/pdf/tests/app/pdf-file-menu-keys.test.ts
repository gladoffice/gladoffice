// SPDX-License-Identifier: Apache-2.0
import { flushSync } from 'svelte';
import { fireEvent } from '@testing-library/dom';
import { afterEach, expect, it } from 'vitest';
import { renderSvelte, cleanupSvelte } from './svelte-render';
import PdfFileMenu from '@/web-svelte/PdfFileMenu.svelte';
import { changeLanguage, i18next, initI18n } from '@/app/i18n';

afterEach(cleanupSvelte);

async function newItem(inApp: boolean) {
  await initI18n();
  await changeLanguage('en');
  const noop = () => {};
  const view = renderSvelte(PdfFileMenu, {
    lang: 'en',
    hasDoc: true,
    canNew: true,
    inApp,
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
  return view.findByRole('menuitem', { name: new RegExp(`^${i18next.t('welcome.new')}`) });
}

it('PDF File menu shows the New key only in the app, as a browser keeps Ctrl+N', async () => {
  expect((await newItem(false)).textContent).not.toMatch(/Ctrl|⌘/);
  await cleanupSvelte();
  expect((await newItem(true)).textContent).toMatch(/Ctrl\+N|⌘N/);
});
