// SPDX-License-Identifier: Apache-2.0
// Protect › Remove hidden data (docs/spec/editors/pdf.md, What redaction and Remove metadata take out).
import '../engine/helpers/pdfium';
import { randomBytes } from 'node:crypto';
import { fireEvent, screen, waitFor } from '@testing-library/dom';
import { flushSync, mount, unmount } from 'svelte';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { FakePdfiumWorker, stubPdfiumWorker } from './helpers/pdfium-worker';
import { makeFixture } from '../engine/helpers/fixtures';
import Busy from '@/app/components/Busy.svelte';
import Dialogs from '@/app/components/dialogs/Dialogs.svelte';
import HiddenDataDialog from '@/app/components/dialogs/HiddenDataDialog.svelte';
import { runDocumentOp, undoDocumentOp } from '@/app/document/runDocumentOp';
import { initI18n, t } from '@/app/i18n.svelte';
import { protectActions } from '@/app/protect/protectActions';
import { documentStore } from '@/app/stores/documentStore';
import { uiStore } from '@/app/stores/uiStore';
import { ANNOT, createAnnotation, readAnnotations } from '@/engine/pdfium/annots';
import { addAttachment, listAttachments } from '@/engine/pdfium/attachments';
import { readMetadata, writeMetadata } from '@/engine/pdfium/metadata';
import { extractPageText } from '@/engine/pdfium/text';
import { createSelfSignedId, signDocument } from '@/engine/sign';

const RECT = { left: 20, bottom: 20, right: 90, top: 40 };
let dialog: Record<string, unknown> | undefined;
const close = vi.fn();
function show() {
  dialog = mount(HiddenDataDialog, { target: document.body, props: { onClose: close } });
  flushSync();
}
const doc = () => documentStore.getState().doc!;
const inventory = () =>
  Array.from(document.querySelectorAll<HTMLElement>('[data-category]'), (row) => [
    row.dataset.category,
    row.textContent!.trim(),
  ]);
const removeButton = () => screen.getByTestId<HTMLButtonElement>('hidden-data-submit');

async function open(attached = new TextEncoder().encode('SECRET')) {
  await documentStore.getState().openBytes({ name: 'a.pdf', bytes: await makeFixture('text') });
  await runDocumentOp('fill', (pdf) => {
    writeMetadata(pdf, { author: 'SECRET Author' });
    addAttachment(pdf, 'secret.bin', attached);
    createAnnotation(pdf, 0, { subtype: ANNOT.TEXT, rect: RECT, contents: 'SECRET note' });
  });
}

beforeAll(() => initI18n('en'));
afterEach(async () => {
  if (dialog) await unmount(dialog);
  dialog = undefined;
  close.mockClear();
  documentStore.getState().close();
  uiStore.setState({ errorDialog: null });
  vi.unstubAllGlobals();
});

it('Remove hidden data lists what the file holds, removes it in one step and undo brings it back', async () => {
  await open();
  const text = extractPageText(doc(), 0);
  show();
  await waitFor(() => expect(removeButton()).toBeEnabled());
  expect(inventory()).toEqual(
    expect.arrayContaining([
      ['properties', expect.stringMatching(/^Document properties \(\d+\)$/)],
      ['attachments', expect.stringMatching(/^Attachments \(\d+\)$/)],
      ['comments', 'Comments (1)'],
    ]),
  );
  fireEvent.click(removeButton());
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(readMetadata(doc()).author).toBe('');
  expect(listAttachments(doc())).toEqual([]);
  expect(readAnnotations(doc(), 0)).toEqual([]);
  expect(extractPageText(doc(), 0)).toBe(text);
  await undoDocumentOp();
  expect(readMetadata(doc()).author).toBe('SECRET Author');
});

it('Remove hidden data opened from the ribbon shows its list, and says so when the file cannot be read now', async () => {
  await open();
  const parts = [Dialogs, Busy].map((part) => mount(part, { target: document.body }));
  const showModal = vi.spyOn(HTMLDialogElement.prototype, 'showModal');
  const openings = () =>
    (showModal.mock.contexts as HTMLElement[]).filter(
      ({ dataset }) => dataset.testid === 'hidden-data-dialog',
    ).length;
  const ask = () => flushSync(() => uiStore.getState().openDialog('hiddenData'));
  ask();
  await waitFor(() => expect(removeButton()).toBeEnabled());
  expect(inventory().map(([kind]) => kind)).toContain('comments');
  expect(openings()).toBe(1);
  flushSync(() => uiStore.getState().closeDialog());
  uiStore.getState().setBusy('print');
  ask();
  await screen.findByText(t('dialogs.hiddenData.changed'));
  uiStore.getState().setBusy(null);
  uiStore.getState().closeDialog();
  showModal.mockRestore();
  for (const part of parts) await unmount(part);
});

it('Remove hidden data says why it refuses', async () => {
  const refusal = async (key: Parameters<typeof t>[0]) => {
    show();
    await screen.findByText(t(key));
    expect(screen.queryByTestId('hidden-data-submit')).toBeNull();
    await unmount(dialog!);
    dialog = undefined;
  };
  await open();
  await protectActions.markArea(0, RECT);
  await refusal('dialogs.hiddenData.redactions');
  const { id } = await createSelfSignedId({ name: 'Signer', password: 'x', days: 1 });
  const bytes = await signDocument(await makeFixture('text'), { id, pageIndex: 0 });
  await documentStore.getState().openBytes({ name: 'signed.pdf', bytes });
  await refusal('dialogs.hiddenData.signed');
});

it('Remove hidden data never replaces a change made since the list was read', async () => {
  await open();
  show();
  await waitFor(() => expect(removeButton()).toBeEnabled());
  await runDocumentOp('title', (pdf) => writeMetadata(pdf, { title: 'New' }));
  fireEvent.click(removeButton());
  await waitFor(() =>
    expect(uiStore.getState().errorDialog?.message).toBe(t('dialogs.hiddenData.changed')),
  );
  expect(close).not.toHaveBeenCalled();
  expect(readMetadata(doc())).toMatchObject({ title: 'New', author: 'SECRET Author' });
});

it('a large file is cleaned in the PDFium worker, and Cancel closes the dialog', async () => {
  stubPdfiumWorker();
  await open(new Uint8Array(randomBytes(600_000)));
  FakePdfiumWorker.ran = [];
  show();
  await waitFor(() => expect(removeButton()).toBeEnabled());
  expect(FakePdfiumWorker.ran).toEqual(['clean']);
  await unmount(dialog!);
  FakePdfiumWorker.hold = () => {};
  show();
  await waitFor(() => expect(FakePdfiumWorker.ran).toEqual(['clean', 'clean']));
  uiStore.getState().busyCancel!();
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(uiStore.getState().errorDialog).toBeNull();
  FakePdfiumWorker.hold = null;
});
