// SPDX-License-Identifier: Apache-2.0
// The conditional formats src/gateway/xlsx-cf.ts writes for ours: only the rules the file does not
// have as they are now, beside its own (file-formats.ts keeps those).
import { randomUUID } from '#node'
import { parseRange } from '../domain/cell-address'
import { areasOverlap } from '../domain/pivot-layout'
import {
  CF_BLOCK_RE,
  X14_CF_EXT_URI,
  requireColor,
  removeX14CfTwins,
  serializeRule,
  type CfCellArea,
  type CfWireRule,
  type DxfSink,
} from '../gateway/xlsx-cf'
import { insertRootExt } from '../gateway/xlsx-root-tail'
import { areaText } from './move-references'
import { placeElement } from './sheet-children'

/** A rule of the file that stays as the file has it, but for its ranges when they are given. */
export interface CfKeptRule {
  readonly file: number
  readonly same: true
  readonly ranges?: readonly CfCellArea[] | undefined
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
  let bars = ''
  const body = rules
    .map((rule) => {
      const { dxfId, priority: own = ++priority } = rule
      const base = serializeRule(rule, own, dxfId === undefined ? dxfs : { internDxf: () => dxfId })
      if (rule.rule.type !== 'dataBar') return base
      const id = `{${randomUUID().toUpperCase()}}`
      bars += barExtension(rule, base, id)
      const link = `<extLst><ext uri="{B025F937-C7B1-47D3-B67F-A62EFF666E3E}" xmlns:x14="${X14}"><x14:id>${id}</x14:id></ext></extLst>`
      return base.replace('</cfRule>', link + '</cfRule>')
    })
    .join('')
  let end = -1
  for (const block of xml.matchAll(CF_BLOCK_RE)) end = block.index + block[0].length
  const written = end !== -1 ? xml.slice(0, end) + body + xml.slice(end) : placeElement(xml, body)
  if (!bars) return written
  const close = '</x14:conditionalFormattings>'
  if (written.includes(close)) return written.replace(close, () => bars + close)
  const ext = `<ext uri="${X14_CF_EXT_URI}" xmlns:x14="${X14}"><x14:conditionalFormattings>${bars}${close}</ext>`
  return insertRootExt(written, 'worksheet', ext)!
}

const X14 = 'http://schemas.microsoft.com/office/spreadsheetml/2009/9/main'

function barExtension({ rule, ranges }: CfWireRule, base: string, id: string) {
  const { nativeColor, isGradient } = rule.config as { nativeColor: string; isGradient: boolean }
  const negative = requireColor(nativeColor, 'negative bar').slice(1)
  // The same limits go in child elements in x14, attributes in the base rule.
  const limits = [...base.matchAll(/<cfvo type="(\w+)"(?: val="([^"]*)")?\/>/g)]
    .map(([, type, value]) =>
      value === undefined
        ? `<x14:cfvo type="${type}"/>`
        : `<x14:cfvo type="${type}"><xm:f>${value}</xm:f></x14:cfvo>`,
    )
    .join('')
  return (
    '<x14:conditionalFormatting xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main">' +
    `<x14:cfRule type="dataBar" id="${id}">` +
    `<x14:dataBar minLength="0" maxLength="100" gradient="${isGradient ? 1 : 0}" negativeBarColorSameAsPositive="0">` +
    limits +
    `<x14:negativeFillColor rgb="FF${negative}"/><x14:axisColor rgb="FF000000"/>` +
    `</x14:dataBar></x14:cfRule><xm:sqref>${ranges.map(areaText).join(' ')}</xm:sqref></x14:conditionalFormatting>`
  )
}

function removeCfSections(xml: string, remove: readonly CfCellArea[]): string {
  const gone: { sqref: string; text: string }[] = []
  const left = xml.replace(CF_BLOCK_RE, (block) => {
    const sqref = /\bsqref="([^"]*)"/.exec(block)?.[1] ?? ''
    const touched = sqref
      .split(/\s+/)
      .filter(Boolean)
      .some((part) => {
        const area = sqrefArea(part)
        return area !== null && remove.some((other) => areasOverlap(area, other))
      })
    if (!touched) return block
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
