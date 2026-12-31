// SPDX-License-Identifier: Apache-2.0
/**
 * A PDF's Info as the common metadata (docs/spec/pdf-agent.md, Info): the Info dictionary
 * and the catalog's /Lang. No XMP is read or written, so a PDF holds no license or source.
 */
import {
  cleanMetadata,
  joinList,
  readMetadata as checkedMetadata,
  splitKeywords,
  splitNames,
  type Metadata,
} from '@gladoffice/gladformat/metadata';
import type { PdfDocument } from './document';
import { readUtf16, withUtf16 } from './memory';
import { readMetadata, writeMetadata } from './metadata';

/** The common metadata fields a PDF holds, in their order. */
export const PDF_INFO_FIELDS = ['title', 'description', 'keywords', 'authors', 'language'] as const;

/** A PDF's Info: the common metadata it holds and its own Creator. */
export type PdfInfo = Pick<Metadata, (typeof PDF_INFO_FIELDS)[number]> & { creator?: string };

/** The catalog's /Lang, '' without one. */
function readLanguage(doc: PdfDocument): string {
  const m = doc.m;
  return readUtf16(m, (buf, len) => m.FPDFCatalog_GetLanguage(doc.handle, buf, len)).trim();
}

/** The Info, its empty fields left out. */
export function readPdfInfo(doc: PdfDocument): PdfInfo {
  const meta = readMetadata(doc);
  const language = readLanguage(doc);
  // through the common reader, so pdf read never reports what pdf_metadata_set refuses
  // (a /Lang of en_US, a string over the limit)
  const info: PdfInfo = checkedMetadata(
    cleanMetadata({
      title: meta.title,
      description: meta.subject,
      keywords: splitKeywords(meta.keywords),
      authors: splitNames(meta.author).map((name) => ({ name })),
      language: language ? [language] : [],
    }),
  );
  return meta.creator ? { ...info, creator: meta.creator } : info;
}

/** Writes the fields `info` gives (an empty one removes its entry); the others stay. */
export function writePdfInfo(doc: PdfDocument, info: PdfInfo): void {
  const text = (value: string | undefined) => value ?? '';
  writeMetadata(doc, {
    ...('title' in info ? { title: text(info.title) } : {}),
    ...('description' in info ? { subject: text(info.description) } : {}),
    ...('keywords' in info ? { keywords: joinList(info.keywords ?? []) } : {}),
    ...('authors' in info
      ? { author: joinList((info.authors ?? []).map((author) => author.name)) }
      : {}),
    ...('creator' in info ? { creator: text(info.creator) } : {}),
  });
  // PDFium cannot remove /Lang: an emptied language writes an empty one, which reads as none
  if ('language' in info)
    withUtf16(doc.m, info.language?.[0] ?? '', (ptr) =>
      doc.m.FPDFCatalog_SetLanguage(doc.handle, ptr),
    );
}
