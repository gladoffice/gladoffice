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
import { PdfDocument } from '@/engine/pdfium/document';
import { initI18n, changeLanguage } from '@/app/i18n.svelte';

// the page tools' code loads only when the test lets it
const gates = vi.hoisted(() => {
  const gate = () => {
    let release!: () => void;
    const wait = new Promise<void>((done) => (release = done));
    return { wait, release };
  };
  return { pageTools: gate(), toImages: gate(), background: gate(), watermark: gate() };
});
// Watermark's code fails to load too, once the test lets it
vi.mock('@/app/components/dialogs/WatermarkDialog.svelte', async () => {
  await gates.watermark.wait;
  throw new Error('Watermark could not load');
});
// Background's code fails to load, once the test lets it
vi.mock('@/app/components/dialogs/BackgroundDialog.svelte', async () => {
  await gates.background.wait;
  throw new Error('Background could not load');
});
vi.mock('@/app/components/dialogs/PageToolsHost.svelte', async (importOriginal) => {
  await gates.pageTools.wait;
  return importOriginal();
});
vi.mock('@/app/components/dialogs/ToImagesDialog.svelte', async (importOriginal) => {
  await gates.toImages.wait;
  return importOriginal();
});
// Crop's code is in at once
import '@/app/components/dialogs/CropDialog.svelte';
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
  vi.restoreAllMocks();
});

it('PDF page tools opened on one document never apply to another opened while they load', async () => {
  flushSync(() => uiStore.getState().openDialog('pageSize'));
  // another document replaces the source before the dialog's code is in
  await documentStore
    .getState()
    .openBytes({ name: 'other.pdf', bytes: await createBlankDocument(2) });
  const other = documentStore.getState().doc;
  gates.pageTools.release();
  await waitFor(() => expect(uiStore.getState().dialog).toBeNull());
  flushSync();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(documentStore.getState().doc).toBe(other);
  // asked for on the document now open, the dialog opens
  flushSync(() => uiStore.getState().openDialog('pageSize'));
  await waitFor(() => expect(screen.getByRole('dialog')).toBeInTheDocument());
});

it('PDF dialog opened while another document loads closes when that document opens', async () => {
  const source = documentStore.getState().doc;
  // another document starts to open, and finishes only when the test lets it
  const open = PdfDocument.open.bind(PdfDocument);
  let finish!: () => void;
  const held = new Promise<void>((done) => (finish = done));
  vi.spyOn(PdfDocument, 'open').mockImplementationOnce(async (...args) => {
    await held;
    return open(...args);
  });
  const opening = documentStore
    .getState()
    .openBytes({ name: 'other.pdf', bytes: await createBlankDocument(2) });
  // Crop is asked for on the document still shown, and opens
  flushSync(() => uiStore.getState().openDialog('crop'));
  await waitFor(() => expect(screen.getByTestId('crop-submit')).toBeInTheDocument());
  expect(documentStore.getState().doc).toBe(source);
  finish();
  await opening;
  flushSync();
  // Crop was for the document that is gone: it closes, and never acts on the new one
  await waitFor(() => expect(uiStore.getState().dialog).toBeNull());
  expect(screen.queryByTestId('crop-submit')).toBeNull();
});

it('PDF dialog asked for again on a new document is not closed by the older request', async () => {
  flushSync(() => uiStore.getState().openDialog('toImages'));
  // another document replaces the source while To images loads: the request is dropped
  await documentStore
    .getState()
    .openBytes({ name: 'other.pdf', bytes: await createBlankDocument(2) });
  flushSync();
  await waitFor(() => expect(uiStore.getState().dialog).toBeNull());
  // asked for again on the new document before the first load is in
  flushSync(() => uiStore.getState().openDialog('toImages'));
  const request = uiStore.getState().dialog;
  gates.toImages.release();
  await waitFor(() => expect(screen.getByTestId('to-images-dialog')).toBeInTheDocument());
  expect(uiStore.getState().dialog).toBe(request);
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

it('PDF dialog whose code fails after another dialog opened leaves that dialog open', async () => {
  flushSync(() => uiStore.getState().openDialog('background'));
  // Delete pages (loaded at the opening) is asked for while Background still loads
  flushSync(() => uiStore.getState().openDialog('deletePages'));
  const request = uiStore.getState().dialog;
  await waitFor(() => expect(screen.getByTestId('delete-dialog')).toBeInTheDocument());
  gates.background.release();
  await waitFor(() => expect(toasts).toHaveLength(1));
  flushSync();
  expect(uiStore.getState().dialog).toBe(request);
  expect(screen.getByTestId('delete-dialog')).toBeInTheDocument();
});

it('PDF dialog asked for just before an older load fails stays open', async () => {
  flushSync(() => uiStore.getState().openDialog('watermark'));
  // Delete pages is asked for in the same turn as the failure, before the page redraws
  let request: unknown;
  setToastEmitter((toast) => {
    toasts.push(toast);
    uiStore.getState().openDialog('deletePages');
    request = uiStore.getState().dialog;
  });
  gates.watermark.release();
  await waitFor(() => expect(toasts).toHaveLength(1));
  expect(uiStore.getState().dialog).toBe(request);
  await waitFor(() => expect(screen.getByTestId('delete-dialog')).toBeInTheDocument());
});
