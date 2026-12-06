// SPDX-License-Identifier: Apache-2.0
/** Shared by the headless PDF tests: open, edit and sign fixtures, and read a file's every byte. */
import {
  decodePDFRawStream,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFRawStream,
  PDFString,
  type PDFObject,
} from 'pdf-lib';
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

/**
 * Everything a reader of the file can recover: the raw bytes, and every object pdf-lib parses
 * from them (orphans and earlier revisions included) with its strings decoded and its
 * streams inflated.
 */
export async function recoverable(bytes: Uint8Array): Promise<string> {
  const raw = new TextDecoder('latin1').decode(bytes);
  const parts = [raw];
  // hex strings anywhere in the raw bytes, a replaced object's in an earlier revision too
  for (const [, hex] of raw.matchAll(/<([0-9A-Fa-f\s]{4,})>/g))
    parts.push(PDFHexString.of(hex!.replace(/\s/g, '')).decodeText());
  const walk = (object: PDFObject | undefined): void => {
    if (object instanceof PDFString || object instanceof PDFHexString)
      parts.push(object.decodeText());
    else if (object instanceof PDFArray) object.asArray().forEach(walk);
    else if (object instanceof PDFDict) for (const [, value] of object.entries()) walk(value);
    else if (object instanceof PDFRawStream) {
      walk(object.dict);
      try {
        parts.push(new TextDecoder('latin1').decode(decodePDFRawStream(object).decode()));
      } catch {
        // a filter pdf-lib does not decode: the raw bytes are in parts[0]
      }
    }
  };
  const pdf = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  for (const [, object] of pdf.context.enumerateIndirectObjects()) walk(object);
  return parts.join('\n');
}
