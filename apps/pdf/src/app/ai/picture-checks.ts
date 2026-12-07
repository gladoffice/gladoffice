// SPDX-License-Identifier: Apache-2.0
/** The checks and placement of an op's picture, store-free for the headless ops. */
import type { ImageSource } from '../../engine/pdfium/objects';
import { PdfAgentFailure } from './agent-failure';

const MAX_PIXELS = 16 * 1024 * 1024;
/** The picture types an op takes, by extension. */
export const PICTURE_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
};
/** The picture extensions an op takes, attached in the app or as a file path headless. */
export const PICTURE_EXTENSIONS = Object.keys(PICTURE_TYPES);

/** `image`, refused when it has no pixels or more than the editor places; `what` names it. */
export function checkedPicture<T extends ImageSource>(image: T, what: string): T {
  if (image.width < 1 || image.height < 1 || image.width * image.height > MAX_PIXELS)
    throw new PdfAgentFailure('invalid', `${what} is too large a picture.`);
  return image;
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
