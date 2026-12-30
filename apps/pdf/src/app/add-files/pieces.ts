// SPDX-License-Identifier: Apache-2.0
import type { PdfDocument } from '../../engine/pdfium/document';
import { importFilePages, insertBlankPage } from '../../engine/pdfium/pages';

/** One entry of the Add files list, ready to go into a document. */
export type Piece =
  | { type: 'pdf'; name: string; bytes: Uint8Array; password?: string; indices?: number[] }
  | { type: 'blank'; count: number; size: { width: number; height: number } };

/** Put the pieces into `doc` from page `at` on; returns the number of pages added. */
export async function insertPieces(
  doc: PdfDocument,
  pieces: readonly Piece[],
  at: number,
): Promise<number> {
  let index = at;
  for (const piece of pieces) {
    if (piece.type === 'blank') {
      for (let k = 0; k < piece.count; k++) insertBlankPage(doc, index++, piece.size);
    } else {
      const { bytes, indices, password, name } = piece;
      index += await importFilePages(doc, bytes, index, indices, password, name);
    }
  }
  return index - at;
}
