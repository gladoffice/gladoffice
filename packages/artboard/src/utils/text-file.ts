// SPDX-License-Identifier: Apache-2.0
import { decodeText, LEGACY_ENCODING_BY_LANG } from '@gladoffice/platform/text'
import { locale } from '../i18n/locale.svelte'

/** The text of a file the user picked, in whatever encoding it is; empty for a binary one. */
export async function readTextFile(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const decoded =
    decodeText(bytes) ??
    (await import('@gladoffice/platform/text-legacy')).decodeText(
      bytes,
      LEGACY_ENCODING_BY_LANG[locale.current],
    )
  return decoded?.text ?? ''
}
