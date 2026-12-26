// SPDX-License-Identifier: Apache-2.0
import { screen } from '@testing-library/dom';
import { flushSync, mount, unmount } from 'svelte';
import { describe, expect, it } from 'vitest';
import '../engine/helpers/pdfium';
import { encryptFixture, makeFixture } from '../engine/helpers/fixtures';
import ProtectTab from '@/app/components/ribbon/tabs/ProtectTab.svelte';
import { formActions } from '@/app/forms/formActions';
import { t } from '@/app/i18n.svelte';
import { uiStore } from '@/app/stores/uiStore';
import { documentStore } from '@/app/stores/documentStore';
import { currentDocumentBytes } from '@/app/editor/editorSession';
import { pageActions } from '@/app/document/pageActions';
import { protectActions, signStore } from '@/app/protect/protectActions';
import { redoDocumentOp, undoDocumentOp } from '@/app/document/runDocumentOp';
import { historyStore } from '@/app/stores/historyStore';
import { PdfDocument } from '@/engine/pdfium/document';
import { isEncrypted, readPermissions } from '@/engine/pdfium/security';
import { countSignatures, createSelfSignedId, verifySignatures } from '@/engine/sign';
import { extractPageText } from '@/engine/pdfium/text';
import { searchPage } from '@/engine/pdfium/textsel';
import { toLatin1 } from '@/engine/text/pdfdoc/bytes';

describe('protect actions', () => {
  it('keeps the password across operations on an encrypted document and can remove it', async () => {
    const encrypted = await encryptFixture(await makeFixture('two-pages'), 'user', 'owner');
    await documentStore.getState().openBytes({ name: 'enc.pdf', bytes: encrypted }, 'user');
    expect(documentStore.getState().password).toBe('user');
    // A page operation re-opens the saved (still encrypted) bytes with the stored password.
    expect(await pageActions.rotate([0], 1)).toBe(true);
    const st = documentStore.getState();
    expect(st.pages[0]!.rotation).toBe(1);
    expect(isEncrypted(st.doc!)).toBe(true);
    await expect(PdfDocument.open(st.file!.bytes)).rejects.toMatchObject({
      code: 'NEEDS_PASSWORD',
    });
    // Opened as user only: removing security needs the owner password.
    expect(protectActions.needsOwnerPassword()).toBe(true);
    expect(await protectActions.removeSecurity('wrong')).toBe(false);
    expect(await protectActions.removeSecurity('owner')).toBe(true);
    const after = documentStore.getState();
    expect(after.password).toBeUndefined();
    expect(isEncrypted(after.doc!)).toBe(false);
    const plain = await PdfDocument.open(after.file!.bytes);
    expect(plain.pageInfo(0).rotation).toBe(1);
    plain.dispose();
  });

  it('a protected PDF is not signed and gets no signature field, and the reason is said', async () => {
    const encrypted = await encryptFixture(await makeFixture('two-pages'), 'user', 'owner');
    await documentStore.getState().openBytes({ name: 'enc.pdf', bytes: encrypted }, 'user');
    const tab = mount(ProtectTab, { target: document.body });
    flushSync();
    for (const id of ['protect-sign', 'protect-certify']) {
      expect(screen.getByTestId(id)).toBeDisabled();
      expect(screen.getByTestId(id).dataset.tipDetail).toBe(t('protect.alreadyEncrypted'));
    }
    const { id } = await createSelfSignedId({ name: 'Ann', password: 'x' });
    signStore.getState().setId(id);
    const rect = { left: 10, bottom: 10, right: 90, top: 40 };
    for (const refused of [
      () => protectActions.sign({ pageIndex: 0 }),
      () => formActions.createSignatureField(0, rect),
    ]) {
      expect(await refused()).toBe(false);
      expect(uiStore.getState().errorDialog?.message).toBe(t('protect.alreadyEncrypted'));
      uiStore.getState().clearError();
    }
    signStore.getState().setId(null);
    expect(await protectActions.removeSecurity('owner')).toBe(true);
    flushSync();
    expect(screen.getByTestId('protect-sign')).toBeEnabled();
    expect(screen.getByTestId('protect-certify')).toBeEnabled();
    await unmount(tab);
  });

  it('removing security can be undone and redone', async () => {
    historyStore.getState().clear();
    const encrypted = await encryptFixture(await makeFixture('two-pages'), 'user', 'owner');
    await documentStore.getState().openBytes({ name: 'enc.pdf', bytes: encrypted }, 'user');
    expect(await protectActions.removeSecurity('owner')).toBe(true);
    expect(isEncrypted(documentStore.getState().doc!)).toBe(false);
    expect(await undoDocumentOp()).toBe(true);
    let st = documentStore.getState();
    expect(isEncrypted(st.doc!)).toBe(true);
    expect(st.password).toBe('user');
    expect(st.pages).toHaveLength(2);
    expect(await redoDocumentOp()).toBe(true);
    st = documentStore.getState();
    expect(isEncrypted(st.doc!)).toBe(false);
    expect(st.password).toBeUndefined();
  });

  it('adding and changing a password can be undone and redone with their permissions', async () => {
    historyStore.getState().clear();
    await documentStore
      .getState()
      .openBytes({ name: 'plain.pdf', bytes: await makeFixture('text') });
    expect(
      await protectActions.protect({ userPassword: 'one', ownerPassword: 'own1', permissions: 4 }),
    ).toBe(true);
    expect(
      await protectActions.protect({ userPassword: 'two', ownerPassword: 'own2', permissions: 0 }),
    ).toBe(true);
    expect(documentStore.getState().password).toBe('two');
    // back to the first password and its permissions
    expect(await undoDocumentOp()).toBe(true);
    let st = documentStore.getState();
    expect(st.password).toBe('one');
    expect(readPermissions(st.doc!).print).toBe(true);
    // back to no password
    expect(await undoDocumentOp()).toBe(true);
    st = documentStore.getState();
    expect(st.password).toBeUndefined();
    expect(isEncrypted(st.doc!)).toBe(false);
    // and forward again
    expect(await redoDocumentOp()).toBe(true);
    expect(documentStore.getState().password).toBe('one');
    expect(await redoDocumentOp()).toBe(true);
    st = documentStore.getState();
    expect(st.password).toBe('two');
    expect(readPermissions(st.doc!).print).toBe(false);
  });

  it('protects a document with permissions', async () => {
    await documentStore
      .getState()
      .openBytes({ name: 'plain.pdf', bytes: await makeFixture('text') });
    expect(
      await protectActions.protect({ userPassword: 'open', ownerPassword: 'own', permissions: 4 }),
    ).toBe(true);
    const st = documentStore.getState();
    expect(st.password).toBe('open');
    expect(readPermissions(st.doc!).print).toBe(true);
    expect(readPermissions(st.doc!).copy).toBe(false);
    const bytes = await currentDocumentBytes();
    expect(bytes).toBe(st.file!.bytes); // unchanged: the stored bytes are handed back
    await expect(PdfDocument.open(bytes!)).rejects.toMatchObject({ code: 'NEEDS_PASSWORD' });
  });

  it('redacts, signs, and later changes are incremental so the signature survives', async () => {
    await documentStore
      .getState()
      .openBytes({ name: 'sign.pdf', bytes: await makeFixture('text') });
    const doc0 = documentStore.getState().doc!;
    const hit = searchPage(doc0, 0, 'True')[0]!;
    expect(await protectActions.markText(0, hit.rects)).toBe(true);
    expect(protectActions.redactionCount()).toBe(1);
    expect(await protectActions.applyRedactions(false)).toEqual({
      places: [],
      pictures: [],
      removed: [],
    });
    expect(extractPageText(documentStore.getState().doc!, 0)).not.toContain('True');

    const { id } = await createSelfSignedId({ name: 'Store Signer', password: 'x', days: 5 });
    signStore.getState().setId(id);
    expect(await protectActions.sign({ pageIndex: 0, reason: 'ok' })).toBe(true);
    let st = documentStore.getState();
    expect(countSignatures(st.doc!)).toBe(1);
    expect((await protectActions.verifyDetailed())[0]).toMatchObject({
      intact: true,
      coversWholeDocument: true,
      signer: 'Store Signer',
    });
    expect(signStore.getState().id).toBeNull();
    // Saving hands back the exact signed bytes.
    expect(await currentDocumentBytes()).toBe(st.file!.bytes);

    // A later change appends a revision: the signature stays intact but no longer covers the file.
    expect(await pageActions.rotate([0], 1)).toBe(true);
    st = documentStore.getState();
    expect(st.pages[0]!.rotation).toBe(1);
    const [report] = verifySignatures(st.doc!, st.file!.bytes);
    expect(report).toMatchObject({ intact: true, coversWholeDocument: false });
  });

  it('rewrites a signed PDF when redacting so its original revision is not recoverable', async () => {
    await documentStore
      .getState()
      .openBytes({ name: 'signed-redaction.pdf', bytes: await makeFixture('text') });
    const { id } = await createSelfSignedId({ name: 'Redaction Signer', password: 'x', days: 5 });
    signStore.getState().setId(id);
    expect(await protectActions.sign({ pageIndex: 0 })).toBe(true);
    const signed = documentStore.getState().file!.bytes;
    const hit = searchPage(documentStore.getState().doc!, 0, 'True')[0]!;
    expect(await protectActions.markText(0, hit.rects)).toBe(true);
    expect(await protectActions.applyRedactions(false)).toEqual({
      places: [],
      pictures: [],
      removed: [],
    });
    const result = documentStore.getState();
    expect(extractPageText(result.doc!, 0)).not.toContain('True');
    expect(
      Buffer.from(result.file!.bytes.subarray(0, signed.length)).equals(Buffer.from(signed)),
    ).toBe(false);
    expect(toLatin1(result.file!.bytes).match(/%%EOF/g)).toHaveLength(1);
    expect((await protectActions.verifyDetailed()).every((signature) => !signature.intact)).toBe(
      true,
    );
  });

  it('validate sees edits that are not saved yet', async () => {
    await documentStore
      .getState()
      .openBytes({ name: 'signed-edit.pdf', bytes: await makeFixture('text') });
    const { id } = await createSelfSignedId({ name: 'Edit Signer', password: 'x', days: 5 });
    signStore.getState().setId(id);
    expect(await protectActions.sign({ pageIndex: 0 })).toBe(true);
    expect((await protectActions.verifyDetailed())[0]).toMatchObject({
      coversWholeDocument: true,
    });
    const st = documentStore.getState();
    st.doc!.m.FPDFPage_SetRotation(st.doc!.page(0), 1);
    st.bump(0);
    expect(documentStore.getState().synced).toBe(false);
    const [report] = await protectActions.verifyDetailed();
    expect(report!.intact && report!.coversWholeDocument).toBe(false);
  });
});
