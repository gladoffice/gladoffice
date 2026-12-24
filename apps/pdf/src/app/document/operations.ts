// SPDX-License-Identifier: Apache-2.0
/**
 * The operations that hold the page for long, by name: bytes and plain data in, bytes out, so the
 * PDFium worker can do them as the page does (docs/spec/editors/pdf.md, PDFium off the page thread).
 */
import { finishEdit } from '../../engine/pdfdoc/finish-save';
import { movePages, reorderPages } from '../../engine/pdfdoc/reorder';
import { PdfDocument } from '../../engine/pdfium/document';
import { rotatePages } from '../../engine/pdfium/pages';
import { drawUndrawnText } from '../../engine/pdfium/undrawn-text';
import { rawDocument } from './saveDocument';

type Operation<Args extends unknown[]> = (
  bytes: Uint8Array,
  password: string | undefined,
  ...args: Args
) => Promise<Uint8Array>;

const onDocument =
  <Args extends unknown[]>(
    change: (doc: PdfDocument, ...args: Args) => void | Promise<void>,
  ): Operation<Args> =>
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

const operations = { rotate: onDocument(rotatePages), reorder };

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
