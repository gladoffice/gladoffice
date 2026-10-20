// SPDX-License-Identifier: Apache-2.0
/** zh-TW is generated from zh with the repository's converter (tools/zh-tw.mjs, OpenCC s2twp). */
import { toTraditional as convert } from '../../../../tools/zh-tw.mjs'

export const toTraditional = (text: string): string => (convert as (t: string) => string)(text)
