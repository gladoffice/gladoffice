// SPDX-License-Identifier: Apache-2.0
/** The types of `@gladoffice/pdf/picture-pdf` (picture-pdf.ts). */
export interface PicturePdfOptions {
  /** one page the size of the picture, or the picture fitted on A4 or Letter */
  pageSize: 'fit' | 'a4' | 'letter';
  /** A4 and Letter: the page margin in millimetres */
  margin: number;
}

export function pictureToPdf(
  file: { name: string; bytes: Uint8Array },
  options: PicturePdfOptions,
): Promise<Uint8Array>;
