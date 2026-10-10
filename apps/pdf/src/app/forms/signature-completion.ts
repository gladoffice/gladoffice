// SPDX-License-Identifier: Apache-2.0
import type { PdfDocument } from '@/engine/pdfium/document';
import { allFields, FIELD } from '@/engine/pdfium/forms';
import { readI32, withAlloc } from '@/engine/pdfium/memory';
import { get, readCanonicalPdf, type CanonicalPdf, type Value } from '@/engine/pdfdoc/compact';
import { verifySignatures } from '@/engine/sign/verify';
import { logicalFieldKey } from './field-navigation';

function resolve(pdf: CanonicalPdf, value: Value | undefined): Value | undefined {
  const seen = new Set<number>();
  while (value?.kind === 'ref') {
    if (seen.has(value.num)) return;
    seen.add(value.num);
    const object = pdf.object(value.num);
    if (object.gen !== value.gen) return;
    value = object.value;
  }
  return value;
}

function signatureValue(pdf: CanonicalPdf, widget: number): Value | undefined {
  let dictionary: Value | undefined = pdf.object(widget).value;
  const seen = new Set<Value>();
  for (let depth = 0; depth < 32 && dictionary; depth++) {
    dictionary = resolve(pdf, dictionary);
    if (dictionary?.kind !== 'dict' || seen.has(dictionary)) return;
    seen.add(dictionary);
    const value = resolve(pdf, get(dictionary, 'V'));
    if (value && !(value.kind === 'atom' && value.raw === 'null')) return value;
    dictionary = get(dictionary, 'Parent');
  }
}

function rangeKey(value: Value | undefined): string | null {
  if (value?.kind !== 'array' || value.items.length !== 4) return null;
  const range = value.items.map((part) =>
    part.kind === 'atom' && /^\d+$/.test(part.raw) ? Number(part.raw) : NaN,
  );
  return range.every((number) => Number.isSafeInteger(number) && number >= 0)
    ? range.join(':')
    : null;
}

/** Match each field's own inherited /V to an actually verified signature, never visual marks. */
export function completedSignatureFields(doc: PdfDocument, bytes: Uint8Array): Set<string> {
  const complete = new Set<string>();
  if (doc.isDisposed) return complete;
  const fields = allFields(doc).filter(({ field }) => field.type === FIELD.SIGNATURE);
  if (!fields.length) return complete;
  try {
    const reports = verifySignatures(doc, bytes);
    if (!reports.some((report) => report.intact && report.certificateValid && !report.error))
      return complete;
    const validSignatures = new Set<string>();
    let reportIndex = 0;
    const m = doc.m;
    for (let i = 0; i < m.FPDF_GetSignatureCount(doc.handle); i++) {
      const signature = m.FPDF_GetSignatureObject(doc.handle, i);
      if (!signature || m.FPDFSignatureObj_GetContents(signature, 0, 0) === 0) continue;
      const report = reports[reportIndex++];
      if (!report?.intact || !report.certificateValid || report.error) continue;
      if (m.FPDFSignatureObj_GetByteRange(signature, 0, 0) !== 4) continue;
      const range = withAlloc(m, 16, (pointer) => {
        m.FPDFSignatureObj_GetByteRange(signature, pointer, 4);
        return [0, 4, 8, 12].map((offset) => readI32(m, pointer + offset)).join(':');
      });
      const length = m.FPDFSignatureObj_GetContents(signature, 0, 0);
      const contents = withAlloc(m, length, (pointer) => {
        m.FPDFSignatureObj_GetContents(signature, pointer, length);
        const memory = (m.pdfium.wasmExports as unknown as { memory: WebAssembly.Memory }).memory;
        return Array.from(new Uint8Array(memory.buffer, pointer, length), (value) =>
          value.toString(16).padStart(2, '0'),
        ).join('');
      });
      validSignatures.add(`${range}:${contents}`);
    }
    // This copy is inspected only, never adopted or saved. PDFium canonicalizes
    // xref streams so parent dictionaries can be followed without raw text search.
    const pdf = readCanonicalPdf(doc.save());
    for (const located of fields) {
      const annot = m.FPDFPage_GetAnnot(doc.page(located.pageIndex), located.field.index);
      if (!annot) continue;
      try {
        const signature = signatureValue(pdf, m.EPDFAnnot_GetObjectNumber(annot));
        const key = signature && rangeKey(resolve(pdf, get(signature, 'ByteRange')));
        const contents = signature && resolve(pdf, get(signature, 'Contents'));
        const hex =
          contents?.kind === 'atom' && /^<[\da-f\s]*>$/i.test(contents.raw)
            ? contents.raw.slice(1, -1).replace(/\s/g, '').toLowerCase()
            : null;
        if (key && hex && validSignatures.has(`${key}:${hex}`))
          complete.add(logicalFieldKey(located));
      } finally {
        m.FPDFPage_CloseAnnot(annot);
      }
    }
  } catch {
    // A structural or verification failure cannot turn a required signature green.
    complete.clear();
  }
  return complete;
}
