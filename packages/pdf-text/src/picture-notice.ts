// SPDX-License-Identifier: Apache-2.0
import { pictureTextSample } from './picture-sample'

/** a server may never answer; the file is written, only its message waits */
const LANGUAGE_WAIT_MS = 3000

/**
 * What Docs, Sheets and Slides say after Export PDF of the texts search does not find there
 * (docs/spec/conversions.md, Export front door); '' for none, or when the words for it cannot
 * be loaded, and in English when those of `lang` take too long. Asked for once the file is
 * written.
 */
export async function pictureNotice(
  lang: string,
  pictureTexts: readonly string[],
): Promise<string> {
  const texts = pictureTextSample(pictureTexts)
  if (!texts) return ''
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(resolve, LANGUAGE_WAIT_MS, null)
  })
  const said = async (strings: typeof import('@gladoffice/ui/open-errors')) =>
    (await Promise.race([strings.openErrorText(lang, 'textInPdfPicture', { texts }), late])) ??
    strings.openErrorText('en', 'textInPdfPicture', { texts })
  try {
    const strings = await Promise.race([import('@gladoffice/ui/open-errors'), late])
    return strings ? await said(strings) : ''
  } catch {
    return ''
  } finally {
    clearTimeout(timer)
  }
}
