// SPDX-License-Identifier: Apache-2.0
// stylepick's style brief behind the one adapter (docs/spec/agent-editors.md, Visual styles
// and the AI; stylepick.md §8): the only module that knows where a brief comes from. Briefs
// are static files in buckets, `<hash>/brief/<lang>/<NN>.json` holding `{ [styleId]: text }`,
// in the same data folder as the style files (stylepick-data.ts). The editors' AI (through
// the picker service) and `gladoffice guide style` read briefs here.
import type { StyleChoice } from '@gladoffice/artboard/style-picker'
import { briefPath, styleBrief } from '@gladoffice/stylepick/picker'
import type { ReadData } from './stylepick-data'

/** one brief bucket: style id → brief text */
export type BriefFile = Record<string, string>

export { briefPath }

/** a style's brief for a user of `lang` (any language); tuned items do not change it */
export type StyleBriefs = (style: StyleChoice, lang: string) => Promise<string>

/**
 * The briefs over `read` (stylepick's static data folder), each bucket read once (a failed
 * read is tried again next time); rejects when a brief is missing.
 */
export function createBriefs(read: ReadData): StyleBriefs {
  const files = new Map<string, Promise<BriefFile>>()
  const get = (path: string) => {
    let pending = files.get(path)
    if (!pending) {
      pending = read(path) as Promise<BriefFile>
      files.set(path, pending)
      pending.catch(() => files.delete(path))
    }
    return pending
  }
  return async (style, lang) => {
    const path = briefPath(style.id, lang)
    const text = styleBrief(await get(path), style.id, lang)
    if (!text) throw new Error(`${path}: no brief for ${style.id}`)
    return text
  }
}
