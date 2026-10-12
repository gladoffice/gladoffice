// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { PdfDocument } from '@/engine/pdfium/document';
import { createField, FIELD } from '@/engine/pdfium/forms';
import {
  encryptDocument,
  isOwnerUnlocked,
  PERMISSION,
  readPermissions,
  unlockOwner,
} from '@/engine/pdfium/security';
import * as security from '@/engine/pdfium/security';
import * as editor from '@/app/editor/editorSession';
import { formActions } from '@/app/forms/formActions';
import { useDocumentStore } from '@/app/stores/documentStore';
import { useHistoryStore } from '@/app/stores/historyStore';
import { useUiStore } from '@/app/stores/uiStore';
import { setPlatform, type Platform } from '@/platform';

const saveAs = vi.fn<Platform['saveAs']>();
beforeEach(() => {
  saveAs.mockReset().mockResolvedValue({ ok: true });
  setPlatform({ saveAs, openFiles: vi.fn(), openExternal: vi.fn() });
});
afterEach(() => {
  vi.restoreAllMocks();
  useDocumentStore.getState().close();
  useUiStore.setState({ busy: null, errorDialog: null });
});
async function open(permissions?: number) {
  const doc = await PdfDocument.open(await makeFixture('text'));
  createField(doc, 0, {
    type: FIELD.TEXTFIELD,
    name: 'Name',
    value: 'Ada',
    rect: { left: 20, bottom: 20, right: 120, top: 45 },
  });
  if (permissions !== undefined)
    encryptDocument(doc, { userPassword: 'reader', ownerPassword: 'owner', permissions });
  const bytes = doc.save();
  doc.dispose();
  await useDocumentStore
    .getState()
    .openBytes({ name: 'source.pdf', bytes }, permissions === undefined ? undefined : 'reader');
}

it('XFDF export refuses fill-only documents and accepts an owner-unlocked source', async () => {
  await open(PERMISSION.FILL_FORMS);
  const doc = useDocumentStore.getState().doc!;
  expect(isOwnerUnlocked(doc)).toBe(false);
  expect(readPermissions(doc).fillForms).toBe(true);
  expect(readPermissions(doc).copy).toBe(false);
  expect(await formActions.exportXfdf()).toBe(false);
  expect(saveAs).not.toHaveBeenCalled();
  expect(unlockOwner(doc, 'owner')).toBe(true);
  expect(await formActions.exportXfdf()).toBe(true);
  expect(saveAs).toHaveBeenCalledOnce();
});

it.each([true, false])(
  'XFDF export delivers current field values without changing source identity or history (delivered: %s)',
  async (ok) => {
    await open(PERMISSION.FILL_FORMS | PERMISSION.COPY);
    expect(await formActions.setValue(0, 0, 'Updated')).toBe(true);
    saveAs.mockResolvedValue({ ok, ...(ok ? {} : { cancelled: true }) });
    const before = useDocumentStore.getState();
    const history = [...useHistoryStore.getState().past];
    expect(await formActions.exportXfdf()).toBe(ok);
    expect(saveAs).toHaveBeenCalledOnce();
    const [name, bytes] = saveAs.mock.calls[0]!;
    expect(name).toBe('source.xfdf');
    expect(new TextDecoder().decode(bytes)).toContain('<value>Updated</value>');
    const after = useDocumentStore.getState();
    expect(after.doc).toBe(before.doc);
    expect(after.file).toBe(before.file);
    expect(after.dirty).toBe(true);
    expect(after.sourceGeneration).toBe(before.sourceGeneration);
    expect(useHistoryStore.getState().past).toEqual(history);
  },
);

it.each([
  'loading',
  'close',
  'document',
  'revision',
  'pageRevision',
  'permission',
  'generation',
] as const)(
  'XFDF export cancels stale source, revision and permission captures before delivery (%s)',
  async (reason) => {
    await open(PERMISSION.COPY | PERMISSION.FILL_FORMS);
    const snapshot = useDocumentStore.getState();
    let resolve!: (bytes: Uint8Array | null) => void;
    vi.spyOn(editor, 'currentDocumentBytes').mockReturnValueOnce(
      new Promise((yes) => {
        resolve = yes;
      }),
    );
    const operation = formActions.exportXfdf();
    if (reason === 'loading') useDocumentStore.setState({ loading: true });
    if (reason === 'close') useDocumentStore.getState().close();
    if (reason === 'document') await open();
    if (reason === 'revision') useDocumentStore.setState({ revision: snapshot.revision + 1 });
    if (reason === 'pageRevision') useDocumentStore.getState().markPageChanged(0);
    if (reason === 'generation')
      useDocumentStore.setState({ sourceGeneration: snapshot.sourceGeneration + 1 });
    if (reason === 'permission')
      vi.spyOn(security, 'readPermissions').mockReturnValue({
        ...readPermissions(snapshot.doc!),
        copy: false,
      });
    resolve(snapshot.file!.bytes);
    expect(await operation).toBe(false);
    expect(saveAs).not.toHaveBeenCalled();
  },
);

it('XFDF export does not start while another source is loading', async () => {
  await open();
  useDocumentStore.setState({ loading: true });
  expect(await formActions.exportXfdf()).toBe(false);
  expect(saveAs).not.toHaveBeenCalled();
});

it('XFDF export permits copying when form filling itself is forbidden', async () => {
  await open(PERMISSION.COPY);
  expect(readPermissions(useDocumentStore.getState().doc!).fillForms).toBe(false);
  expect(await formActions.exportXfdf()).toBe(true);
  expect(saveAs).toHaveBeenCalledOnce();
});

it('XFDF export cancels when pending text serialization does not provide a snapshot', async () => {
  await open();
  vi.spyOn(editor, 'currentDocumentBytes').mockResolvedValueOnce(null);
  expect(await formActions.exportXfdf()).toBe(false);
  expect(saveAs).not.toHaveBeenCalled();
});

it('XFDF export preserves its captured name across a same-source Save As', async () => {
  await open();
  const snapshot = useDocumentStore.getState();
  let resolve!: (bytes: Uint8Array | null) => void;
  vi.spyOn(editor, 'currentDocumentBytes').mockReturnValueOnce(
    new Promise((yes) => {
      resolve = yes;
    }),
  );
  const operation = formActions.exportXfdf();
  useDocumentStore.getState().setFile({ ...snapshot.file!, name: 'renamed.pdf' });
  resolve(snapshot.file!.bytes);
  expect(await operation).toBe(true);
  expect(saveAs.mock.calls[0]![0]).toBe('source.xfdf');
  expect(useDocumentStore.getState().file!.name).toBe('renamed.pdf');
  expect(useDocumentStore.getState().sourceGeneration).toBe(snapshot.sourceGeneration);
});
