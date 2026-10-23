// SPDX-License-Identifier: Apache-2.0
import '../engine/helpers/pdfium';
import { flushSync } from 'svelte';
import { afterEach, expect, it, vi } from 'vitest';
import type { EditorContext } from '@gladoffice/platform';
import { changeLanguage, i18next, initI18n } from '@/app/i18n';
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
  expect(i18next.language).toBe('fr');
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
  expect(i18next.language).toBe('en');
  expect(document.documentElement.lang).not.toMatch(/^ja/);
});
