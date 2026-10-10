// SPDX-License-Identifier: Apache-2.0
import '../engine/helpers/pdfium';
import { Tooltip } from 'radix-ui';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { LayoutTab } from '@/app/components/ribbon/tabs/LayoutTab';
import { Dialogs } from '@/app/components/dialogs/Dialogs';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useUiStore } from '@/app/stores/uiStore';
import { createBlankDocument } from '@/engine/pdfium/create';
import { initI18n, changeLanguage } from '@/app/i18n';
beforeEach(async () => {
  await initI18n();
  await changeLanguage('en');
  await useDocumentStore
    .getState()
    .openBytes({ name: 'source.pdf', bytes: await createBlankDocument() });
});
afterEach(() => {
  cleanup();
  useUiStore.getState().closeDialog();
  useDocumentStore.getState().close();
});
it('PDF page tools are reachable from the layout ribbon and cancel cleanly', async () => {
  render(
    <Tooltip.Provider>
      <LayoutTab />
      <Dialogs />
    </Tooltip.Provider>,
  );
  for (const id of ['layout-page-size', 'layout-nup', 'layout-split-grid']) {
    fireEvent.click(screen.getByTestId(id));
    await waitFor(() => expect(screen.getByRole('dialog')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  }
});
it('PDF paper change closes its captured modal after replacing the document', async () => {
  render(
    <Tooltip.Provider>
      <LayoutTab />
      <Dialogs />
    </Tooltip.Provider>,
  );
  const before = useDocumentStore.getState().doc;
  fireEvent.click(screen.getByTestId('layout-page-size'));
  await waitFor(() => expect(screen.getByRole('dialog')).toBeInTheDocument());
  fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
  await waitFor(() => expect(useDocumentStore.getState().doc).not.toBe(before));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});
it('PDF page tool dialog closes when an unrelated document replaces its source', async () => {
  render(
    <Tooltip.Provider>
      <LayoutTab />
      <Dialogs />
    </Tooltip.Provider>,
  );
  fireEvent.click(screen.getByTestId('layout-nup'));
  await waitFor(() => expect(screen.getByRole('dialog')).toBeInTheDocument());
  await act(async () =>
    useDocumentStore
      .getState()
      .openBytes({ name: 'other.pdf', bytes: await createBlankDocument() }),
  );
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});
