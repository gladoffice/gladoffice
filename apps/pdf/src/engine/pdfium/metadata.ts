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

export function readMetaText(doc: PdfDocument, key: string): string {
  const m = doc.m;
  return readUtf16(m, (buf, len) => m.FPDF_GetMetaText(doc.handle, key, buf, len));
}

export function writeMetaText(doc: PdfDocument, key: string, value: string | null): boolean {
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

export function writeMetadata(doc: PdfDocument, meta: Partial<Metadata>): void {
  for (const [field, key] of STANDARD) {
    const v = meta[field];
    if (v !== undefined) writeMetaText(doc, key, v);
  }
  if (meta.custom) {
    for (const [key, value] of Object.entries(meta.custom)) {
      if (/^[A-Za-z][A-Za-z0-9_.-]{0,62}$/.test(key)) writeMetaText(doc, key, value);
    }
  }
}

/** Remove every info entry except Producer (kept so the writer stays identifiable). */
export function clearMetadata(doc: PdfDocument): void {
  const meta = readMetadata(doc);
  for (const [field, key] of STANDARD) {
    if (field === 'producer') continue;
    writeMetaText(doc, key, null);
  }
  for (const key of Object.keys(meta.custom)) writeMetaText(doc, key, null);
}

/** Format a Date as a PDF date string. */
export function toPdfDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  const oh = p(Math.floor(Math.abs(off) / 60));
  const om = p(Math.abs(off) % 60);
  return `D:${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}${sign}${oh}'${om}'`;
}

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
