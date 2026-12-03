// SPDX-License-Identifier: Apache-2.0
/** Where the static option data lives, under its content hash (docs/spec/stylepick.md 5.8.11). */
import type { Item } from '../items/types'
import { fnv1a } from '../hash'
import { DATA_HASH } from './data-hash'

export { DATA_HASH }

/** An option file: `option/<item>/<id>.json`. */
export interface OptionFile {
  id: string
  values: unknown
}

/** `<hash>/option/<item>/<id>.json`: one option (':' becomes '~' in the file name). */
export const optionPath = (item: Item, id: string) =>
  `${DATA_HASH}/option/${item}/${id.replace(/:/g, '~')}.json`

/** `<hash>/never.json`: `{ [styleId]: StyleNever }`, the styles with a never list (4.5). */
export const neverPath = `${DATA_HASH}/never.json`

/** the style buckets' count: `style/<NN>.json` */
const STYLE_BUCKETS = 64

/**
 * `<hash>/style/<NN>.json`: `{ [styleId]: { [item]: optionId } }`, each style's own option of
 * every item (its defaults), for Start blank (5.8.13) and the never check (4.5), bucketed as
 * the briefs are.
 */
export const stylePath = (id: string) =>
  `${DATA_HASH}/style/${String(fnv1a(id) % STYLE_BUCKETS).padStart(2, '0')}.json`
