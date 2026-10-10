// SPDX-License-Identifier: Apache-2.0
import '../engine/helpers/pdfium';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Tooltip } from 'radix-ui';
import { Ribbon } from '@/app/components/ribbon/Ribbon';
import { PageStage } from '@/app/components/stage/PageStage';
import { useViewStore } from '@/app/stores/viewStore';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useHistoryStore } from '@/app/stores/historyStore';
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
  useViewStore.setState({ tab: 'home', tool: 'hand', night: false, ribbonCollapsed: false });
});
afterEach(() => {
  cleanup();
  useDocumentStore.getState().close();
  localStorage.clear();
  vi.unstubAllGlobals();
});

it('PDF night display leaves saved bytes and printed page pixels unchanged', async () => {
  await useDocumentStore
    .getState()
    .openBytes({ name: 'blank.pdf', bytes: await createBlankDocument() });
  const doc = useDocumentStore.getState().doc!;
  const bytes = doc.save();
  const pixels = renderPage(doc, 0, { scale: 0.2 }).data;
  const history = useHistoryStore.getState().past;
  const view = render(
    <Tooltip.Provider>
      <Ribbon />
      <PageStage />
    </Tooltip.Provider>,
  );
  fireEvent.click(view.getByRole('button', { name: i18next.t('view.night') }));
  await waitFor(() =>
    expect(view.getByTestId('page-stage')).toHaveAttribute('data-pdf-night', 'true'),
  );
  expect(loadViewPreferences().night).toBe(true);
  expect(doc.save()).toEqual(bytes);
  expect(renderPage(doc, 0, { scale: 0.2 }).data).toEqual(pixels);
  expect(useDocumentStore.getState().dirty).toBe(false);
  expect(useHistoryStore.getState().past).toBe(history);
});

it('PDF active-tab click collapses and restores the ribbon without losing its command state', async () => {
  const view = render(
    <Tooltip.Provider>
      <Ribbon />
    </Tooltip.Provider>,
  );
  const command = view.getByTestId('zoom-in');
  const home = view.getByRole('tab', { name: 'Home' });
  fireEvent.click(home);
  expect(view.queryByRole('tabpanel')).toBeNull();
  expect(command.isConnected).toBe(true);
  expect(loadViewPreferences().ribbonCollapsed).toBe(true);
  fireEvent.click(view.getByRole('button', { name: i18next.t('view.expandRibbon') }));
  await waitFor(() => expect(view.getByRole('tabpanel')).toBeVisible());
  expect(view.getByTestId('zoom-in')).toBe(command);
  fireEvent.click(home);
  fireEvent.click(view.getByRole('tab', { name: 'Review' }));
  expect(view.getByRole('tabpanel')).toBeVisible();
  expect(view.getByText('Sticky note')).toBeVisible();
});
