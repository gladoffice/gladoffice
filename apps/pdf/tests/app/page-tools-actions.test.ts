// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it } from 'vitest';
import '../engine/helpers/pdfium';
import { encryptFixture, makeFixture } from '../engine/helpers/fixtures';
import { pageActions } from '@/app/document/pageActions';
import { undoDocumentOp } from '@/app/document/runDocumentOp';
import { documentStore } from '@/app/stores/documentStore';
import { historyStore } from '@/app/stores/historyStore';
import { extractPageText } from '@/engine/pdfium/text';
import { PdfDocument } from '@/engine/pdfium/document';
import {
  ALL_PERMISSIONS,
  encryptDocument,
  isEncrypted,
  PERMISSION,
} from '@/engine/pdfium/security';

afterEach(() => documentStore.getState().close());

it('PDF paper size retains encryption and respects document modification permissions', async () => {
  for (const allowed of [false, true]) {
    const original = await PdfDocument.open(await makeFixture('text'));
    encryptDocument(original, {
      userPassword: 'reader',
      ownerPassword: 'owner',
      permissions: allowed ? ALL_PERMISSIONS : ALL_PERMISSIONS & ~PERMISSION.MODIFY,
    });
    const bytes = original.save();
    original.dispose();
    await documentStore.getState().openBytes({ name: 'protected.pdf', bytes }, 'reader');
    expect(await pageActions.scaleToPaper({ width: 400, height: 600 })).toBe(allowed);
    const state = documentStore.getState();
    expect(isEncrypted(state.doc!)).toBe(true);
    expect(state.password).toBe('reader');
    expect(state.pages[0]?.width).toBe(allowed ? 400 : 595);
    if (!allowed) expect(state.file!.bytes).toEqual(bytes);
    expect(historyStore.getState().past).toHaveLength(allowed ? 1 : 0);
  }
});

it('PDF paper size survives save and reopen with searchable text and exact undo', async () => {
  const bytes = await makeFixture('text');
  await documentStore.getState().openBytes({ name: 'paper.pdf', bytes });
  expect(await pageActions.scaleToPaper({ width: 842, height: 595 })).toBe(true);
  const current = documentStore.getState();
  expect(current.pages[0]).toMatchObject({ width: 842, height: 595 });
  expect(extractPageText(current.doc!, 0)).toBe('Hello GladOffice PDF');
  expect(historyStore.getState().past).toHaveLength(1);
  expect(await undoDocumentOp()).toBe(true);
  expect(documentStore.getState().file!.bytes).toEqual(bytes);
});

it.each(['canceled', 'permission', 'document'] as const)(
  'PDF paper size cancels stale %s work before committing',
  async (kind) => {
    await documentStore
      .getState()
      .openBytes({ name: 'paper.pdf', bytes: await makeFixture('text') });
    const source = documentStore.getState().doc!;
    const controller = new AbortController();
    let allowed = true;
    const op = pageActions.scaleToPaper(
      { width: 400, height: 600 },
      { document: source, signal: controller.signal, canApply: () => allowed },
    );
    if (kind === 'canceled') controller.abort();
    if (kind === 'permission') allowed = false;
    if (kind === 'document') documentStore.getState().close();
    expect(await op).toBe(false);
    expect(historyStore.getState().past).toEqual([]);
    if (kind !== 'document') {
      expect(documentStore.getState().doc).toBe(source);
      expect(documentStore.getState().dirty).toBe(false);
    }
  },
);

it('PDF Combine appends other PDFs to a password-protected document and keeps its password', async () => {
  const bytes = await encryptFixture(await makeFixture('two-pages'), 'reader', 'owner');
  await documentStore.getState().openBytes({ name: 'protected.pdf', bytes }, 'reader');
  expect(await pageActions.combine([{ name: 'more.pdf', bytes: await makeFixture('blank') }])).toBe(
    true,
  );
  const state = documentStore.getState();
  expect(state.doc!.pageCount).toBe(3);
  expect(isEncrypted(state.doc!)).toBe(true);
  expect(historyStore.getState().past).toHaveLength(1);
});
