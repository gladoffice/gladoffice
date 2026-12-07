// SPDX-License-Identifier: Apache-2.0
/** Decodes an attached picture with the editor's own image picker decoder. */
import { decodeImageForEmbed } from '@/engine/text/util/imagePicking';
import type { PdfOpContext } from './ops';
import { PdfAgentFailure } from './agent-failure';
import { PICTURE_EXTENSIONS, PICTURE_TYPES, checkedPicture } from './picture-checks';

/** RGBA pixels (and the original JPEG bytes) of the run's picture attachment `index`. */
export async function attachedImage(context: PdfOpContext, index: number) {
  const file = await context.attachment(index, PICTURE_EXTENSIONS);
  const extension = file.name.slice(file.name.lastIndexOf('.') + 1).toLowerCase();
  let picked;
  try {
    picked = await decodeImageForEmbed(
      new File([file.bytes as BlobPart], file.name, { type: PICTURE_TYPES[extension] }),
    );
  } catch {
    throw new PdfAgentFailure('invalid', `Attachment ${index} is not a readable picture.`);
  }
  context.guard.assertCurrent();
  const { rgba, width, height } = picked.decoded;
  return checkedPicture(
    { rgba, width, height, ...(picked.jpegBytes ? { jpeg: picked.jpegBytes } : {}) },
    `Attachment ${index}`,
  );
}
