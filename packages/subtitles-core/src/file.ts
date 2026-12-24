// SPDX-License-Identifier: Apache-2.0
// Subtitle files as bytes (docs/spec/subtitles.md, 5): an edited file stays in the encoding it
// was read in, GBK and Big5 included, while that encoding has its characters.
import {
  decodeText as decodeUnicode,
  decodeTextAs,
  encodeText,
  type TextEncodingName,
} from '@gladoffice/platform/text'
import {
  readDocument,
  subtitleFormat,
  SubtitleReadError,
  writeDocument,
  type SubtitleDoc,
} from './document'

export interface SubtitleEncoding {
  encoding: TextEncodingName
  bom: boolean
}

export interface OpenedSubtitles extends SubtitleEncoding {
  doc: SubtitleDoc
  /**
   * false: the text may not be what the file says. Some bytes mean nothing in the encoding and
   * read as U+FFFD, or the encoding is only a guess. Such a file is never written over unasked.
   */
  exact: boolean
}

const UTF8: SubtitleEncoding = { encoding: 'utf-8', bom: false }
/** read only for text that is neither UTF-8 nor marked UTF-16 */
const legacy = () => import('@gladoffice/platform/text-legacy')

/**
 * A file's bytes as a document. `preferred` settles a tie between legacy encodings (the
 * interface language's, `LEGACY_ENCODING_BY_LANG`); `chosen` is the encoding the user says the
 * file is in. `SubtitleReadError` when it is no text or no subtitle format we read.
 */
export async function openSubtitles(
  bytes: Uint8Array,
  name: string,
  preferred?: string,
  chosen?: TextEncodingName,
): Promise<OpenedSubtitles> {
  const unicode = chosen ? decodeTextAs(bytes, chosen) : decodeUnicode(bytes)
  const decoded = unicode ?? (await legacy()).decodeText(bytes, preferred)
  if (!decoded) throw new SubtitleReadError('not a text file')
  const format = subtitleFormat(decoded.text, name)
  if (!format) throw new SubtitleReadError('not a subtitle file')
  const { text, encoding, bom } = decoded
  const exact = !text.includes('\uFFFD') && (!!unicode || !(await legacy()).isDoubtful(decoded))
  return { doc: readDocument(text, format), encoding, bom, exact }
}

/** the document's file in `encoding`, or null when that encoding lacks one of its characters */
export async function subtitleBytes(
  doc: SubtitleDoc,
  { encoding, bom }: SubtitleEncoding = UTF8,
): Promise<Uint8Array | null> {
  let text = writeDocument(doc)
  // the prolog names the encoding the bytes are in, whichever the file was read in
  if (doc.format === 'ttml' && encoding === 'utf-8')
    text = text.replace(
      /^(<\?xml[^>]*?\bencoding\s*=\s*["'])(?!utf-8["'])[^"']*/i,
      (_, before: string) => `${before}UTF-8`,
    )
  return encoding === 'utf-8'
    ? encodeText(text, encoding, bom)
    : (await legacy()).encodeText(text, encoding, bom)
}
