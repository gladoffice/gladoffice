// SPDX-License-Identifier: Apache-2.0
// Shortcut display (docs/spec/quality.md): on a Mac the PDF editor shows ⌘ ⌥ ⇧ ⌃ in Apple's
// order, in its tooltips and in its Keyboard shortcuts list.
import { flushSync } from 'svelte';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanupSvelte, renderSvelte } from './svelte-render';
import '../engine/helpers/pdfium';

vi.mock('@gladoffice/i18n', async (actual) => {
  const i18n = await actual<typeof import('@gladoffice/i18n')>();
  return {
    ...i18n,
    IS_MAC: true,
    platformShortcuts: (text: string, lang?: import('@gladoffice/i18n').Lang, mac = true) =>
      i18n.platformShortcuts(text, lang, mac),
  };
});

const { default: StatusBar } = await import('@/app/components/StatusBar.svelte');
const { default: ShortcutsList } = await import('@/app/shortcuts/ShortcutsList.svelte');
const { documentStore } = await import('@/app/stores/documentStore');
const { createBlankDocument } = await import('@/engine/pdfium/create');
const { changeLanguage, initI18n } = await import('@/app/i18n.svelte');

beforeEach(async () => {
  await initI18n();
  await changeLanguage('en');
});
afterEach(async () => {
  await cleanupSvelte();
  documentStore.getState().close();
});

const rowKeys = (id: string) =>
  document.querySelector(`[data-shortcut-row="${id}"] .shortcuts-value`)?.textContent;

it('the PDF editor shows Mac keys on a Mac', async () => {
  await documentStore
    .getState()
    .openBytes({ name: 'keys.pdf', bytes: await createBlankDocument(1) });
  renderSvelte(StatusBar, {});
  flushSync();
  const fitWidth = document.querySelector('[data-zoom-group] [aria-label="Fit width"]')!;
  expect(fitWidth.getAttribute('data-tip-kbd')).toBe('⌥⌘0');
  await cleanupSvelte();

  renderSvelte(ShortcutsList, { onClose: () => {} });
  flushSync();
  expect(rowKeys('fit-width')).toBe('⌥⌘0');
  // ⌃M: macOS keeps ⌘M for Minimize
  expect(rowKeys('merge')).toBe('⌃M');
});
