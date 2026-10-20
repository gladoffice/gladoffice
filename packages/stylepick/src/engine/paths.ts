// SPDX-License-Identifier: Apache-2.0
/** Where the static option data lives, under its content hash (docs/spec/stylepick.md 5.8.11). */
import type { Item } from '../items/types'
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
