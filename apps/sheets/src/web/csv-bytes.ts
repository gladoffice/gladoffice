// SPDX-License-Identifier: Apache-2.0
import { encodeText } from '@gladoffice/platform/text'

/** Export CSV's and TSV's bytes: with the byte-order mark Excel reads UTF-8 by. */
export const csvBytes = (content: string): Uint8Array => encodeText(content, 'utf-8', true)
