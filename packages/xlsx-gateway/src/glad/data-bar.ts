// SPDX-License-Identifier: Apache-2.0
// A data bar is one rule in two elements that share an id: the cfRule every program reads, and its
// part in the extension list with what the 2006 format cannot say. Both are written here
// (docs/spec/editors/spreadsheet.md, Rules of the file).
import { randomUUID } from '#node'
import { setAttribute } from '@gladoffice/ooxml-repair/opc'
import { serializeRule, X14_CF_EXT_URI, type CfWireRule } from '../gateway/xlsx-cf'
import { insertRootExt } from '../gateway/xlsx-root-tail'
import { linkedIds } from './linked-ids'
import { areaText } from './move-references'

export type BarSetting =
  'min' | 'max' | 'positiveColor' | 'nativeColor' | 'isGradient' | 'isShowValue'
/** What a person changed of a data bar of the file; the rest stays as the file has it. */
export interface BarChange {
  readonly rule: Record<string, unknown>
  readonly changed: BarSetting[]
}

const X14 = 'http://schemas.microsoft.com/office/spreadsheetml/2009/9/main'
const LIST_END = '</x14:conditionalFormattings>'
/** LibreOffice closes empty elements with a tag of their own. */
const element = (name: string) =>
  new RegExp(`<((?:x14:)?${name})\\b[^>]*?(?:/>|>[\\s\\S]*?</\\1>)`, 'g')
const LIMIT = element('cfvo')
const NO_DXF = { internDxf: () => 0 }

const inBase = (rule: Record<string, unknown>) =>
  serializeRule(
    {
      ranges: [{ startRow: 0, endRow: 0, startColumn: 0, endColumn: 0 }],
      stopIfTrue: false,
      rule,
    },
    1,
    NO_DXF,
  )

/** `xml`, one half of a bar, with the changed settings of `rule`, which `base` has as a cfRule. */
function withSettings(xml: string, { rule, changed }: BarChange, base = inBase(rule)): string {
  const config = rule.config as Record<string, unknown>
  const listed = xml.includes('<x14:dataBar')
  const color = (text: string) => /<color [^>]*>/.exec(text)![0]
  const limits = base.match(LIMIT)!.map((limit) => {
    if (!listed) return limit
    const [, type, value] = /type="(\w+)"(?: val="([^"]*)")?/.exec(limit)!
    if (value === undefined) return `<x14:cfvo type="${type}"/>`
    return `<x14:cfvo type="${type}"><xm:f>${value}</xm:f></x14:cfvo>`
  })
  let at = 0
  let next = xml.replace(LIMIT, (limit) => {
    const side = at++
    return changed.includes(side === 0 ? 'min' : 'max') ? limits[side]! : limit
  })
  const set = (name: string, on: boolean) =>
    (next = next.replace(/<(?:x14:)?dataBar\b[^>]*>/, (tag) =>
      setAttribute(tag, name, on ? '1' : '0'),
    ))
  if (changed.includes('isShowValue')) set('showValue', rule.isShowValue !== false)
  if (listed && changed.includes('isGradient')) set('gradient', config.isGradient === true)
  const repainted = changed.includes('positiveColor')
  if (!listed) return repainted ? next.replace(element('color'), () => color(base)) : next
  // without a colour of its own the negative one would change with the positive
  const follows = repainted && !next.includes('<x14:negativeFillColor')
  if (!changed.includes('nativeColor') && !follows) return next
  set('negativeBarColorSameAsPositive', false)
  const negative = color(
    inBase({ ...rule, config: { ...config, positiveColor: config.nativeColor } }),
  ).replace('color', 'x14:negativeFillColor')
  return next
    .replace(element('negativeFillColor'), '')
    .replace(
      /<x14:(?:negativeBorderColor|axisColor)\b|<\/x14:dataBar>/,
      (after) => negative + after,
    )
}

/** The rule of a new bar with its link, and its part for the extension list. */
export function newBar({ rule, ranges }: CfWireRule, base: string) {
  const id = `{${randomUUID().toUpperCase()}}`
  const link = `<extLst><ext uri="{B025F937-C7B1-47D3-B67F-A62EFF666E3E}" xmlns:x14="${X14}"><x14:id>${id}</x14:id></ext></extLst>`
  const bar = withSettings(
    '<x14:dataBar minLength="0" maxLength="100"><x14:cfvo/><x14:cfvo/><x14:axisColor rgb="FF000000"/></x14:dataBar>',
    { rule, changed: ['min', 'max', 'nativeColor', 'isGradient', 'isShowValue'] },
    base,
  )
  return {
    base: base.replace('</cfRule>', () => link + '</cfRule>'),
    listed:
      '<x14:conditionalFormatting xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main">' +
      `<x14:cfRule type="dataBar" id="${id}">${bar}</x14:cfRule>` +
      `<xm:sqref>${ranges.map(areaText).join(' ')}</xm:sqref></x14:conditionalFormatting>`,
  }
}

export function listBars(xml: string, bars: string): string {
  if (!bars) return xml
  if (xml.includes(LIST_END)) return xml.replace(LIST_END, () => bars + LIST_END)
  const list = `<x14:conditionalFormattings>${bars}${LIST_END}`
  return insertRootExt(
    xml,
    'worksheet',
    `<ext uri="${X14_CF_EXT_URI}" xmlns:x14="${X14}">${list}</ext>`,
  )!
}

/** Changes bars of the file, by the priority of the rule, in both halves. */
export function changeBars(xml: string, bars: ReadonlyMap<number, BarChange>): string {
  if (bars.size === 0) return xml
  const linked = new Map<string, BarChange>()
  return xml
    .replace(
      /<cfRule\b[^>]*\spriority="(\d+)"[^>]*(?<!\/)>[\s\S]*?<\/cfRule>/g,
      (rule, priority) => {
        const change = bars.get(Number(priority))
        if (!change) return rule
        for (const id of linkedIds(rule)) linked.set(id, change)
        return withSettings(rule, change)
      },
    )
    .replace(/<x14:cfRule\b[^>]*\sid="([^"]*)"[^>]*(?<!\/)>[\s\S]*?<\/x14:cfRule>/g, (rule, id) => {
      const change = linked.get(id.trim())
      return change ? withSettings(rule, change) : rule
    })
}
