// SPDX-License-Identifier: Apache-2.0
// A1 addresses: column letters and numbers, cell addresses, ranges of rows.

import { colNumber } from '@gladoffice/ooxml-repair/formula-shift'

export { colLetters, colNumber } from '@gladoffice/ooxml-repair/formula-shift'

const ADDR = /^([A-Z]{1,3})(\d+)$/

/** `B12` -> [2, 12]; undefined when it is not a cell address */
export function splitAddr(a: string): [number, number] | undefined {
  const m = ADDR.exec(a)
  return m ? [colNumber(m[1]!), Number(m[2])] : undefined
}

/** Rows as A1 row ranges: [7, 8, 10] -> `7:8`, `10:10` */
export function rowRanges(rows: number[]): string[] {
  const s = [...new Set(rows)].sort((a, b) => a - b)
  const out: string[] = []
  for (let i = 0; i < s.length;) {
    let j = i
    while (j + 1 < s.length && s[j + 1] === s[j]! + 1) j++
    out.push(`${s[i]}:${s[j]}`)
    i = j + 1
  }
  return out
}

/** A sheet name as a formula writes it: quoted when it is not a plain name. */
export const quoteSheet = (name: string): string =>
  /^[A-Za-z_\u0080-\uffff][A-Za-z0-9_.\u0080-\uffff]*$/.test(name) &&
  !/^[A-Za-z]{1,3}\d+$/.test(name)
    ? name
    : `'${name.replace(/'/g, "''")}'`
