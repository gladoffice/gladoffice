// SPDX-License-Identifier: Apache-2.0
/** Page labels that stay with their pages (docs/spec/pdf-page-tools.md, Page labels). */
import type { PdfDocument } from '../pdfium/document';
import { get, parseValue, rewriteCanonicalPdf, set, type Value } from './compact';
import { stringEncryptor } from './stringSecurity';

/** What readers call the pages, by page object number; `used` once a label is not the page's number. */
export interface PageLabels {
  names: Map<number, string>;
  used: boolean;
}

const objectOf = (doc: PdfDocument, index: number) =>
  doc.m.EPDFDoc_GetPageObjectNumberByIndex(doc.handle, index);

export { objectOf as pageObject };

export function pageIndexOf(doc: PdfDocument, object: number): number {
  for (let i = 0; i < doc.pageCount; i++) if (objectOf(doc, i) === object) return i;
  return -1;
}

/** Remember the labels before the first change of the pages: PDFium leaves /PageLabels as it is. */
export function keepLabels(doc: PdfDocument): PageLabels {
  if (doc.pageLabels) return doc.pageLabels;
  const infos = doc.allPageInfos();
  const used = infos.some(({ label }, i) => label && label !== String(i + 1));
  // without labels a reader shows the page's number, and the page keeps that beside labelled ones
  const name = (i: number) => infos[i]!.label ?? (used ? '' : String(i + 1));
  const names = new Map(infos.map((_, i) => [objectOf(doc, i), name(i)]));
  return (doc.pageLabels = { names, used });
}

/**
 * To call before pages of `src` are copied into `doc`; the answer gives the copies, from page
 * `at` on, the labels of their originals.
 */
export function copyLabels(doc: PdfDocument, src: PdfDocument, pages: number[]) {
  // pages without labels are numbered as they stand now: some may have gone or moved since
  if (!doc.pageLabels?.used) doc.pageLabels = undefined;
  const [to, from] = [keepLabels(doc), keepLabels(src)];
  const copied = pages.map((page) => from.names.get(objectOf(src, page)) ?? '');
  return (at: number): void => {
    to.used ||= from.used;
    copied.forEach((name, k) => to.names.set(objectOf(doc, at + k), name));
  };
}

/** The labels of the pages in their present order; a new page has none. */
export function labelNames(doc: PdfDocument): string[] {
  const { names } = keepLabels(doc);
  return Array.from({ length: doc.pageCount }, (_, i) => names.get(objectOf(doc, i)) ?? '');
}

/**
 * A /PageLabels that shows `names`: pages whose numbers follow each other share a range, any
 * other label, a Roman numeral too, is written out. `text` makes a PDF string.
 */
export function labelTree(names: string[], text: (value: string) => Value): string {
  let next: string | undefined;
  const ranges = names.flatMap((name, i) => {
    const [, prefix, number] = /^(.*?)([1-9]\d{0,8})?$/s.exec(name)!;
    const follows = name === next;
    next = number && `${prefix}${Number(number) + 1}`;
    if (follows) return [];
    const start = prefix ? text(prefix) : undefined;
    const style = number ? `/S /D /St ${number}` : '';
    return [`${i} <<${start?.kind === 'atom' ? `/P ${start.raw}` : ''}${style}>>`];
  });
  return `<</Nums [${ranges.join(' ')}]>>`;
}

/** A full save with the labels of its pages. */
export function withLabels(bytes: Uint8Array, names: string[], passwords: string[]): Uint8Array {
  return rewriteCanonicalPdf(bytes, {
    mutate: (pdf) => {
      const root = get(pdf.trailer, 'Root');
      if (root?.kind !== 'ref') return;
      const encrypt = stringEncryptor(pdf, passwords);
      const tree = labelTree(names, (value) => encrypt(value, root.num, root.gen));
      set(pdf.object(root.num).value, 'PageLabels', parseValue(tree));
    },
  });
}
