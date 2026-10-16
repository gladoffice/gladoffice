// SPDX-License-Identifier: Apache-2.0
/** Decodes an attached picture with the editor's own image picker decoder. */
import { decodeImageForEmbed } from '@/engine/text/util/imagePicking';
import type { PdfOpContext } from './ops';
import { PdfAgentFailure } from './page-executor';

const MAX_PIXELS = 16 * 1024 * 1024;
const TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
};

/** RGBA pixels (and the original JPEG bytes) of the run's picture attachment `index`. */
export async function attachedImage(context: PdfOpContext, index: number) {
  const file = await context.attachment(index, Object.keys(TYPES));
  const extension = file.name.slice(file.name.lastIndexOf('.') + 1).toLowerCase();
  let picked;
  try {
    picked = await decodeImageForEmbed(
      new File([file.bytes as BlobPart], file.name, { type: TYPES[extension] }),
    );
  } catch {
    throw new PdfAgentFailure('invalid', `Attachment ${index} is not a readable picture.`);
  }
  context.guard.assertCurrent();
  const { rgba, width, height } = picked.decoded;
  if (width < 1 || height < 1 || width * height > MAX_PIXELS)
    throw new PdfAgentFailure('invalid', `Attachment ${index} is too large a picture.`);
  return { rgba, width, height, ...(picked.jpegBytes ? { jpeg: picked.jpegBytes } : {}) };
}

/** The largest rectangle with the picture's aspect ratio, centred in `rect`. */
export function fitRect(
  rect: { left: number; bottom: number; right: number; top: number },
  width: number,
  height: number,
) {
  const scale = Math.min((rect.right - rect.left) / width, (rect.top - rect.bottom) / height);
  const w = width * scale;
  const h = height * scale;
  const left = (rect.left + rect.right - w) / 2;
  const bottom = (rect.bottom + rect.top - h) / 2;
  return { left, bottom, right: left + w, top: bottom + h };
}
