// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { numberedPages } from '../engine/helpers/page-tools';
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
  userPermissions,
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

it('PDF that allows only assembling pages can turn, add, delete, replace and move them, and nothing else', async () => {
  const original = await PdfDocument.open(await numberedPages(3));
  encryptDocument(original, {
    userPassword: '',
    ownerPassword: 'owner',
    permissions: PERMISSION.ASSEMBLE,
  });
  const bytes = original.save();
  original.dispose();
  await documentStore.getState().openBytes({ name: 'assemble.pdf', bytes });
  const labels = () => {
    const doc = documentStore.getState().doc!;
    return doc.allPageInfos().map(({ index }) => extractPageText(doc, index).trim());
  };
  const [one, two, three] = labels();
  expect(await pageActions.crop([0], { top: 9, right: 9, bottom: 9, left: 9 })).toBe(false);
  expect(await pageActions.scaleToPaper({ width: 400, height: 600 })).toBe(false);
  expect(historyStore.getState().past).toHaveLength(0);

  expect(await pageActions.moveTo([2], 0)).toBe(true);
  expect(labels()).toEqual([three, one, two]);
  expect(await pageActions.reverse()).toBe(true);
  expect(labels()).toEqual([two, one, three]);
  expect(await pageActions.rotate([0], 1)).toBe(true);
  expect(documentStore.getState().pages[0]!.rotation).toBe(1);
  expect(await pageActions.delete([1])).toBe(true);
  expect(await pageActions.insertBlank(1)).toBe(true);
  expect(labels()).toEqual([two, '', three]);
  expect(await pageActions.replace([1], await numberedPages(1))).toBe(true);
  expect(labels()).toEqual([two, one, three]);
  const { doc } = documentStore.getState();
  expect(isEncrypted(doc!)).toBe(true);
  expect(userPermissions(doc!)).toMatchObject({ modify: false, assemble: true });
});

it('PDF assembling is no permission of its own in the oldest protection, whose bit says nothing', async () => {
  const original = await PdfDocument.open(await makeFixture('text'));
  encryptDocument(original, {
    userPassword: '',
    ownerPassword: 'owner',
    permissions: PERMISSION.ASSEMBLE,
  });
  const doc = await PdfDocument.open(original.save());
  original.dispose();
  const revision = vi.spyOn(doc.m, 'FPDF_GetSecurityHandlerRevision').mockReturnValue(2);
  expect(userPermissions(doc).assemble).toBe(false);
  revision.mockRestore();
  expect(userPermissions(doc).assemble).toBe(true);
  doc.dispose();
});

it('PDF paper size survives save and reopen with searchable text and exact undo', async () => {
  const bytes = await makeFixture('text');
  await documentStore.getState().openBytes({ name: 'paper.pdf', bytes });
  expect(await pageActions.scaleToPaper({ width: 842, height: 595 })).toBe(true);
  const current = documentStore.getState();
  expect(current.pages[0]).toMatchObject({ width: 842, height: 595 });
  expect(extractPageText(current.doc!, 0)).toBe('Hello One True Doc');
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
