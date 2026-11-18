// SPDX-License-Identifier: Apache-2.0
/**
 * The two G2Ps bound to their data (docs/spec/tts.md, 2-4), read once per worker or process
 * through `read` (a file of the speech files' folder by name): `zh/dict.txt`,
 * `zh/phrases.txt`, `zh/chars.txt` (tools/tts/zh/build.mjs) and `en/lexicon.txt`
 * (tools/tts/en/build.mjs). The one place where the G2P modules are joined to the runtime.
 */
import type { G2P } from '.'
import { enG2P, loadEnData } from './en'
import { loadZhData, zhG2P } from './zh'

/** the G2P data files in the speech files' folder */
export const G2P_FILES = ['zh/dict.txt', 'zh/phrases.txt', 'zh/chars.txt', 'en/lexicon.txt']

export async function loadG2P(read: (name: string) => Promise<Uint8Array>): Promise<G2P> {
  const [dict, phrases, chars, lexicon] = await Promise.all(G2P_FILES.map(read))
  const zh = loadZhData({ dict: dict!, phrases: phrases!, chars: chars! })
  const en = loadEnData({ 'lexicon.txt': lexicon! })
  return { zh: (text, english) => zhG2P(text, zh, english), en: (text) => enG2P(text, en) }
}
