// SPDX-License-Identifier: Apache-2.0
// The conditional formats of a save (docs/spec/editors/spreadsheet.md, Rules of the file): a rule
// of the file goes only when the grid showed it and no longer has it as it was. This runs before
// rows and columns move, while the rules still have the places the reader gave them.
import { setAttribute, strictTagAttributes } from '@gladoffice/ooxml-repair/opc'
import { CfEditError, linkedMessage, removeX14CfTwins, type CfWireRule } from '../gateway/xlsx-cf'
import type { SheetCfState } from '../gateway/xlsx-gateway'
import { areasOf } from './move-references'

// an open tag read quote by quote, so a '>' inside an attribute value never ends it
const TAG_BODY = String.raw`(?:[^>"']|"[^"]*"|'[^']*')*`
const OPEN_TAG = new RegExp(`^<${TAG_BODY}>`)
const elementsNamed = (tag: string) =>
  new RegExp(`<${tag}\\b${TAG_BODY}/>|<${tag}\\b${TAG_BODY}>[\\s\\S]*?</${tag}>`, 'g')

interface FileRule {
  readonly own: number
  readonly type: string | undefined
  readonly text: string
  /** empty for one the reader does not count */
  readonly sqref: string
}
type NewRule = { readonly own: number | undefined; readonly made: CfWireRule }

const isLinked = ({ text }: FileRule) => /<extLst\b/.test(text)
const attribute = (element: string, name: string) =>
  strictTagAttributes(OPEN_TAG.exec(element)?.[0] ?? '')?.get(name)

/** Every cfRule through `edit`, and those of the extension list by their open tags. */
function editRules(xml: string, edit: (rule: string, sqref: string) => string): string {
  return xml
    .replace(elementsNamed('conditionalFormatting'), (block) => {
      const sqref = attribute(block, 'sqref') ?? ''
      const counted = areasOf(sqref).length > 0 ? sqref : ''
      const next = block.replace(elementsNamed('cfRule'), (rule) => edit(rule, counted))
      return next === block || next.includes('<cfRule') ? next : ''
    })
    .replace(/<x14:cfRule\b[^>]*\spriority="[^>]*>/g, (tag) => edit(tag, ''))
}

/** Takes the rules that go out of a sheet; the state keeps those still to be written. */
export function keepFileFormats(state: SheetCfState, sheets: Map<string, string>): SheetCfState {
  const { sheetName, rules, shown } = state
  const xml = sheets.get(sheetName)
  if (state.append || xml === undefined) return state
  const all: FileRule[] = []
  editRules(xml, (text, sqref) => {
    const own = Number(attribute(text, 'priority') ?? 0)
    all.push({ own, type: attribute(text, 'type'), text, sqref })
    return text
  })
  const file = all.filter(({ sqref }) => sqref !== '')
  // counted otherwise than by the reader, nobody knows which rule is which, and all stay
  const known = !shown?.some(
    ({ n, type, priority }) => file[n]?.type !== type || file[n].own !== priority,
  )
  const at = (n = -1) => (known ? file[n] : undefined)
  const same = new Set(rules.filter((rule) => rule.same).map((rule) => at(rule.file)))
  const seen = shown ? file.filter((_, n) => shown.some((rule) => rule.n === n)) : file
  const gone = new Set(known ? seen.filter((rule) => !same.has(rule)) : [])

  // the grid's order, which the person may have changed; what it does not show by its own number
  const order = rules.flatMap((made): (FileRule | NewRule)[] => {
    const old = at(made.file)
    if (made.same) return old ? [old] : []
    if (old && isLinked(old)) throw new CfEditError(linkedMessage(old.text))
    return [{ own: old?.own, made }]
  })
  for (const rule of all) {
    if (gone.has(rule) || order.includes(rule)) continue
    const next = order.findIndex(({ own }) => own !== undefined && own > rule.own)
    order.splice(next < 0 ? order.length : next, 0, rule)
  }
  const numbered = order.every(
    (rule, index) => 'text' in rule && rule.own >= (order[index - 1]?.own ?? 0),
  )
  let place = 0
  const kept = editRules(xml, (text) => {
    const rule = all[place++]!
    if (gone.has(rule)) return ''
    const open = OPEN_TAG.exec(text)![0]
    const priority = String(order.indexOf(rule) + 1)
    return numbered ? text : setAttribute(open, 'priority', priority) + text.slice(open.length)
  })
  sheets.set(sheetName, removeX14CfTwins(kept, [...gone].filter(isLinked)))
  const written = order.flatMap((rule, index) =>
    'made' in rule ? [{ ...rule.made, priority: index + 1 }] : [],
  )
  return { ...state, rules: written }
}
