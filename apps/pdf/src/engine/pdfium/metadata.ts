// SPDX-License-Identifier: Apache-2.0
/** Document information dictionary (metadata). */
import type { PdfDocument } from './document';
import { readUtf16, readUtf8, withUtf16 } from './memory';

export interface Metadata {
  title: string;
  author: string;
  subject: string;
  keywords: string;
  creator: string;
  producer: string;
  /** Raw PDF date strings (D:YYYYMMDDHHmmSS...). */
  creationDate: string;
  modDate: string;
  custom: Record<string, string>;
}

const STANDARD: [keyof Omit<Metadata, 'custom'>, string][] = [
  ['title', 'Title'],
  ['author', 'Author'],
  ['subject', 'Subject'],
  ['keywords', 'Keywords'],
  ['creator', 'Creator'],
  ['producer', 'Producer'],
  ['creationDate', 'CreationDate'],
  ['modDate', 'ModDate'],
];

/** Where the XMP repeats the entries of the Info. */
const XMP: Partial<Record<keyof Metadata, string[]>> = {
  title: ['dc:title'],
  author: ['dc:creator'],
  subject: ['dc:description'],
  keywords: ['pdf:Keywords', 'dc:subject'],
  creator: ['xmp:CreatorTool'],
};

function readMetaText(doc: PdfDocument, key: string): string {
  const m = doc.m;
  return readUtf16(m, (buf, len) => m.FPDF_GetMetaText(doc.handle, key, buf, len));
}

function writeMetaText(doc: PdfDocument, key: string, value: string | null): boolean {
  const m = doc.m;
  if (value === null || value === '') return m.EPDF_SetMetaText(doc.handle, key, 0);
  return withUtf16(m, value, (ptr) => m.EPDF_SetMetaText(doc.handle, key, ptr));
}

export function readMetadata(doc: PdfDocument): Metadata {
  const m = doc.m;
  const out = { custom: {} } as Metadata;
  for (const [field, key] of STANDARD) out[field] = readMetaText(doc, key);
  const n = m.EPDF_GetMetaKeyCount(doc.handle, true);
  for (let i = 0; i < n; i++) {
    const key = readUtf8(m, (buf, len) => m.EPDF_GetMetaKeyName(doc.handle, i, true, buf, len));
    if (key) out.custom[key] = readMetaText(doc, key);
  }
  return out;
}

/** The name of the Info's first entry in name order. */
export function firstInfoKey(doc: PdfDocument): string | undefined {
  const { custom, ...meta } = readMetadata(doc);
  const standard = STANDARD.flatMap(([field, key]) => (meta[field] ? [key] : []));
  return [...standard, ...Object.keys(custom)].sort()[0];
}

export function writeMetadata(doc: PdfDocument, meta: Partial<Metadata>): void {
  for (const [field, key] of STANDARD) {
    const v = meta[field];
    if (v === undefined || v === readMetaText(doc, key)) continue;
    writeMetaText(doc, key, v);
    for (const name of XMP[field] ?? []) doc.scrub.info.add(name);
  }
  if (meta.custom) {
    for (const [key, value] of Object.entries(meta.custom)) {
      if (/^[A-Za-z][A-Za-z0-9_.-]{0,62}$/.test(key)) writeMetaText(doc, key, value);
    }
  }
}

/**
 * Remove every info entry except Producer (kept so the writer stays identifiable) and the
 * XMP stream; the next save is a full rewrite, which breaks a signature
 * (docs/spec/editors/pdf.md, What redaction and Remove metadata take out).
 */
export function clearMetadata(doc: PdfDocument): void {
  const meta = readMetadata(doc);
  for (const [field, key] of STANDARD) {
    if (field === 'producer') continue;
    writeMetaText(doc, key, null);
  }
  for (const key of Object.keys(meta.custom)) writeMetaText(doc, key, null);
  doc.scrubOnSave({ xmp: true });
}

export const SIGNED_METADATA =
  'Removing metadata is not available here on a signed PDF: it rewrites the file and would break the signatures.';

/** Parse a PDF date string; null when unparseable. */
export function fromPdfDate(s: string): Date | null {
  const m = /^D:(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?([Zz+-])?(\d{2})?'?(\d{2})?/.exec(
    s.trim(),
  );
  if (!m) return null;
  const [, y, mo = '01', d = '01', h = '00', mi = '00', se = '00', tz, th = '00', tm = '00'] = m;
  let iso = `${y}-${mo}-${d}T${h}:${mi}:${se}`;
  if (tz === 'Z' || tz === 'z' || !tz) iso += 'Z';
  else iso += `${tz}${th}:${tm}`;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}
