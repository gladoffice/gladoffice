// SPDX-License-Identifier: Apache-2.0
// Where a chart's series stand in its workbook. Docs' save takes this without the engine.
import { unescapeXml } from '../notes'
import { colNumber, type Place } from './chart-cells'

/** A row or column of cells: `n` of them from `c`, `r`, downwards or to the right */
export interface Range extends Place {
  n: number
  down: boolean
}

// never a self-closing one: an error bar has a c:val of its own
const inner = (xml: string, tag: string) =>
  new RegExp(`<(${tag})(?:\\s[^>/]*)?>([\\s\\S]*?)</\\1>`).exec(xml)?.[2]

const REFERENCE =
  /^(?:'((?:[^']|'')+)'|([^'!,()[\]]+))!\$?([A-Z]{1,3})\$?(\d+)(?::\$?([A-Z]{1,3})\$?(\d+))?$/

/** The cells `xml` refers to, when they are one row or column of one sheet. */
export function rangeOf(xml: string | undefined, name?: Range): Range | undefined {
  const formula = /<cx?:f\b[^>]*>([^<]*)</.exec(xml ?? '')?.[1]
  const m = REFERENCE.exec(unescapeXml(formula ?? '').trim())
  if (!m) return undefined
  const [c, r] = [colNumber(m[3]!), Number(m[4])]
  const [c2, r2] = m[5] ? [colNumber(m[5]), Number(m[6])] : [c, r]
  if ((c2 !== c && r2 !== r) || c2 < c || r2 < r) return undefined
  // one cell alone runs away from the name beside it
  const down = c2 === c && !(r2 === r && name?.r === r)
  return {
    sheet: m[1]?.replace(/''/g, "'") ?? m[2]!,
    c,
    r,
    n: down ? r2 - r + 1 : c2 - c + 1,
    down,
  }
}

export const placeAt = ({ sheet, c, r, down }: Range, i: number): Place => ({
  sheet,
  c: down ? c : c + i,
  r: down ? r + i : r,
})

export const isExtended = (xml: string) => /<cx:chartSpace\b/.test(xml)

/** The elements of each series, in the order of the part */
export function seriesXml(xml: string) {
  if (isExtended(xml))
    return [...xml.matchAll(/<cx:series\b[^>]*>[\s\S]*?<\/cx:series>/g)]
      .map(([ser]) => ser)
      .filter((ser) => !/^<cx:series\b[^>]*"paretoLine"/.test(ser))
      .map((ser) => {
        const id = /<cx:dataId\b[^>]*\bval="(\d+)"/.exec(ser)?.[1] ?? '0'
        const data = inner(xml.slice(xml.search(`<cx:data id="${id}"`)), 'cx:data') ?? ''
        return {
          name: inner(ser, 'cx:txData'),
          categories: inner(data, 'cx:strDim'),
          values: [inner(data, 'cx:numDim') ?? ''],
        }
      })
  return [...xml.matchAll(/<c:ser>[\s\S]*?<\/c:ser>/g)].map(([ser]) => {
    const sizes = inner(ser, 'c:bubbleSize')
    return {
      // a data label has a c:tx too: the series' own stands before anything else
      name: /^<c:ser>\s*(?:<c:(?:idx|order)\b[^>]*>\s*)*<c:tx>([\s\S]*?)<\/c:tx>/.exec(ser)?.[1],
      categories: inner(ser, 'c:cat|c:xVal'),
      values: [inner(ser, 'c:val|c:yVal') ?? '', ...(sizes ? [sizes] : [])],
    }
  })
}
