// SPDX-License-Identifier: Apache-2.0
/** Shared by the headless PDF tests: open, edit and sign fixtures. */
import { textPdf } from './agent-ops';
import { PdfDocument } from '@/engine/pdfium/document';
import { createSelfSignedId, signDocument } from '@/engine/sign';

export async function withDoc<T>(
  bytes: Uint8Array,
  read: (doc: PdfDocument) => T,
  password?: string,
): Promise<T> {
  const doc = await PdfDocument.open(bytes, password);
  try {
    return read(doc);
  } finally {
    doc.dispose();
  }
}

export async function edit(bytes: Uint8Array, change: (doc: PdfDocument) => void) {
  const doc = await PdfDocument.open(bytes);
  change(doc);
  const out = doc.save();
  doc.dispose();
  return out;
}

export async function signed(): Promise<Uint8Array> {
  const { id } = await createSelfSignedId({ name: 'Headless Test', password: 'test', days: 1 });
  return signDocument(await textPdf(), { id, pageIndex: 0 });
}
