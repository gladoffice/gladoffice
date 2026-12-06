// SPDX-License-Identifier: Apache-2.0
import '../engine/helpers/pdfium';
import { fireEvent, screen, waitFor } from '@testing-library/dom';
import { flushSync, mount, unmount } from 'svelte';
import { afterEach, beforeEach, expect, it } from 'vitest';
import PagesTab from '@/app/components/ribbon/tabs/PagesTab.svelte';
import Dialogs from '@/app/components/dialogs/Dialogs.svelte';
import { documentStore } from '@/app/stores/documentStore';
import { uiStore } from '@/app/stores/uiStore';
import { createBlankDocument } from '@/engine/pdfium/create';
import { initI18n, changeLanguage } from '@/app/i18n.svelte';
const mounted: ReturnType<typeof mount>[] = [];
function setup() {
  mounted.push(mount(PagesTab, { target: document.body }));
  mounted.push(mount(Dialogs, { target: document.body }));
  flushSync();
}
function click(element: HTMLElement) {
  flushSync(() => fireEvent.click(element));
}
beforeEach(async () => {
  await initI18n();
  await changeLanguage('en');
  await documentStore
    .getState()
    .openBytes({ name: 'source.pdf', bytes: await createBlankDocument() });
});
afterEach(async () => {
  for (const component of mounted.splice(0)) await unmount(component);
  document.body.replaceChildren();
  uiStore.getState().closeDialog();
  documentStore.getState().close();
});
it('PDF page tools are reachable from the layout ribbon and cancel cleanly', async () => {
  setup();
  for (const id of ['layout-page-size', 'layout-nup', 'layout-split-grid']) {
    click(screen.getByTestId(id));
    await waitFor(() => expect(screen.getByRole('dialog')).toBeInTheDocument());
    click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  }
});
it('PDF paper change closes its captured modal after replacing the document', async () => {
  setup();
  const before = documentStore.getState().doc;
  click(screen.getByTestId('layout-page-size'));
  await waitFor(() => expect(screen.getByRole('dialog')).toBeInTheDocument());
  click(screen.getByRole('button', { name: 'Apply' }));
  await waitFor(() => expect(documentStore.getState().doc).not.toBe(before));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});
it('PDF page tool dialog stays open across an edit of its source and applies to it', async () => {
  setup();
  click(screen.getByTestId('layout-page-size'));
  await waitFor(() => expect(screen.getByRole('dialog')).toBeInTheDocument());
  // an edit installs a new document wrapper for the same source
  const state = documentStore.getState();
  const edited = await state.replaceBytes(state.doc!.save());
  flushSync();
  expect(edited).toBe(documentStore.getState().doc);
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  // Apply resizes the edited document
  click(screen.getByRole('button', { name: 'Apply' }));
  await waitFor(() => expect(documentStore.getState().doc).not.toBe(edited));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});
it('PDF page tool dialog closes when an unrelated document replaces its source', async () => {
  setup();
  click(screen.getByTestId('layout-nup'));
  await waitFor(() => expect(screen.getByRole('dialog')).toBeInTheDocument());
  await documentStore
    .getState()
    .openBytes({ name: 'other.pdf', bytes: await createBlankDocument() });
  flushSync();
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});
