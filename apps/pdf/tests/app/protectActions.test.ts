import { describe, expect, it } from 'vitest';
import '../engine/helpers/pdfium';
import { encryptFixture, makeFixture } from '../engine/helpers/fixtures';
import { useDocumentStore } from '@/app/stores/documentStore';
import { currentDocumentBytes } from '@/app/editor/editorSession';
import { pageActions } from '@/app/document/pageActions';
import { protectActions, useSignStore } from '@/app/protect/protectActions';
import { redoDocumentOp, undoDocumentOp } from '@/app/document/runDocumentOp';
import { useHistoryStore } from '@/app/stores/historyStore';
import { PdfDocument } from '@/engine/pdfium/document';
import { isEncrypted, readPermissions } from '@/engine/pdfium/security';
import { countSignatures, createSelfSignedId, verifySignatures } from '@/engine/sign';
import { extractPageText } from '@/engine/pdfium/text';
import { searchPage } from '@/engine/pdfium/textsel';
import { toLatin1 } from '@/engine/text/pdfdoc/bytes';

describe('protect actions', () => {
  it('keeps the password across operations on an encrypted document and can remove it', async () => {
    const encrypted = await encryptFixture(await makeFixture('two-pages'), 'user', 'owner');
    await useDocumentStore.getState().openBytes({ name: 'enc.pdf', bytes: encrypted }, 'user');
    expect(useDocumentStore.getState().password).toBe('user');
    // A page operation re-opens the saved (still encrypted) bytes with the stored password.
    expect(await pageActions.rotate([0], 1)).toBe(true);
    const st = useDocumentStore.getState();
    expect(st.pages[0]!.rotation).toBe(1);
    expect(isEncrypted(st.doc!)).toBe(true);
    await expect(PdfDocument.open(st.file!.bytes)).rejects.toMatchObject({
      code: 'NEEDS_PASSWORD',
    });
    // Opened as user only: removing security needs the owner password.
    expect(protectActions.needsOwnerPassword()).toBe(true);
    expect(await protectActions.removeSecurity('wrong')).toBe(false);
    expect(await protectActions.removeSecurity('owner')).toBe(true);
    const after = useDocumentStore.getState();
    expect(after.password).toBeUndefined();
    expect(isEncrypted(after.doc!)).toBe(false);
    const plain = await PdfDocument.open(after.file!.bytes);
    expect(plain.pageInfo(0).rotation).toBe(1);
    plain.dispose();
  });

  it('removing security can be undone and redone', async () => {
    useHistoryStore.getState().clear();
    const encrypted = await encryptFixture(await makeFixture('two-pages'), 'user', 'owner');
    await useDocumentStore.getState().openBytes({ name: 'enc.pdf', bytes: encrypted }, 'user');
    expect(await protectActions.removeSecurity('owner')).toBe(true);
    expect(isEncrypted(useDocumentStore.getState().doc!)).toBe(false);
    expect(await undoDocumentOp()).toBe(true);
    let st = useDocumentStore.getState();
    expect(isEncrypted(st.doc!)).toBe(true);
    expect(st.password).toBe('user');
    expect(st.pages).toHaveLength(2);
    expect(await redoDocumentOp()).toBe(true);
    st = useDocumentStore.getState();
    expect(isEncrypted(st.doc!)).toBe(false);
    expect(st.password).toBeUndefined();
  });

  it('adding and changing a password can be undone and redone with their permissions', async () => {
    useHistoryStore.getState().clear();
    await useDocumentStore
      .getState()
      .openBytes({ name: 'plain.pdf', bytes: await makeFixture('text') });
    expect(
      await protectActions.protect({ userPassword: 'one', ownerPassword: 'own1', permissions: 4 }),
    ).toBe(true);
    expect(
      await protectActions.protect({ userPassword: 'two', ownerPassword: 'own2', permissions: 0 }),
    ).toBe(true);
    expect(useDocumentStore.getState().password).toBe('two');
    // back to the first password and its permissions
    expect(await undoDocumentOp()).toBe(true);
    let st = useDocumentStore.getState();
    expect(st.password).toBe('one');
    expect(readPermissions(st.doc!).print).toBe(true);
    // back to no password
    expect(await undoDocumentOp()).toBe(true);
    st = useDocumentStore.getState();
    expect(st.password).toBeUndefined();
    expect(isEncrypted(st.doc!)).toBe(false);
    // and forward again
    expect(await redoDocumentOp()).toBe(true);
    expect(useDocumentStore.getState().password).toBe('one');
    expect(await redoDocumentOp()).toBe(true);
    st = useDocumentStore.getState();
    expect(st.password).toBe('two');
    expect(readPermissions(st.doc!).print).toBe(false);
  });

  it('protects a document with permissions', async () => {
    await useDocumentStore
      .getState()
      .openBytes({ name: 'plain.pdf', bytes: await makeFixture('text') });
    expect(
      await protectActions.protect({ userPassword: 'open', ownerPassword: 'own', permissions: 4 }),
    ).toBe(true);
    const st = useDocumentStore.getState();
    expect(st.password).toBe('open');
    expect(readPermissions(st.doc!).print).toBe(true);
    expect(readPermissions(st.doc!).copy).toBe(false);
    const bytes = await currentDocumentBytes();
    expect(bytes).toBe(st.file!.bytes); // unchanged: the stored bytes are handed back
    await expect(PdfDocument.open(bytes!)).rejects.toMatchObject({ code: 'NEEDS_PASSWORD' });
  });

  it('redacts, signs, and later changes are incremental so the signature survives', async () => {
    await useDocumentStore
      .getState()
      .openBytes({ name: 'sign.pdf', bytes: await makeFixture('text') });
    const doc0 = useDocumentStore.getState().doc!;
    const hit = searchPage(doc0, 0, 'True')[0]!;
    expect(await protectActions.markText(0, hit.rects)).toBe(true);
    expect(protectActions.redactionCount()).toBe(1);
    expect(await protectActions.applyRedactions(false)).toBe(true);
    expect(extractPageText(useDocumentStore.getState().doc!, 0)).not.toContain('True');

    const { id } = await createSelfSignedId({ name: 'Store Signer', password: 'x', days: 5 });
    useSignStore.getState().setId(id);
    expect(await protectActions.sign({ pageIndex: 0, reason: 'ok' })).toBe(true);
    let st = useDocumentStore.getState();
    expect(countSignatures(st.doc!)).toBe(1);
    expect(protectActions.verify()[0]).toMatchObject({
      intact: true,
      coversWholeDocument: true,
      signer: 'Store Signer',
    });
    // Saving hands back the exact signed bytes.
    expect(await currentDocumentBytes()).toBe(st.file!.bytes);

    // A later change appends a revision: the signature stays intact but no longer covers the file.
    expect(await pageActions.rotate([0], 1)).toBe(true);
    st = useDocumentStore.getState();
    expect(st.pages[0]!.rotation).toBe(1);
    const [report] = verifySignatures(st.doc!, st.file!.bytes);
    expect(report).toMatchObject({ intact: true, coversWholeDocument: false });
  });

  it('rewrites a signed PDF when redacting so its original revision is not recoverable', async () => {
    await useDocumentStore
      .getState()
      .openBytes({ name: 'signed-redaction.pdf', bytes: await makeFixture('text') });
    const { id } = await createSelfSignedId({ name: 'Redaction Signer', password: 'x', days: 5 });
    useSignStore.getState().setId(id);
    expect(await protectActions.sign({ pageIndex: 0 })).toBe(true);
    const signed = useDocumentStore.getState().file!.bytes;
    const hit = searchPage(useDocumentStore.getState().doc!, 0, 'True')[0]!;
    expect(await protectActions.markText(0, hit.rects)).toBe(true);
    expect(await protectActions.applyRedactions(false)).toBe(true);
    const result = useDocumentStore.getState();
    expect(extractPageText(result.doc!, 0)).not.toContain('True');
    expect(
      Buffer.from(result.file!.bytes.subarray(0, signed.length)).equals(Buffer.from(signed)),
    ).toBe(false);
    expect(toLatin1(result.file!.bytes).match(/%%EOF/g)).toHaveLength(1);
    expect(protectActions.verify().every((signature) => !signature.intact)).toBe(true);
  });
});
