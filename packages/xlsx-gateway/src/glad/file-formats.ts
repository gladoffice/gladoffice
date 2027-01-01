// SPDX-License-Identifier: Apache-2.0
// The conditional formats of a save (docs/spec/editors/spreadsheet.md, Rules of the file): a rule
// of the file goes only when the grid showed it and no longer has it as it was. This runs before
// rows and columns move, while the rules still have the places the reader gave them.
import { setAttribute, strictTagAttributes } from '@gladoffice/ooxml-repair/opc'
import { removeX14CfTwins, type CfWireRule, type DxfSink } from '../gateway/xlsx-cf'
import type { SheetCfState } from '../gateway/xlsx-gateway'
import { applyCfRules } from './cf-rules'
import { changeBars, type BarChange } from './data-bar'
import { linkedIds } from './linked-ids'
import { areaText } from './move-references'
import { resizeFormats } from './move-sheet'

// an open tag read quote by quote, so a '>' inside an attribute value never ends it
const TAG_BODY = String.raw`(?:[^>"']|"[^"]*"|'[^']*')*`
const OPEN_TAG = new RegExp(`^<${TAG_BODY}>`)
const elementsNamed = (tag: string) =>
  new RegExp(`<${tag}\\b${TAG_BODY}/>|<${tag}\\b${TAG_BODY}>[\\s\\S]*?</${tag}>`, 'g')

interface FileRule {
  readonly own: number
  readonly place: number
  readonly type: string | undefined
  readonly text: string
  /** empty for one the reader does not count */
  readonly sqref: string
}
type NewRule = { readonly own: number | undefined; readonly made: CfWireRule }

/** Equal numbers go by their place. */
const isAfter = (one: FileRule, other: FileRule) =>
  one.own > other.own || (one.own === other.own && one.place > other.place)
const attribute = (element: string, name: string) =>
  strictTagAttributes(OPEN_TAG.exec(element)?.[0] ?? '')?.get(name)

/** Every cfRule through `edit`, and those of the extension list by their open tags. */
function editRules(xml: string, edit: (rule: string, sqref: string) => string): string {
  // the reader passes over whole columns and rows
  const counted = (sqref = '') => (/[A-Z]\$?\d/i.test(sqref) ? sqref : '')
  const named = new Set((xml.match(elementsNamed('cfRule')) ?? []).flatMap(linkedIds))
  return xml
    .replace(elementsNamed('conditionalFormatting'), (block) => {
      const sqref = counted(attribute(block, 'sqref'))
      const next = block.replace(elementsNamed('cfRule'), (rule) => edit(rule, sqref))
      return next === block || next.includes('<cfRule') ? next : ''
    })
    .replace(elementsNamed('x14:conditionalFormatting'), (block) => {
      const sqref = counted(/<xm:sqref\b[^>]*>([^<]*)</.exec(block)?.[1])
      return block.replace(/<x14:cfRule\b[^>]*\spriority="[^>]*>/g, (tag) => {
        const id = attribute(tag, 'id')?.trim()
        // the part of a rule that is counted above
        return edit(tag, id === undefined || named.has(id) ? '' : sqref)
      })
    })
}

/** In the extension list, where only the open tag is read. */
const isListed = ({ text }: FileRule) => text.startsWith('<x14:')

/** What takes a rule out of the extension list: the id of its part there, or its own. A rule without
 *  one takes nothing: by its range, those of others would go too. */
const inExtension = (rule: FileRule) =>
  isListed(rule)
    ? [{ ...rule, text: `<x14:id>${attribute(rule.text, 'id')}</x14:id>` }]
    : linkedIds(rule.text).length > 0
      ? [rule]
      : []

/** Takes the rules that go out of a sheet, and numbers those that stay and those that come. What it
 *  returns writes the rest once the cells have moved. */
export function keepFileFormats(
  { sheetName, rules, shown, append, remove }: SheetCfState,
  sheets: Map<string, string>,
): (xml: string, dxfs: DxfSink) => string {
  const xml = sheets.get(sheetName)
  if (xml === undefined || (append && rules.length === 0))
    return (moved, dxfs) => applyCfRules(moved, [], dxfs, remove)
  const all: FileRule[] = []
  editRules(xml, (text, sqref) => {
    const own = Number(attribute(text, 'priority') ?? 0)
    all.push({ own, place: all.length, type: attribute(text, 'type'), text, sqref })
    return text
  })
  const file = all.filter(({ sqref }) => sqref !== '')
  // counted otherwise than by the reader, nobody knows which rule is which, and all stay
  const known = !shown?.some(
    ({ n, type, priority }) => file[n]?.type !== type || file[n].own !== priority,
  )
  const at = (n = -1) => (known ? file[n] : undefined)
  const same = new Set(rules.filter((rule) => rule.same).map((rule) => at(rule.file)))
  // who names none never read those of the extension list alone
  const seen = file.filter((rule, n) =>
    shown ? shown.some((each) => each.n === n) : !isListed(rule),
  )
  const gone = new Set(known && !append ? seen.filter((rule) => !same.has(rule)) : [])

  // the grid's order, which the person may have changed; what it does not show by its own number
  const order = rules.flatMap((made): (FileRule | NewRule)[] => {
    const old = at(made.file)
    if (made.same) return old ? [old] : []
    return [{ own: old?.own, made }]
  })
  for (const rule of all) {
    if (gone.has(rule) || order.includes(rule)) continue
    const next = order.findIndex((each) =>
      'text' in each ? isAfter(each, rule) : each.own !== undefined && each.own > rule.own,
    )
    order.splice(next < 0 ? order.length : next, 0, rule)
  }
  const wider = rules.flatMap((made) => {
    const rule = at(made.file)
    if (!made.same || !made.ranges || !rule) return []
    return [{ rule, to: made.ranges.map(areaText).join(' '), bar: made.bar }]
  })
  // a wider one is found by its number, so that has to be its own
  const numbered =
    wider.length === 0 &&
    order.every(
      (rule, at) => 'text' in rule && (at === 0 || isAfter(rule, order[at - 1] as FileRule)),
    )
  let place = 0
  const kept = editRules(xml, (text) => {
    const rule = all[place++]!
    // one of the extension list goes whole, below
    if (gone.has(rule)) return isListed(rule) ? text : ''
    const open = OPEN_TAG.exec(text)![0]
    const priority = String(order.indexOf(rule) + 1)
    return numbered ? text : setAttribute(open, 'priority', priority) + text.slice(open.length)
  })
  sheets.set(sheetName, removeX14CfTwins(kept, [...gone].flatMap(inExtension)))
  const resized = new Map<number, { to: string; priority: number }[]>()
  const bars = new Map<number, BarChange>()
  for (const part of wider) {
    const first = order.indexOf(part.rule) + 1
    const parts = resized.get(first) ?? []
    const priority = order.indexOf(part.rule, parts.at(-1)?.priority) + 1
    parts.push({ to: part.to, priority })
    if (part.bar) bars.set(priority, part.bar)
    resized.set(first, parts)
  }
  const made = order.flatMap((rule, index) =>
    'made' in rule ? [{ ...rule.made, priority: index + 1 }] : [],
  )
  return (moved, dxfs) =>
    applyCfRules(changeBars(resizeFormats(moved, resized), bars), made, dxfs, remove)
}
