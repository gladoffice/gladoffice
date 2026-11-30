// SPDX-License-Identifier: Apache-2.0
// The PDF status bar's Keyboard shortcuts button and the heading outline's Subheadings
// toggle (docs/spec/editors.md, Keyboard shortcuts button; docs/spec/pdf-editor.md, Headings).
import { renderSvelte, cleanupSvelte } from './svelte-render';
import { flushSync } from 'svelte';
import '../engine/helpers/pdfium';
import { fireEvent, waitFor } from '@testing-library/dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import StatusBar from '@/app/components/StatusBar.svelte';
import HeadingOutline from '@/web-svelte/HeadingOutline.svelte';
import { documentStore } from '@/app/stores/documentStore';
import { createBlankDocument } from '@/engine/pdfium/create';
import { changeLanguage, initI18n } from '@/app/i18n.svelte';
import { PDF_SHORTCUT_ROWS } from '@/app/shortcuts/rows';

beforeEach(async () => {
  await initI18n();
  await changeLanguage('en');
});
afterEach(async () => {
  await cleanupSvelte();
  documentStore.getState().close();
});

const click = (el: Element) => {
  fireEvent.click(el);
  flushSync();
};

it('PDF status bar Keyboard shortcuts opens the list of the keys the editor handles', async () => {
  await documentStore
    .getState()
    .openBytes({ name: 'keys.pdf', bytes: await createBlankDocument(1) });
  renderSvelte(StatusBar, {});
  flushSync();
  expect(document.querySelector('[data-shortcuts-dialog]')).toBeNull();
  click(document.querySelector('button[aria-label="Keyboard shortcuts"]')!);
  const dialog = await waitFor(
    () => {
      const found = document.querySelector<HTMLElement>('[data-shortcuts-dialog]');
      if (!found) throw new Error('the list has not loaded yet');
      return found;
    },
    { timeout: 15_000 },
  );
  expect(dialog.querySelector('.gladoffice-dialog-title')!.textContent).toBe('Keyboard shortcuts');
  const rows = [...dialog.querySelectorAll('[data-shortcut-row]')].map((row) =>
    row.getAttribute('data-shortcut-row'),
  );
  expect(rows).toEqual(PDF_SHORTCUT_ROWS.map((row) => row.id));
  click(dialog.querySelector('[data-close]')!);
  await waitFor(() => expect(document.querySelector('[data-shortcuts-dialog]')).toBeNull());
});

it('PDF heading outline Subheadings hides and shows the headings under a heading', () => {
  const onNavigate = vi.fn();
  renderSvelte(HeadingOutline, {
    nodes: [
      {
        title: 'Chapter',
        pageIndex: 0,
        fraction: 0,
        children: [{ title: 'Section', pageIndex: 1, fraction: 0.5, children: [] }],
      },
    ],
    onNavigate,
  });
  flushSync();
  const twisty = document.querySelector<HTMLButtonElement>('button.twisty')!;
  expect(twisty.getAttribute('aria-label')).toBe('Subheadings');
  expect(twisty.getAttribute('aria-expanded')).toBe('true');
  expect(document.querySelector('[data-testid="heading-.0.0"]')!.textContent).toBe('Section');
  click(twisty);
  expect(twisty.getAttribute('aria-expanded')).toBe('false');
  expect(document.querySelector('[data-testid="heading-.0.0"]')).toBeNull();
  click(twisty);
  expect(twisty.getAttribute('aria-expanded')).toBe('true');
  click(document.querySelector('[data-testid="heading-.0.0"]')!);
  expect(onNavigate).toHaveBeenCalledWith(1, 0.5);
});
