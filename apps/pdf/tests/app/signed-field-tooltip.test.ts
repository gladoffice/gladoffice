// SPDX-License-Identifier: Apache-2.0
import { beforeAll, describe, expect, it } from 'vitest';
import '../engine/helpers/pdfium';
import { makeFixture } from '../engine/helpers/fixtures';
import { initI18n } from '@/app/i18n.svelte';
import { documentStore } from '@/app/stores/documentStore';
import { historyStore } from '@/app/stores/historyStore';
import { uiStore } from '@/app/stores/uiStore';
import { formActions, pageFields } from '@/app/forms/formActions';
import { saveDocument } from '@/app/document/saveDocument';
import { PdfDocument } from '@/engine/pdfium/document';
import { FIELD, createField } from '@/engine/pdfium/forms';
import { createSelfSignedId, signDocument, verifySignatures } from '@/engine/sign';
import { isPdfError } from '@/engine/errors';
import { en } from '@/locales/en';

let signed: Uint8Array;

beforeAll(async () => {
  await initI18n();
  const { id } = await createSelfSignedId({
    name: 'Tooltip Test',
    email: 'tooltip@example.test',
    password: 'pw',
    days: 30,
  });
  signed = await signDocument(await makeFixture('text'), { id, pageIndex: 0 });
});

const rect = { left: 100, bottom: 100, right: 300, top: 130 };

describe('field tooltips on signed documents', () => {
  it('a signed document never falls back to a full rewrite for a field tooltip', async () => {
    const doc = await PdfDocument.open(signed);
    try {
      createField(doc, 0, { type: FIELD.TEXTFIELD, rect, alternateName: 'Tooltip' });
      let error: unknown;
      try {
        saveDocument(doc);
      } catch (e) {
        error = e;
      }
      expect(isPdfError(error, 'UNSUPPORTED')).toBe(true);
    } finally {
      doc.dispose();
    }
  });

  it('formActions.update refuses a tooltip change on a signed PDF and keeps the signature', async () => {
    await documentStore.getState().openBytes({ name: 'signed.pdf', bytes: signed });
    uiStore.setState({ errorDialog: null });
    const doc = documentStore.getState().doc!;
    const [field] = pageFields(doc, 0, documentStore.getState().pageRevisions[0] ?? 0);
    expect(field).toBeDefined();
    expect(await formActions.update(0, field!.index, { alternateName: 'Changed' })).toBe(false);
    expect(uiStore.getState().errorDialog?.message).toBe(en['forms.tooltipSigned']);
    expect(historyStore.getState().past).toHaveLength(0);
    expect(documentStore.getState().dirty).toBe(false);
    const bytes = documentStore.getState().file!.bytes;
    expect(bytes).toEqual(signed);
    const reopened = await PdfDocument.open(bytes);
    try {
      expect(verifySignatures(reopened, bytes)[0]?.intact).toBe(true);
    } finally {
      reopened.dispose();
    }
  });
});
