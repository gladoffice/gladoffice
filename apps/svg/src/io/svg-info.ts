// SPDX-License-Identifier: Apache-2.0
/**
 * The drawing's Info, the common metadata (docs/format/README.md, Common metadata;
 * docs/spec/svg-editor.md, File format, Info): the model's `info` block, and the import of
 * an SVG's Dublin Core (`@gladoffice/gladformat/metadata-dc`, which also writes it). Dublin
 * Core is read as data (text content only), never inserted into the page.
 */
import {
  cleanMetadata,
  isEmptyMetadata,
  METADATA_FIELDS,
  readMetadata,
  type Metadata,
} from '@gladoffice/gladformat/metadata'
import { readDublinCore, takeWorkDublinCore } from '@gladoffice/gladformat/metadata-dc'
import { trustedHtml } from '@gladoffice/platform/trusted-types'

const AUTHOR_KEY = /\.(?!name$|role$)[^.[\]]+$/

/**
 * The model's `info`: the common fields; a key it does not define is passed to `unknown`
 * (the model warns), a malformed value to `invalid` (the model refuses it). Undefined when
 * the block holds nothing.
 */
export function readModelInfo(
  raw: unknown,
  unknown: (path: string) => void,
  invalid: (path: string) => void,
): Metadata | undefined {
  if (raw && typeof raw === 'object' && !Array.isArray(raw))
    for (const key of Object.keys(raw))
      if (!(METADATA_FIELDS as readonly string[]).includes(key)) unknown(key)
  const info = readMetadata(raw, (path) => (AUTHOR_KEY.test(path) ? unknown : invalid)(path))
  return modelInfo(info)
}

/** The model's `info` as it is written: field order, no empty value; undefined when empty. */
export const modelInfo = (info: Metadata | undefined): Metadata | undefined =>
  isEmptyMetadata(info) ? undefined : cleanMetadata(info!)

/**
 * The SVG text and its Info for an import: the Dublin Core read taken out of the text (its
 * info is the project's now; the rest of its `<metadata>` stays, takeWorkDublinCore), the
 * text as it was when there is none.
 */
export function takeDublinCore(text: string): { text: string; info?: Metadata } {
  const document = new DOMParser().parseFromString(trustedHtml(text), 'image/svg+xml')
  if (document.querySelector('parsererror')) return { text }
  const { info, work } = readDublinCore(document.documentElement)
  if (!work) return { text, ...(info ? { info } : {}) }
  takeWorkDublinCore(work)
  return {
    text: new XMLSerializer().serializeToString(document),
    ...(info ? { info } : {}),
  }
}
