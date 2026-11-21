// SPDX-License-Identifier: Apache-2.0
import '../engine/helpers/pdfium';
import { flushSync } from 'svelte';
import { afterEach, expect, it, vi } from 'vitest';
import type { EditorContext } from '@gladoffice/platform';
import { changeLanguage, initI18n, lang, t } from '@/app/i18n.svelte';
import { en } from '@/locales/en';
import RibbonToggle from '@/web-svelte/RibbonToggle.svelte';
import { mount, unmount } from 'svelte';
import { mountEditor, type PdfEditorHandle } from '@/web/index';
import { createBlankDocument } from '@/engine/pdfium/create';

vi.mock('@/app/App.svelte', () => ({ default: () => ({}) }));

let handle: PdfEditorHandle | undefined;
afterEach(() => {
  flushSync(() => handle?.dispose());
  handle = undefined;
});

it('the last requested language wins when an earlier locale loads more slowly', async () => {
  await initI18n();
  await changeLanguage('fr');
  await changeLanguage('en');
  // German still has to load; French is cached and switches at once.
  const slow = changeLanguage('de');
  const fast = changeLanguage('fr');
  expect(await fast).toBe(true);
  expect(await slow).toBe(false);
  expect(lang()).toBe('fr');
});

it('switching back to the current language cancels a pending locale load', async () => {
  const context: EditorContext = {
    file: {
      id: 'lang-id',
      name: 'lang.pdf',
      bytes: await createBlankDocument(),
      mimeType: 'application/pdf',
      lastModified: 0,
    },
    platform: { files: { save: vi.fn(), export: vi.fn() } } as unknown as EditorContext['platform'],
    exportFile: vi.fn(async () => true),
    lang: 'en',
    onDirty: vi.fn(),
    onTitle: vi.fn(),
  };
  handle = await mountEditor(document.createElement('div'), context);
  const pending = handle.setLang('ja');
  await handle.setLang('en');
  await pending;
  expect(lang()).toBe('en');
  expect(document.documentElement.lang).not.toMatch(/^ja/);
});

it('PDF t picks the plural category, zero first, and fills placeholders', async () => {
  await initI18n();
  await changeLanguage('en');
  expect(t('forms.fill.missing', { count: 1 })).toBe('Complete 1 required field.');
  expect(t('forms.fill.missing', { count: 3 })).toBe('Complete 3 required fields.');
  await changeLanguage('ar');
  const ar = (await import('@/locales/ar')).default;
  expect(t('forms.fill.missing', { count: 0 })).toBe(
    ar['forms.fill.missing_zero'].replace('{count}', '0'),
  );
  expect(t('forms.fill.missing', { count: 2 })).toBe(
    ar['forms.fill.missing_two'].replace('{count}', '2'),
  );
  expect(t('forms.fill.missing', { count: 5 })).toBe(
    ar['forms.fill.missing_few'].replace('{count}', '5'),
  );
  // the macros' own braces stay as written when no parameters are given
  expect(t('dialogs.headerFooter.macros')).toBe(ar['dialogs.headerFooter.macros']);
  await changeLanguage('en');
  expect(t('find.count', { current: 2, total: 9 })).toBe(
    en['find.count'].replace('{current}', '2').replace('{total}', '9'),
  );
});

it('PDF labels follow a live language switch', async () => {
  await initI18n();
  await changeLanguage('en');
  const target = document.body.appendChild(document.createElement('div'));
  const toggle = mount(RibbonToggle, {
    target,
    props: { collapsed: false, onToggle: () => {} },
  });
  flushSync();
  const button = target.querySelector('button')!;
  expect(button.getAttribute('aria-label')).toBe('Collapse ribbon');
  await changeLanguage('zh');
  flushSync();
  expect(button.getAttribute('aria-label')).toBe('折叠功能区');
  await changeLanguage('fr');
  flushSync();
  expect(button.getAttribute('aria-label')).toBe('Réduire le ruban');
  await changeLanguage('en');
  void unmount(toggle);
  target.remove();
});

it('a failed fetch throws and keeps the current language', async () => {
  await initI18n();
  await changeLanguage('de');
  await expect(changeLanguage('nope' as never)).rejects.toThrow();
  expect(lang()).toBe('de');
  await changeLanguage('en');
});
