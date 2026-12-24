// SPDX-License-Identifier: Apache-2.0
/**
 * The operations that hold the page for long, by name: bytes and plain data in, bytes out, so the
 * PDFium worker can do them as the page does (docs/spec/editors/pdf.md, PDFium off the page thread).
 */
import { zipSync } from 'fflate';
import { finishEdit } from '../../engine/pdfdoc/finish-save';
import { createGridSplit, type GridCount } from '../../engine/pdfdoc/page-tools-grid';
import type { NupOptions } from '../../engine/pdfdoc/page-tools-layout';
import { createNup } from '../../engine/pdfdoc/page-tools-nup';
import { scalePagesToPaper } from '../../engine/pdfdoc/page-tools-size';
import { movePages, reorderPages } from '../../engine/pdfdoc/reorder';
import { PdfDocument } from '../../engine/pdfium/document';
import { flattenForms } from '../../engine/pdfium/forms';
import {
  clearCropBox,
  cropPages,
  deletePages,
  duplicatePages,
  replacePages,
  rotatePages,
  splitByRanges,
} from '../../engine/pdfium/pages';
import { drawUndrawnText } from '../../engine/pdfium/undrawn-text';
import { insertPieces } from '../add-files/pieces';
import { rawDocument } from './saveDocument';

type Operation<Args extends unknown[]> = (
  bytes: Uint8Array,
  password: string | undefined,
  ...args: Args
) => Promise<Uint8Array>;

const onDocument =
  <Args extends unknown[]>(change: (doc: PdfDocument, ...args: Args) => unknown): Operation<Args> =>
  async (bytes, password, ...args) => {
    const doc = await PdfDocument.open(bytes, password);
    try {
      await change(doc, ...args);
      await drawUndrawnText(doc);
      return await finishEdit(rawDocument(doc));
    } finally {
      doc.dispose();
    }
  };

const move = onDocument(movePages);
const reorder: Operation<[order: number[], encrypted: boolean]> = async (
  bytes,
  password,
  order,
  encrypted,
) => {
  if (!encrypted) return reorderPages(bytes, order);
  return order.some((from, to) => from !== to) ? move(bytes, password, order) : bytes;
};

const crop = (
  doc: PdfDocument,
  indices: number[],
  margins: Parameters<typeof cropPages>[2] | null,
) => (margins ? cropPages(doc, indices, margins) : clearCropBox(doc, indices));

/** `ranges` as PDFs of their own, in a ZIP under `names`; without names the first alone. */
const extract: Operation<[ranges: number[][], names?: string[]]> = async (
  bytes,
  password,
  ranges,
  names,
) => {
  const files = await splitByRanges(bytes, ranges, password);
  if (!names) return files[0]!;
  const entries: Record<string, Uint8Array> = {};
  names.forEach((name, k) => {
    // the ranges 1-3 and 1,3 share a name, as two equal ones do
    let free = name;
    for (let n = 2; free in entries; n++) free = name.replace(/\.pdf$/, () => `-${n}.pdf`);
    entries[free] = files[k]!;
  });
  return zipSync(entries, { level: 0 });
};

const operations = {
  rotate: onDocument(rotatePages),
  delete: onDocument(deletePages),
  replace: onDocument(replacePages),
  extract,
  reorder,
  crop: onDocument(crop),
  duplicate: onDocument(duplicatePages),
  insert: onDocument(insertPieces),
  pageSize: onDocument(scalePagesToPaper),
  flatten: onDocument(flattenForms),
  nup: (bytes, password, options: NupOptions, signal?: AbortSignal) =>
    createNup(bytes, options, password, signal),
  splitGrid: (bytes, password, count: GridCount, signal?: AbortSignal) =>
    createGridSplit(bytes, count, password, signal),
} satisfies Record<string, Operation<never[]>>;

export type OperationName = keyof typeof operations;
export type OperationArgs<Name extends OperationName> =
  Parameters<(typeof operations)[Name]> extends [unknown, unknown, ...infer Args] ? Args : never;

export interface OperationCall {
  name: OperationName;
  bytes: Uint8Array;
  password: string | undefined;
  args: unknown[];
}

export const operate = ({ name, bytes, password, args }: OperationCall): Promise<Uint8Array> =>
  (operations[name] as unknown as Operation<unknown[]>)(bytes, password, ...args);
