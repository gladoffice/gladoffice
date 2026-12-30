// SPDX-License-Identifier: Apache-2.0
/** What a PDF lacks for a screen reader or the keyboard (docs/spec/document-accessibility.md, Part C). */
import { get, resolveValue } from '../pdfdoc/compact';
import { pageObject } from '../pdfdoc/page-labels';
import type { PdfDocument } from './document';
import { allFields } from './forms';
import { readPdfInfo } from './info';

export interface PdfAccessibility {
  tagged: boolean;
  title: boolean;
  language: boolean;
  /** each field once, on its first page (one-based) */
  fieldsWithoutTooltip: { page: number; name: string }[];
  /** one-based pages with fields that name no Tab order */
  pagesWithoutTabOrder: number[];
}

export function readAccessibility(doc: PdfDocument): PdfAccessibility {
  const info = readPdfInfo(doc);
  const out: PdfAccessibility = {
    tagged: doc.m.FPDFCatalog_IsTagged(doc.handle),
    title: !!info.title,
    language: !!info.language?.length,
    fieldsWithoutTooltip: [],
    pagesWithoutTabOrder: [],
  };
  if (!doc.m.FPDF_GetFormType(doc.handle)) return out;
  const pages = new Set<number>();
  const names = new Set<string>();
  for (const { pageIndex, field } of allFields(doc)) {
    pages.add(pageIndex);
    if (field.alternateName?.trim() || names.has(field.name)) continue;
    names.add(field.name);
    out.fieldsWithoutTooltip.push({ page: pageIndex + 1, name: field.name });
  }
  if (!pages.size) return out;
  // PDFium has no call for /Tabs
  const pdf = doc.readForCopy();
  for (const index of pages) {
    const page = pdf.object(pageObject(doc, index)).value;
    if (!resolveValue(pdf, get(page, 'Tabs'))) out.pagesWithoutTabOrder.push(index + 1);
  }
  return out;
}
