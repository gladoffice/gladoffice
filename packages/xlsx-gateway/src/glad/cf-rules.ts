// SPDX-License-Identifier: Apache-2.0
// The conditional formats src/gateway/xlsx-cf.ts writes for ours: only the rules the file does not
// have as they are now, beside its own (file-formats.ts keeps those).
import { parseRange } from '../domain/cell-address'
import { areasOverlap } from '../domain/pivot-layout'
import {
  CF_BLOCK_RE,
  removeX14CfTwins,
  serializeRule,
  type CfCellArea,
  type CfWireRule,
  type DxfSink,
} from '../gateway/xlsx-cf'
import { listBars, newBar, type BarChange } from './data-bar'
import { placeElement } from './sheet-children'

/** A rule of the file that stays as the file has it, but for the ranges and the settings of a data
 *  bar that are given. */
export interface CfKeptRule {
  readonly file: number
  readonly same: true
  readonly ranges?: readonly CfCellArea[] | undefined
  readonly bar?: BarChange | undefined
}

export interface ShownCfRules {
  /** the rules of the file the grid shows, by their place there; without it, all of them */
  readonly shown?: readonly { n: number; type: string; priority: number }[]
  /** append mode: the existing rules touching these areas go away */
  readonly remove?: readonly CfCellArea[]
}

/** Adds the rules after the sheet's own, with a free priority where they bring none. Sections that
 *  touch an area of `remove` go away first, with all their ranges. */
export function applyCfRules(
  worksheetXml: string,
  rules: readonly CfWireRule[],
  dxfs: DxfSink,
  remove: readonly CfCellArea[] = [],
): string {
  const xml = remove.length > 0 ? removeCfSections(worksheetXml, remove) : worksheetXml
  if (rules.length === 0) return xml
  let priority = 0
  for (const match of xml.matchAll(/<(?:\w+:)?cfRule\b[^>]*?\spriority="(\d+)"/g)) {
    const seen = Number(match[1])
    if (seen > priority) priority = seen
  }
  const nextPriority = (): number => {
    priority += 1
    return priority
  }
  let bars = ''
  const body = rules
    .map((rule) => {
      const { dxfId, priority: own = nextPriority() } = rule
      const text = serializeRule(rule, own, dxfId === undefined ? dxfs : { internDxf: () => dxfId })
      if (rule.rule.type !== 'dataBar') return text
      const { base, listed } = newBar(rule, text)
      bars += listed
      return base
    })
    .join('')
  let end = -1
  for (const block of xml.matchAll(CF_BLOCK_RE)) end = block.index + block[0].length
  const written = end === -1 ? placeElement(xml, body) : xml.slice(0, end) + body + xml.slice(end)
  return listBars(written, bars)
}

const X14_SQREF =
  /<x14:conditionalFormatting\b(?:(?!<\/x14:conditionalFormatting>)[\s\S])*?<xm:sqref>([^<]*)<\/xm:sqref>/g

function removeCfSections(xml: string, remove: readonly CfCellArea[]): string {
  const touched = (sqref: string) =>
    sqref
      .split(/\s+/)
      .filter(Boolean)
      .some((part) => {
        const area = sqrefArea(part)
        return area !== null && remove.some((other) => areasOverlap(area, other))
      })
  // a rule may be in the extension list alone: Excel's 3Stars, or one that reads another sheet
  const gone = [...xml.matchAll(X14_SQREF)]
    .map(([, sqref]) => ({ sqref: sqref!, text: '' }))
    .filter(({ sqref }) => touched(sqref))
  const left = xml.replace(CF_BLOCK_RE, (block) => {
    const sqref = /\bsqref="([^"]*)"/.exec(block)?.[1] ?? ''
    if (!touched(sqref)) return block
    if (/<extLst\b/.test(block)) gone.push({ sqref, text: block })
    return ''
  })
  return removeX14CfTwins(left, gone)
}

/** null for the forms parseRange does not read (whole rows or columns): such a section stays. */
function sqrefArea(part: string): CfCellArea | null {
  try {
    return parseRange(part)
  } catch {
    return null
  }
}
