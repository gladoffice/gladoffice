// SPDX-License-Identifier: Apache-2.0
import { decodeEntities } from '../parse-xml-text'

/** The alternative text of a run-level picture; null when its fragment has nowhere to hold one (VML). */
export function runPictureAltOf(xml: string): string | null {
  const docPr = /<wp:docPr\b[^>]*>/.exec(xml)?.[0]
  if (!docPr) return null
  const descr = /\bdescr\s*=\s*(?:"([^"]*)"|'([^']*)')/.exec(docPr)
  return decodeEntities(descr?.[1] ?? descr?.[2] ?? '')
}
