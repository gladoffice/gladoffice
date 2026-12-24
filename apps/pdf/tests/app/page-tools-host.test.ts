// SPDX-License-Identifier: Apache-2.0
import '../engine/helpers/pdfium';
import { fireEvent, screen, waitFor } from '@testing-library/dom';
import { flushSync, mount, unmount } from 'svelte';
import { afterEach, beforeEach, expect, it } from 'vitest';
import PagesTab from '@/app/components/ribbon/tabs/PagesTab.svelte';
import Dialogs from '@/app/components/dialogs/Dialogs.svelte';
// loaded on use: compiling it here can take longer than waitFor's second
import '@/app/components/dialogs/PageToolsHost.svelte';
import { documentStore } from '@/app/stores/documentStore';
import { uiStore } from '@/app/stores/uiStore';
import { createBlankDocument } from '@/engine/pdfium/create';
import { PdfDocument } from '@/engine/pdfium/document';
import { encryptDocument, PERMISSION } from '@/engine/pdfium/security';
import { pageActions } from '@/app/document/pageActions';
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
  // an edit (a page more) installs a new document wrapper for the same source
  expect(documentStore.getState().pages).toHaveLength(1);
  expect(await pageActions.duplicate([0])).toBe(true);
  flushSync();
  expect(documentStore.getState().pages).toHaveLength(2);
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  // Apply resizes the edited document: both pages, at the chosen paper
  click(screen.getByTestId('page-tools-paper'));
  click(document.querySelector<HTMLElement>('[role="option"][data-value="A5"]')!);
  click(screen.getByRole('button', { name: 'Apply' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  const pages = documentStore.getState().pages;
  expect(pages).toHaveLength(2);
  for (const page of pages) expect(page).toMatchObject({ width: 420, height: 595 });
});
it('PDF page tool dialog follows the permissions of the version open now', async () => {
  setup();
  click(screen.getByTestId('layout-page-size'));
  await waitFor(() => expect(screen.getByRole('dialog')).toBeInTheDocument());
  expect(screen.getByRole('button', { name: 'Apply' })).toBeEnabled();
  // an Undo restores a version of the same source that forbids changes
  const locked = await PdfDocument.open(documentStore.getState().doc!.save());
  encryptDocument(locked, {
    userPassword: 'reader',
    ownerPassword: 'owner',
    permissions: PERMISSION.COPY,
  });
  const bytes = locked.save();
  locked.dispose();
  expect(await documentStore.getState().replaceBytes(bytes, 'reader')).not.toBeNull();
  flushSync();
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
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
