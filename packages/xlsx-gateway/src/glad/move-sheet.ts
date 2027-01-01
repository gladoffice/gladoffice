// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// Everything of a worksheet part that holds a cell position beside its cells, after cells moved
// (docs/spec/editors/spreadsheet.md, What moves with rows and columns): one walk over the text
// around sheetData, one line of a table per element, and the shared shifter for every position.
import { formatAddress, parseAddress, parseRange } from '../domain/cell-address'
import {
  escapeElementText,
  scanElements,
  type ScannedElement,
  setAttribute,
  spliceSpans,
  strictTagAttributes,
} from '@gladoffice/ooxml-repair/opc'
import { applyRowVisibilityState } from '../gateway/xlsx-filter'
import { StructuralShiftError } from '../gateway/xlsx-structure'
import {
  areasOf,
  copiedRule,
  qualified,
  needsSheetReference,
  cellMover,
  moveFormula,
  moveLocation,
  moveRange,
  moveRanges,
  moveRule,
  offsetInRule,
  ownCell,
  type Area,
  type Move,
  type Rule,
} from './move-references'
import { sameSheetName } from './sheet-references'
import { listBars } from './data-bar'
import { LINKED_ID } from './linked-ids'
import { reconcileX14DataValidations } from '../gateway/xlsx-dv'
import { placeSheetChild, sheetChildren } from './sheet-children'
import { moveOf, moveExactRanges, type CellMoveOp } from './sheet-positions'

type MoveRef = (ref: string, sheet: string, move: Move) => string | null

/** A merge torn by dragged rows, or with one cell left, is none. */
const moveMerge: MoveRef = (ref, sheet, move) => {
  const moved = moveExactRanges(ref, sheet, move)
  return moved === ref || /^(?!([A-Z]+\d+):\1$)\w+:\w+$/.test(moved ?? '') ? moved : null
}

/** The link of one cell goes with it in a sort too, as on the screen. */
const moveLink: MoveRef = (ref, sheet, move) => {
  if (move.kind !== 'sort' || ref.includes(':')) return moveRange(ref, sheet, move)
  const { row, column } = parseAddress(ref)
  const to = cellMover(sheet, move)(row, column)!
  return formatAddress(to.row, to.column)
}

/** The attribute that names an element's cells; the element goes with the last of them. */
const CELLS = new Map<string, { at: string; move: MoveRef }>([
  ['mergeCell', { at: 'ref', move: moveMerge }],
  ['hyperlink', { at: 'ref', move: moveLink }],
  ['protectedRange', { at: 'sqref', move: moveExactRanges }],
  ['ignoredError', { at: 'sqref', move: moveRanges }],
  ['cellWatch', { at: 'r', move: moveRange }],
  ['cellSmartTags', { at: 'r', move: moveRange }],
  ['inputCells', { at: 'r', move: moveRange }],
  ['singleXmlCell', { at: 'r', move: moveRange }],
  ['nsvFilter', { at: 'ref', move: moveRange }],
  ['autoFilter', { at: 'ref', move: moveRange }],
  ['sortState', { at: 'ref', move: moveRange }],
  ['sortCondition', { at: 'ref', move: moveRange }],
  ['dimension', { at: 'ref', move: (...args) => moveRange(...args) ?? args[0] }],
  // of a table part; shiftTablePart asks only when the table moves whole
  ['table', { at: 'ref', move: (...args) => moveRange(...args) ?? args[0] }],
])

/** What cells that move by themselves leave where it is: the editor sends the merges, and keeps the
 *  page breaks. The sheet's own filter goes with a block on its sheet only; the editor sends others. */
const BY_THEMSELVES = new Set<Move['kind']>(['block', 'insert-cells', 'delete-cells', 'sort'])
const NOT_WITH_CELLS = new Set(['mergeCells', 'autoFilter', 'dimension', 'rowBreaks', 'colBreaks'])

/** A list the schema or Excel refuses empty goes with its last entry. */
const LISTS = new Set([
  'mergeCells',
  'hyperlinks',
  'protectedRanges',
  'ignoredErrors',
  'cellWatches',
  'smartTags',
  'scenarios',
  'scenario',
  'sortRules',
  'sortState',
  'rowBreaks',
  'colBreaks',
  'dataValidations',
  'conditionalFormattings',
  'sparklines',
  'sparklineGroups',
  'ext',
  'extLst',
])

/** The x14 elements that keep their cells in a child, and the group that is nothing without. */
const VITAL = new Set(['sqref', 'sparklines'])

const RULES = new Map<string, Rule['kind']>([
  ['conditionalFormatting', 'format'],
  ['dataValidation', 'validation'],
])

interface Node extends ScannedElement {
  readonly end: number
  readonly parent: Node | undefined
  readonly children: Node[]
}

/** The elements of `xml` as a tree below one node for the text itself. */
function treeOf(xml: string): Node {
  const elements = scanElements(xml, () => true)
  if (elements === null) throw new StructuralShiftError('A worksheet cannot be read — aborted.')
  const whole = { start: 0, tagEnd: 0, contentStart: 0, contentEnd: xml.length, end: xml.length }
  const root: Node = {
    ...whole,
    local: '',
    tag: '',
    text: undefined,
    parent: undefined,
    children: [],
  }
  let open = root
  for (const element of elements) {
    while (element.start >= open.end) open = open.parent!
    const end = element.tag.endsWith('/>')
      ? element.tagEnd
      : xml.indexOf('>', element.contentEnd) + 1
    const node: Node = { ...element, end, parent: open, children: [] }
    open.children.push(node)
    open = node
  }
  return root
}

const attributesOf = (tag: string) => {
  const attributes = strictTagAttributes(tag)
  if (attributes) return attributes
  throw new StructuralShiftError(`${tag.slice(0, 40)} cannot be read — aborted.`)
}

const setIf = (tag: string, name: string, value: string) =>
  attributesOf(tag).has(name) ? setAttribute(tag, name, value) : tag

const descendants = (node: Node): Node[] =>
  node.children.flatMap((child) => [child, ...descendants(child)])

/**
 * A worksheet part after `move`, its cells left as they are. `sheet` is the name of the part's
 * own sheet, '' when it is not known (then it is another one than the move's).
 */
export function moveSheetParts(
  worksheetXml: string,
  sheet: string,
  move: Move,
  outgoing?: string[],
): string {
  const lands = move.kind === 'block' && sameSheetName(sheet, move.toSheet)
  return aroundCells(worksheetXml, (xml) => {
    if (!lands && !sameSheetName(sheet, move.sheet) && !/!|<dataRef/.test(xml)) return xml
    const edited = ownIds(elementAfter(xml, treeOf(xml), sheet, move, outgoing).join(''))
    return move.kind === 'block' && move.toSheet !== move.sheet ? qualifiedRules(edited) : edited
  })
}

export function receivedMappings(
  xml: string,
  dest: string | undefined,
  move: Extract<Move, { kind: 'block' }>,
) {
  const { sheet, toSheet } = move
  const root = treeOf(xml).children[0]!
  const taken = root.children.filter((node) => tagAfter(node, sheet, move) === null)
  const local = { ...move, toSheet: sheet }
  const cells = taken.flatMap((node) => elementAfter(xml, node, sheet, local)).join('')
  if (!dest) return xml.slice(0, root.contentStart) + cells + xml.slice(root.contentEnd)
  const kept = moveSheetParts(dest, toSheet, move)
  const at = treeOf(kept).children[0]!.contentEnd
  return kept.slice(0, at) + cells + kept.slice(at)
}

function qualifiedRules(xml: string) {
  const extra: string[] = []
  const kept = xml.replace(/<dataValidations\b[^>]*>[\s\S]*?<\/dataValidations>/, (section) => {
    const left = section.replace(
      /<dataValidation\b[^>]*?(?:\/>|>[\s\S]*?<\/dataValidation>)/g,
      (entry) => {
        const node = treeOf(entry).children[0]!
        if (!formulasIn(node).some((p) => qualified(p.text))) return entry
        const ref = attributesOf(node.tag).get('sqref')!
        extra.push(
          entry
            .replace('<dataValidation', '<x14:dataValidation')
            .replace(/\ssqref="[^"]*"/, '')
            .replace(
              /<formula([12])>(.*?)<\/formula\1>/gs,
              '<x14:formula$1><xm:f>$2</xm:f></x14:formula$1>',
            )
            .replace(
              '</dataValidation>',
              () => `<xm:sqref>${escapeElementText(ref)}</xm:sqref></x14:dataValidation>`,
            ),
        )
        return ''
      },
    )
    const count = left.match(/<dataValidation\b/g)?.length
    return count ? left.replace(/ count="\d+"/, () => ` count="${count}"`) : ''
  })
  return extra.length ? reconcileX14DataValidations(kept, extra.join(''), true) : xml
}

type Copy = Extract<CellMoveOp, { kind: 'copy-rules' }>
type Block = Extract<Move, { kind: 'block' }>

/** A plain conditional format cannot be taken along if it then reads another sheet. */
function carriedRule(rule: Rule, move: Block, node: Node): Rule[] {
  const parts = moveRule(rule, move.sheet, move, true)
  const plain = rule.kind === 'format' && !node.children.some(({ local }) => local === 'sqref')
  const crosses = (part: Rule) => needsSheetReference(rule, part)
  if (!plain || !parts.some(crosses)) return parts
  if (move.strict)
    throw new StructuralShiftError(
      'This cut would make a conditional format refer to another sheet. Move the cells it reads too, or use Excel.',
    )
  return parts.filter((part) => !crosses(part))
}

export function transferRules(source: string, dest: string, op: Copy | Block, same = false) {
  const sent: string[] = []
  aroundCells(source, (xml) => {
    if (same) return xml
    for (const node of descendants(treeOf(xml))) {
      const kind = RULES.get(node.local)
      if (kind)
        sent.push(
          ...rulesAfter(xml, node, kind, (rule) =>
            op.kind === 'block' ? carriedRule(rule, op, node) : copiedRule(rule, op, false),
          ),
        )
    }
    return xml
  })
  return aroundCells(dest, (xml) => {
    if (op.kind === 'copy-rules') {
      const clear = moveOf({ ...op, kind: 'move-range', from: op.to }, '')!
      const edit = same ? (rule: Rule) => copiedRule(rule, op, true) : 'clear'
      xml = elementAfter(xml, treeOf(xml), op.toSheet, clear, edit).join('')
      if (same) return xml
    }
    let priority = 0
    for (const m of xml.matchAll(/<(?:x14:)?cfRule\b[^>]*?\spriority="(\d+)"/g))
      priority = Math.max(priority, Number(m[1]))
    const entries = sent.map((text) =>
      text
        .replace(/\s[\w.-]+:uid="[^"]*"/g, '')
        .replace(/ priority="(\d+)"/g, (_, n) => ` priority="${priority + Number(n)}"`),
    )
    const group = (name: string) => entries.filter((text) => text.startsWith('<' + name)).join('')
    const formats = group('conditionalFormatting')
    if (formats) xml = placeSheetChild(xml, 'conditionalFormatting', formats)
    xml = listBars(xml, group('x14:conditionalFormatting'))
    const validations = group('dataValidation')
    if (validations) {
      const old = /<dataValidations\b[^>]*>([\s\S]*?)<\/dataValidations>/.exec(xml)
      const body = (old?.[1] ?? '') + validations
      const count = body.match(/<dataValidation\b/g)!.length
      const section = `<dataValidations count="${count}">${body}</dataValidations>`
      xml = old
        ? xml.replace(old[0], () => section)
        : placeSheetChild(xml, 'dataValidations', section)
    }
    const extra = group('x14:dataValidation')
    if (extra) xml = reconcileX14DataValidations(xml, extra, true)
    return ownIds(op.kind === 'block' ? qualifiedRules(xml) : xml)
  })
}

/** The cells can be a hundred megabytes, and are read by others. */
function aroundCells(worksheetXml: string, edit: (xml: string) => string): string {
  const from = /<sheetData\b[^>]*>/.exec(worksheetXml)?.index ?? -1
  const close = worksheetXml.lastIndexOf('</sheetData>')
  const cells = from < 0 || close < 0 ? '' : worksheetXml.slice(from, close + 12)
  const xml = cells
    ? `${worksheetXml.slice(0, from)}<sheetData/>${worksheetXml.slice(close + 12)}`
    : worksheetXml
  const edited = edit(xml)
  if (edited === xml) return worksheetXml
  return cells ? edited.replace('<sheetData/>', () => cells) : edited
}

type Target = { to: string; priority: number }
type ResizedRule = Rule & { priority?: number }

/**
 * Gives conditional formats other ranges, by the priority of the rule. Its formulas are written for
 * the first of its cells, so they go along; so does its part in the extension list, by the id.
 * Of a rule the move split in the file, which the grid has whole, the first part stands for all.
 */
export function resizeFormats(worksheetXml: string, ranges: ReadonlyMap<number, Target[]>): string {
  if (ranges.size === 0) return worksheetXml
  const linked = new Map<string, Target[]>()
  const taken = new Set<string>()
  const resize = (rule: Rule, element: Node): ResizedRule[] => {
    const attributes = attributesOf(element.tag)
    const [id, priority] = [attributes.get('id') ?? '', attributes.get('priority') ?? '']
    const given = ranges.get(Number(priority))
    const targets = taken.has(priority) ? [] : (given ?? linked.get(id))
    if (!targets) return [rule]
    if (given !== undefined) taken.add(priority)
    for (const { local, text } of descendants(element))
      if (local === 'id' && text) linked.set(text, targets)
    return targets.map(({ to, priority }) => {
      const [was, now] = [rule.ranges, to].map((list) => ownCell('format', areasOf(list)))
      const rows = now!.startRow - was!.startRow
      const columns = now!.startColumn - was!.startColumn
      const formulas = rule.formulas.map((formula) => offsetInRule(formula, rows, columns))
      return given ? { ...rule, ranges: to, formulas, priority } : { ...rule, ranges: to, formulas }
    })
  }
  return aroundCells(worksheetXml, (xml) => {
    const blocks = descendants(treeOf(xml)).filter(({ local }) => local === 'conditionalFormatting')
    return ownIds(
      spliceSpans(
        xml,
        blocks.map((block) => ({
          start: block.start,
          end: block.end,
          text: rulesAfter(xml, block, 'format', resize).join(''),
        })),
      ),
    )
  })
}

/** An element's text after the move: none when it goes, several when a rule is split. */
function elementAfter(
  xml: string,
  node: Node,
  sheet: string,
  move: Move,
  outgoing?: string[] | 'carry' | 'clear' | ((rule: Rule) => Rule[]),
): string[] {
  const { local } = node
  if (local === 'sparklineGroup' && Array.isArray(outgoing))
    outgoing.push(...elementAfter(xml, node, sheet, move, 'carry'))
  const text = xml.slice(node.start, node.end)
  const goes = local === 'autoFilter' && move.kind === 'block' && move.toSheet === move.sheet
  const stays = NOT_WITH_CELLS.has(local) && !goes && node.parent?.local !== 'table'
  if (stays && BY_THEMSELVES.has(move.kind)) return [text]
  const kind = RULES.get(local)
  const copy = typeof outgoing === 'function' && outgoing
  if (kind) return rulesAfter(xml, node, kind, copy || ((rule) => moveRule(rule, sheet, move)))
  const clear = copy || outgoing === 'clear'
  if (clear && local && local !== 'worksheet' && !LISTS.has(local)) return [text]
  const tag = clear ? node.tag : tagAfter(node, sheet, move)
  if (tag === null) return []
  if (!clear && node.text !== undefined && node.children.length === 0) {
    const carry = outgoing === 'carry' && move.kind === 'block'
    // The second pass keeps just the departing cells, using the same offsets as a local cut.
    if (carry && local === 'sqref' && moveRanges(node.text, sheet, move) !== null) return []
    const value = VITAL.has(local)
      ? moveRanges(node.text, sheet, carry ? { ...move, toSheet: sheet } : move)
      : local === 'f'
        ? moveFormula(node.text, sheet, move, carry ? move.toSheet : sheet)
        : node.text
    if (value === null) return []
    const content =
      value === node.text ? xml.slice(node.contentStart, node.contentEnd) : escapeElementText(value)
    return [tag + content + xml.slice(node.contentEnd, node.end)]
  }
  const spans: { start: number; end: number; text: string }[] = []
  const left: string[] = []
  for (const child of node.children) {
    const after = elementAfter(xml, child, sheet, move, outgoing)
    if (after.length === 0 && VITAL.has(child.local)) return []
    left.push(...after)
    const text = after.join('')
    if (text !== xml.slice(child.start, child.end))
      spans.push({ start: child.start, end: child.end, text })
  }
  if (spans.length === 0) return [tag + xml.slice(node.tagEnd, node.end)]
  if (left.length === 0 && LISTS.has(local)) return []
  const manual = left.filter((entry) => /\sman=["'](?:1|true)["']/.test(entry)).length
  const counted = LISTS.has(local)
    ? setIf(setIf(tag, 'count', String(left.length)), 'manualBreakCount', String(manual))
    : tag
  // Excel reads the breaks in the order of their lines
  const inOrder =
    local === 'rowBreaks' || local === 'colBreaks'
      ? left.sort((a, b) => lineOfBreak(a) - lineOfBreak(b)).join('')
      : spliceSpans(
          xml.slice(node.contentStart, node.contentEnd),
          spans.map((span) => ({
            ...span,
            start: span.start - node.contentStart,
            end: span.end - node.contentStart,
          })),
        )
  return [counted + inOrder + xml.slice(node.contentEnd, node.end)]
}

const lineOfBreak = (element: string) =>
  Number(attributesOf(/^<[^>]*>/.exec(element)![0]).get('id'))

/** The open tag after the move; null when the element goes. */
function tagAfter(node: Node, sheet: string, move: Move): string | null {
  const { local, tag, parent } = node
  const cells = CELLS.get(local)
  if (cells) {
    const attributes = attributesOf(tag)
    const ref = attributes.get(cells.at)
    if (!ref) return tag
    if ((local === 'autoFilter' || local === 'nsvFilter') && filterLosesHeader(ref, sheet, move))
      return null
    const moved = cells.move(ref, sheet, move)
    if (moved === null) return null
    const after = moved === ref ? tag : setAttribute(tag, cells.at, moved)
    const location = local === 'hyperlink' ? attributes.get('location') : undefined
    // r:id (any prefix): the link opens another file, its location is that file's
    if (!location || [...attributes.keys()].some((name) => name.endsWith(':id'))) return after
    const goes = moveLocation(location, sheet, move)
    return goes === location ? after : setAttribute(after, 'location', goes)
  }
  if (local === 'dataRef') {
    const attributes = attributesOf(tag)
    const [ref, read] = [attributes.get('ref'), attributes.get('sheet')]
    if (!ref || !read || [...attributes.keys()].some((name) => name.endsWith(':id'))) return tag
    const moved = moveRange(ref, read, move)
    return moved === null || moved === ref ? tag : setAttribute(tag, 'ref', moved)
  }
  if (local === 'controlPr') {
    const attributes = attributesOf(tag)
    return ['linkedCell', 'listFillRange'].reduce((after, name) => {
      const formula = attributes.get(name)
      const moved = formula && moveFormula(formula, sheet, move)
      return moved === formula || !moved ? after : setAttribute(after, name, moved)
    }, tag)
  }
  if (local === 'brk') {
    const axis = parent?.local === 'rowBreaks' ? 'row' : 'column'
    if (!('axis' in move) || move.axis !== axis) return tag
    const id = Number(attributesOf(tag).get('id'))
    const goes = cellMover(sheet, move)
    const to = axis === 'row' ? goes(id, 0)?.row : goes(0, id)?.column
    if (to === id) return tag
    return to ? setAttribute(tag, 'id', String(to)) : null
  }
  const filter = local === 'sortRule' || local === 'filter' ? parent?.parent : parent
  if (
    (local === 'filterColumn' && filter?.local === 'autoFilter') ||
    (filter?.local === 'nsvFilter' && attributesOf(tag).has('colId'))
  ) {
    const ref = attributesOf(filter.tag).get('ref')
    const moved = ref && moveRange(ref, sheet, move)
    const [was, now] = [ref, moved].map((range) => range && areaOf(range)) as (Area | undefined)[]
    if (!was || !now || !('axis' in move) || move.axis !== 'column') return tag
    const id = Number(attributesOf(tag).get('colId'))
    const to = cellMover(sheet, move)(was.startRow, was.startColumn + id)
    return to && setAttribute(tag, 'colId', String(to.column - now.startColumn))
  }
  return tag
}

function areaOf(ref: string): Area | undefined {
  try {
    return parseRange(ref.replaceAll('$', ''))
  } catch {
    return undefined
  }
}

/** Excel drops a filter whose header row is deleted, and shows the rows it hid. */
function filterLosesHeader(ref: string, sheet: string, move: Move): Area | undefined {
  const area = areaOf(ref)
  if (!area || move.kind !== 'delete' || move.axis !== 'row') return undefined
  return cellMover(sheet, move)(area.startRow, area.startColumn) ? undefined : area
}

export function showRowsOfLostFilter(worksheetXml: string, move: Move): string {
  if (move.kind !== 'delete' || move.axis !== 'row') return worksheetXml
  const filter = [...sheetChildren(worksheetXml)].find(({ name }) => name === 'autoFilter')
  const text = filter ? worksheetXml.slice(filter.start) : ''
  const tag = /^<[^>]*>/.exec(text)?.[0] ?? '/>'
  const ref = tag.endsWith('/>') ? undefined : attributesOf(tag).get('ref')
  const visibilityRange = ref && filterLosesHeader(ref, move.sheet, move)
  if (!visibilityRange) return worksheetXml
  const none = { sheetName: move.sheet, filter: null, hiddenRows: [] }
  return applyRowVisibilityState(worksheetXml, { ...none, visibilityRange })
}

/// A row or cell an insert pushes past the last row or column: a format goes; content is
/// never dropped, as Excel refuses such an insert.
export function pushedOffGrid(xml: string, line: 'row' | 'column'): '' {
  if (!/<(?:v|f|is)\b/.test(xml)) return ''
  throw new StructuralShiftError(`The insert would push content past the last ${line} — aborted.`)
}

const FORMULAS = new Set(['f', 'formula', 'formula1', 'formula2'])

interface Place {
  readonly node: Node
  readonly text: string
  /** the attribute it stands in; undefined for the element's own text */
  readonly at?: string
}

function formulasIn(node: Node): Place[] {
  return descendants(node).flatMap((element): Place[] => {
    if (FORMULAS.has(element.local) && element.text !== undefined && !element.children.length)
      return [{ node: element, text: element.text }]
    const value = element.local === 'cfvo' ? attributesOf(element.tag).get('val') : undefined
    return value === undefined ? [] : [{ node: element, text: value, at: 'val' }]
  })
}

/**
 * The rules of one conditionalFormatting or dataValidation element after `change`, in an element
 * for each list of ranges: where cells come to read differently the rule is written once more.
 */
function rulesAfter(
  xml: string,
  node: Node,
  kind: Rule['kind'],
  change: (rule: Rule, element: Node) => ResizedRule[],
): string[] {
  const text = xml.slice(node.start, node.end)
  const child = node.children.find(({ local }) => local === 'sqref')
  const ranges = child ? child.text : attributesOf(node.tag).get('sqref')
  if (!ranges) return [text]
  const formats = kind === 'format' ? node.children.filter(({ local }) => local === 'cfRule') : []
  const owners = formats.length > 0 ? formats : [node]
  const places = owners.map(formulasIn)
  const rules = places.map((own, at) =>
    change({ kind, ranges, formulas: own.map(({ text }) => text) }, owners[at]!),
  )
  const lists = [...new Set(rules.flatMap((own) => own.map((rule) => rule.ranges)))]
  const same = (rule: Rule, own: readonly Place[]) =>
    rule.formulas.every((formula, index) => formula === own[index]!.text)
  if (
    lists[0] === ranges &&
    rules.every((own, at) => own.length === 1 && same(own[0]!, places[at]!))
  )
    return [text]
  return lists.map((list, copy) => {
    const spans: { start: number; end: number; text: string }[] = []
    let tag = node.tag
    if (child)
      spans.push({
        start: child.contentStart,
        end: child.contentEnd,
        text: escapeElementText(list),
      })
    else tag = setAttribute(tag, 'sqref', list)
    if (copy > 0) tag = tag.replace(/\s[\w.-]+:uid=(?:"[^"]*"|'[^']*')/, () => '')
    spans.push({ start: node.start, end: node.tagEnd, text: tag })
    owners.forEach((owner, at) => {
      const own = rules[at]!
      const turn = own.findIndex((rule) => rule.ranges === list)
      if (turn < 0) {
        spans.push({ start: owner.start, end: owner.end, text: '' })
        return
      }
      const priority = own[turn]!.priority
      if (priority !== undefined)
        spans.push({
          start: owner.start,
          end: owner.tagEnd,
          text: setAttribute(owner.tag, 'priority', String(priority)),
        })
      own[turn]!.formulas.forEach((formula, index) => {
        const place = places[at]![index]!
        if (formula === place.text) return
        const { start, tagEnd, contentStart, contentEnd, tag } = place.node
        spans.push(
          place.at
            ? { start, end: tagEnd, text: setAttribute(tag, place.at, formula) }
            : { start: contentStart, end: contentEnd, text: escapeElementText(formula) },
        )
      })
    })
    return spliceSpans(
      text,
      spans.map((span) => ({
        ...span,
        start: span.start - node.start,
        end: span.end - node.start,
      })),
    )
  })
}

/**
 * A rule and its part in the extension list know each other by an id. A move splits both alike, so
 * the second of each with one id belong together, and get one of their own.
 */
function ownIds(xml: string): string {
  const ids = new RegExp(String.raw`(${LINKED_ID}|<x14:cfRule\b[^>]*?\sid=")([^<"]*)`, 'g')
  const used = new Set([...xml.matchAll(ids)].map(([, , id]) => id!))
  const given = new Map<string, string>()
  const seen = new Map<string, number>()
  return xml.replace(ids, (text, open: string, id: string) => {
    const half = `${open.startsWith('<x14:cfRule')} ${id}`
    const turn = seen.get(half) ?? 0
    seen.set(half, turn + 1)
    if (turn === 0) return text
    const copy = `${turn} ${id}`
    if (!given.has(copy)) {
      let count = turn
      let own = copyId(id, count)
      while (used.has(own)) own = copyId(id, ++count)
      given.set(copy, own)
      used.add(own)
    }
    return open + given.get(copy)!
  })
}

/** `{…-0000000000A1}` with its last eight digits counted on, so the same save gives the same file. */
const copyId = (id: string, copy: number) =>
  id.replace(/[0-9a-f]{0,8}(?=\}?$)/i, (digits) =>
    ((parseInt(digits || '0', 16) + copy * 0x10001) >>> 0)
      .toString(16)
      .toUpperCase()
      .padStart(8, '0'),
  )
