// SPDX-License-Identifier: Apache-2.0
import { renderSvelte, cleanupSvelte } from './svelte-render';
import { flushSync } from 'svelte';
import '../engine/helpers/pdfium';
import { fireEvent, waitFor, within } from '@testing-library/dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import Ribbon from '@/app/components/ribbon/Ribbon.svelte';
import StatusBar from '@/app/components/StatusBar.svelte';
import PageStage from '@/app/components/stage/PageStage.svelte';
import { viewStore } from '@/app/stores/viewStore';
import { documentStore } from '@/app/stores/documentStore';
import { historyStore } from '@/app/stores/historyStore';
import { createBlankDocument } from '@/engine/pdfium/create';
import { renderPage } from '@/engine/pdfium/render';
import { changeLanguage, i18next, initI18n } from '@/app/i18n';
import { loadViewPreferences } from '@/app/preferences/view-preferences';

beforeEach(async () => {
  await initI18n();
  await changeLanguage('en');
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('matchMedia', () => Object.assign(new EventTarget(), { matches: false }));
  viewStore.setState({ tab: 'home', tool: 'hand', night: false, ribbonCollapsed: false });
});
afterEach(async () => {
  await cleanupSvelte();
  documentStore.getState().close();
  localStorage.clear();
  vi.unstubAllGlobals();
});

it('PDF night display leaves saved bytes and printed page pixels unchanged', async () => {
  await documentStore
    .getState()
    .openBytes({ name: 'blank.pdf', bytes: await createBlankDocument() });
  const doc = documentStore.getState().doc!;
  const bytes = doc.save();
  const pixels = renderPage(doc, 0, { scale: 0.2 }).data;
  const history = historyStore.getState().past;
  renderSvelte(StatusBar, {});
  renderSvelte(PageStage, {});
  const view = within(document.body);
  fireEvent.click(view.getByRole('button', { name: i18next.t('view.night') }));
  flushSync();
  await waitFor(() =>
    expect(view.getByTestId('page-stage')).toHaveAttribute('data-pdf-night', 'true'),
  );
  expect(loadViewPreferences().night).toBe(true);
  expect(doc.save()).toEqual(bytes);
  expect(renderPage(doc, 0, { scale: 0.2 }).data).toEqual(pixels);
  expect(documentStore.getState().dirty).toBe(false);
  expect(historyStore.getState().past).toBe(history);
});

it('PDF active-tab click collapses and restores the ribbon without losing its command state', async () => {
  const view = renderSvelte(Ribbon, {});
  const command = view.getByTestId('tool-hand');
  const home = view.getByRole('tab', { name: 'Home' });
  fireEvent.click(home);
  flushSync();
  expect(view.queryByRole('tabpanel')).toBeNull();
  expect(command.isConnected).toBe(true);
  expect(loadViewPreferences().ribbonCollapsed).toBe(true);
  fireEvent.click(view.getByRole('button', { name: i18next.t('view.expandRibbon') }));
  flushSync();
  await waitFor(() => expect(view.getByRole('tabpanel')).toBeVisible());
  expect(view.getByTestId('tool-hand')).toBe(command);
  fireEvent.click(home);
  flushSync();
  fireEvent.click(view.getByRole('tab', { name: 'Review' }));
  flushSync();
  expect(view.getByRole('tabpanel')).toBeVisible();
  expect(view.getByText('Comment')).toBeVisible();
});
