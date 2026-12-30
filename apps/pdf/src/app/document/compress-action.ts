// SPDX-License-Identifier: Apache-2.0
/** The Compress command, shared by its dialog and the agent. */
import { compressDocument } from '@/engine/pdfium/compress';
import { encodeJpegInBrowser } from '@/engine/text/util/jpegEncoder';
import { runDocumentOp, type DocumentOpGuard } from './runDocumentOp';
import { COMPRESS_PRESETS } from './compress-presets';

export function compressPdf(
  preset: keyof typeof COMPRESS_PRESETS,
  options: {
    removeMetadata: boolean;
    flattenAnnotations: boolean;
    /** Pages done of the page count, after each page. */
    onProgress?: (done: number, total: number) => void;
  },
  guard: DocumentOpGuard = {},
): Promise<boolean> {
  return runDocumentOp(
    'compress: the pictures of every page',
    async (doc) => {
      await compressDocument(doc, { ...COMPRESS_PRESETS[preset], ...options }, encodeJpegInBrowser);
    },
    {
      ...guard,
      writesPages: true,
      // a result that is not smaller is dropped, unless it also removes metadata or flattens
      keep: (before, after) =>
        after.length < before.length || options.removeMetadata || options.flattenAnnotations,
    },
  );
}
