// SPDX-License-Identifier: Apache-2.0
// The dialogs Dialogs.svelte loads on use (docs/spec/pdf-source-lifetime.md): a dialog applies
// to the document it was asked for, also when another document opens while its code loads,
// and a dialog whose code cannot load clears its request and says so.
import '../engine/helpers/pdfium';
import { screen, waitFor } from '@testing-library/dom';
import { flushSync, mount, unmount } from 'svelte';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { setToastEmitter, type ToastData } from '@gladoffice/ui/toast-bus';
import Dialogs from '@/app/components/dialogs/Dialogs.svelte';
import { documentStore } from '@/app/stores/documentStore';
import { uiStore } from '@/app/stores/uiStore';
import { createBlankDocument } from '@/engine/pdfium/create';
import { initI18n, changeLanguage } from '@/app/i18n.svelte';

// the page tools' code loads only when the test lets it
const { gate, release } = vi.hoisted(() => {
  let release!: () => void;
  const gate = new Promise<void>((done) => (release = done));
  return { gate, release };
});
vi.mock('@/app/components/dialogs/PageToolsHost.svelte', async (importOriginal) => {
  await gate;
  return importOriginal();
});
// Print's code cannot load (offline before it was cached)
vi.mock('@/app/components/dialogs/PrintDialog.svelte', () => {
  throw new Error('Print could not load');
});

const mounted: ReturnType<typeof mount>[] = [];
const toasts: ToastData[] = [];
beforeEach(async () => {
  await initI18n();
  await changeLanguage('en');
  setToastEmitter((toast) => toasts.push(toast));
  await documentStore
    .getState()
    .openBytes({ name: 'source.pdf', bytes: await createBlankDocument() });
  mounted.push(mount(Dialogs, { target: document.body }));
  flushSync();
});
afterEach(async () => {
  for (const component of mounted.splice(0)) await unmount(component);
  document.body.replaceChildren();
  uiStore.getState().closeDialog();
  documentStore.getState().close();
  setToastEmitter(null);
  toasts.length = 0;
});

it('PDF page tools opened on one document never apply to another opened while they load', async () => {
  flushSync(() => uiStore.getState().openDialog('pageSize'));
  // another document replaces the source before the dialog's code is in
  await documentStore
    .getState()
    .openBytes({ name: 'other.pdf', bytes: await createBlankDocument(2) });
  const other = documentStore.getState().doc;
  release();
  await waitFor(() => expect(uiStore.getState().dialog).toBeNull());
  flushSync();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(documentStore.getState().doc).toBe(other);
  // asked for on the document now open, the dialog opens
  flushSync(() => uiStore.getState().openDialog('pageSize'));
  await waitFor(() => expect(screen.getByRole('dialog')).toBeInTheDocument());
});

it('PDF dialog whose code cannot load clears its request and reports the failure', async () => {
  flushSync(() => uiStore.getState().openDialog('print'));
  await waitFor(() => expect(uiStore.getState().dialog).toBeNull());
  expect(toasts).toEqual([expect.objectContaining({ kind: 'error' })]);
  expect(String(toasts[0]!.text)).not.toBe('');
  expect(screen.queryByRole('dialog')).toBeNull();
  // asked for again, it tries to load again
  flushSync(() => uiStore.getState().openDialog('print'));
  await waitFor(() => expect(toasts).toHaveLength(2));
  expect(uiStore.getState().dialog).toBeNull();
});
