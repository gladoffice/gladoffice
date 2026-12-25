// SPDX-License-Identifier: MIT
// Portions Copyright (c) Stirling PDF contributors. Licensed under the MIT License.
// Derived from frontend/editor/src/core/tools/pdfTextEditor of https://github.com/Stirling-Tools/stirling-pdf (commit 21b53c2).
/**
 * Load-time repairs, applied to the bytes before PDFium ever sees them.
 *
 * Each pass is optional and self-cancelling: it returns the original bytes
 * unless it is certain it improved them. A document this cannot understand
 * is opened exactly as it arrived, which is always a valid outcome.
 */
import { consolidateContents } from '@/engine/text/pdfdoc/passes/consolidateContents';
import { liftResources } from '@/engine/text/pdfdoc/passes/liftResources';
import { holds } from '@/engine/text/pdfdoc/bytes';
import { RawPdf } from '@/engine/text/pdfdoc/raw';
import { PdfDocument } from '@/engine/pdfium/document';

/**
 * Above this the parse the passes need costs more than the repairs are worth,
 * and the failure they guard against is rare in files this large.
 */
const MAX_PREPARE_BYTES = 96 * 1024 * 1024;

export async function prepareForEditing(bytes: Uint8Array): Promise<Uint8Array> {
  let out = bytes;
  let pdf: RawPdf | null = null;

  // only a page whose /Contents is an array rather than one stream has something to merge
  if (bytes.length <= MAX_PREPARE_BYTES && holds(bytes, /\/Contents[\0\s]*\[/)) {
    try {
      pdf = await RawPdf.parse(bytes, true);
      const merged = await consolidateContents(out, pdf);
      if (merged) [out, pdf] = [merged.bytes, null];
    } catch {
      /* leaving the bytes alone is always safe */
    }
  }

  return lifted(out, pdf);
}

async function lifted(bytes: Uint8Array, pdf?: RawPdf | null): Promise<Uint8Array> {
  if (bytes.length > MAX_PREPARE_BYTES) return bytes;
  try {
    return (await liftResources(bytes, pdf)) ?? bytes;
  } catch {
    return bytes;
  }
}

/** Opens a document whose pages PDFium may write anew: then they keep what they draw with. */
export const openToWrite = async (bytes: Uint8Array, password?: string): Promise<PdfDocument> =>
  PdfDocument.open(await lifted(bytes), password);
