// SPDX-License-Identifier: Apache-2.0
import type { PdfDocument } from '@/engine/pdfium/document';
import { allFields, FIELD } from '@/engine/pdfium/forms';
import { readI32, withAlloc } from '@/engine/pdfium/memory';
import { get, type Value } from '@/engine/pdfdoc/compact';
import {
  fieldSnapshot,
  inheritedFieldValue,
  resolveValue,
} from '@/engine/pdfium/visual-signatures';
import { verifySignatures } from '@/engine/sign/verify';
import { logicalFieldKey } from './field-navigation';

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
    // Nothing may change after the last signature; an earlier one counts when a later
    // signature covers the whole file (co-signing; docs/spec/pdf-digital-signatures.md).
    if (
      !reports.some(
        (report) =>
          report.intact && report.certificateValid && !report.error && report.coversWholeDocument,
      )
    )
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
    // PDFium canonicalizes xref streams so parent dictionaries can be followed.
    const pdf = fieldSnapshot(doc);
    for (const located of fields) {
      const annot = m.FPDFPage_GetAnnot(doc.page(located.pageIndex), located.field.index);
      if (!annot) continue;
      try {
        const signature = inheritedFieldValue(pdf, m.EPDFAnnot_GetObjectNumber(annot));
        const key = signature && rangeKey(resolveValue(pdf, get(signature, 'ByteRange')));
        const contents = signature && resolveValue(pdf, get(signature, 'Contents'));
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
