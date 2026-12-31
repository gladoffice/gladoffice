// SPDX-License-Identifier: Apache-2.0
/** What a PDF lacks for a screen reader or the keyboard (docs/spec/document-accessibility.md, Part C). */
import { get, resolveValue, type Value } from '../pdfdoc/compact';
import { pageObject } from '../pdfdoc/page-labels';
import { isText, readText } from '../pdfdoc/stringSecurity';
import type { PdfDocument } from './document';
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

/** Read from the written file: PDFium would load every page, and draw what it finds undrawn. */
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
  const pdf = doc.readForCopy();
  const at = (holder: Value, key: string) => resolveValue(pdf, get(holder, key));
  const atom = (value: Value | undefined) => (value?.kind === 'atom' ? value.raw : '');
  const text = (value: Value | undefined) => (value && isText(value) ? readText(value) : '');
  const named = new Set<string>();
  for (let index = 0; index < doc.pageCount; index++) {
    const page = pdf.object(pageObject(doc, index)).value;
    const annots = at(page, 'Annots');
    const widgets = (annots?.kind === 'array' ? annots.items : [])
      .map((item) => resolveValue(pdf, item))
      .filter((item) => item && atom(at(item, 'Subtype')) === '/Widget');
    if (!widgets.length) continue;
    if (!atom(at(page, 'Tabs')).startsWith('/')) out.pagesWithoutTabOrder.push(index + 1);
    for (const widget of widgets) {
      // a field's name is its own and those above it; its tooltip stands where its own name does
      const parts: string[] = [];
      let tooltip = '';
      const seen = new Set<Value>();
      for (let node = widget; node && !seen.has(node); node = at(node, 'Parent')) {
        seen.add(node);
        if (!parts.length) tooltip ||= text(at(node, 'TU')).trim();
        const part = text(at(node, 'T'));
        if (part) parts.unshift(part);
      }
      const name = parts.join('.');
      if (tooltip || named.has(name)) continue;
      named.add(name);
      out.fieldsWithoutTooltip.push({ page: index + 1, name });
    }
  }
  return out;
}
