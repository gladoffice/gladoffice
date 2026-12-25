// SPDX-License-Identifier: Apache-2.0
import { pictureTextSample } from './picture-sample'

/**
 * What Docs, Sheets and Slides say after Export PDF of the texts search does not find there
 * (docs/spec/conversions.md, Export front door); '' for none, or when the words for it cannot
 * be loaded: the file is written by then.
 */
export async function pictureNotice(
  lang: string,
  pictureTexts: readonly string[],
): Promise<string> {
  const texts = pictureTextSample(pictureTexts)
  if (!texts) return ''
  const strings = await import('@gladoffice/ui/open-errors').catch(() => null)
  return strings ? strings.openErrorText(lang, 'textInPdfPicture', { texts }) : ''
}
