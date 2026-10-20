// SPDX-License-Identifier: Apache-2.0
/** Where the static style data lives, under its content hash (docs/spec/stylepick.md 5.8.11). */
import type { Item } from '../items/types'
import { DATA_HASH } from './data-hash'

export { DATA_HASH }

/** `<hash>/style/<id>.json`: a style's default values. */
export const stylePath = (id: string) => `${DATA_HASH}/style/${id}.json`

/** `<hash>/option/<item>/<id>.json`: one option (':' becomes '~' in the file name). */
export const optionPath = (item: Item, id: string) =>
  `${DATA_HASH}/option/${item}/${id.replace(/:/g, '~')}.json`
