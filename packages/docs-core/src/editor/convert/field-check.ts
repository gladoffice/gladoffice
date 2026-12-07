// SPDX-License-Identifier: Apache-2.0
// The fields after a save (docs/spec/docs-source-roundtrip.md, Every field written once): the
// writer is not changed, the check only reads; around the body, around-check.ts. In the body,
// block by block in order, each block of the file holds its own fields as the editor's model
// of it changed them; a block the editor deleted (a table row too) takes its fields with it,
// one it made brings its own. Else the save refuses: nothing is written.
import { readSections, type ParsedDocFull, type SaveOptions } from '@gladoffice/docx-engine'
import { parse, value, walk } from '@gladoffice/ooxml-repair/word-xml'
import { blocksToPmDoc, pmDocOptions, type PmNode } from '../convert'
import { checkAroundParts } from './around-check'
import { fieldModel, type FieldModel } from './field-model'
import { fieldRefusal } from './field-refusal'
import {
  expectedFields,
  fieldDifference,
  fieldEntries,
  isLink,
  linkKey,
  minus,
  unended,
} from './field-signature'

/** a block's fields as compared, and the targets of the links it holds or must hold */
interface Segment {
  fields: string[]
  links: string[]
}

/** `fields` as a segment: links (`linkKey`) apart */
function segment(fields: string[]): Segment {
  const out: Segment = { fields: [], links: [] }
  for (const field of fields.map(unended)) (isLink(field) ? out.links : out.fields).push(field)
  out.fields.sort()
  return out
}

/** the fields of `xml`, by the outermost paragraph or table each outermost field begins in */
function byTop(xml: string, rels = new Map<string, string>()): Segment[] {
  const tops = new Map<number, string[]>()
  for (const e of fieldEntries(xml)) {
    const target = rels.get(e.field.slice(1))
    if (e.field.startsWith('@') && target === undefined) continue
    const top = (e.root ?? e).top
    if (!tops.has(top)) tops.set(top, [])
    tops.get(top)!.push(e.field.startsWith('@') ? linkKey(target!, e.result) : e.field)
  }
  return [...tops].sort(([a], [b]) => a - b).map(([, s]) => segment(s))
}

/**
 * Refuse `written` (the writer's bytes for a save with `options` over the file `parsed` was
 * read from, of the model `model` shows, `fieldModel`) when the parts around the body
 * (`checkAroundParts`) or a block's fields are not those the editor's model explains.
 */
export function checkFields(
  parsed: ParsedDocFull,
  written: Uint8Array,
  options: SaveOptions,
  model: FieldModel,
): void {
  const { main: output, rels: relsXml } = checkAroundParts(parsed, written, options, model)
  const source = parsed.internal.documentXml
  if (output === source) return

  // what the file showed of fields, by block; a body without field markup shows none
  const opened = new Map<number, string[]>()
  if (/fldChar|fldSimple|instrText/.test(source)) {
    const doc = blocksToPmDoc(parsed.blocks, readSections(parsed), pmDocOptions(parsed))
    for (const b of fieldModel(doc as PmNode).blocks)
      if (b.index !== null && b.xml === null) opened.set(b.index, b.shown)
  }
  // the blocks of the file the editor holds, each with its table rows it deleted
  const held = new Map<number, number[]>()
  for (const b of model.blocks)
    if (b.index !== null && b.xml === null) held.set(b.index, b.deletedRows)

  // each field of the file, to the first block of its outermost field still held (null: none
  // of the editor's blocks, it stays), unless every block it is in, or its row, is gone
  const ranges = parsed.blocks
    .filter((b) => !b.hidden && b.docxIndex !== null)
    .map((b) => ({ index: b.docxIndex!, ...parsed.extras.elements[b.docxIndex!]! }))
    .sort((a, b) => a.start - b.start)
  const blockAt = (at: number) => {
    let lo = 0
    let hi = ranges.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (ranges[mid]!.start <= at) lo = mid
      else hi = mid - 1
    }
    const r = ranges[lo]
    return r && r.start <= at && at < r.end ? r.index : null
  }
  const firstHeld = (from: number | null, to: number | null) => {
    if (from === null || to === null) return from === null ? null : held.has(from) ? from : -1
    for (let i = from; i <= to; i++) if (held.has(i)) return i
    return -1
  }
  const placed = new Map<number | null, string[]>()
  for (const e of fieldEntries(source)) {
    if (e.field.startsWith('@')) continue
    const own = firstHeld(blockAt(e.at), blockAt(e.end))
    const to = firstHeld(blockAt((e.root ?? e).at), blockAt((e.root ?? e).end))
    if (own === -1 || to === -1 || (own !== null && held.get(own)!.includes(e.row))) continue
    if (!placed.has(to)) placed.set(to, [])
    placed.get(to)!.push(e.field)
  }

  // the blocks in order: held, made, or markup made again (read together: a table of
  // contents is one field over a block per line)
  const expected: Segment[] = []
  let markup: string[] = []
  const flush = () => {
    expected.push(...byTop(markup.join('')))
    markup = []
  }
  for (const b of model.blocks) {
    if (b.xml !== null) {
      markup.push(b.xml)
      continue
    }
    flush()
    // a link the editor made is not compared: the writer writes it as a link
    if (b.index === null) expected.push(segment(b.shown.filter((f) => !isLink(f))))
    else {
      const fields = placed.get(b.index) ?? []
      expected.push(segment(expectedFields(fields, opened.get(b.index) ?? [], b.shown)))
    }
  }
  flush()
  expected.push(segment(placed.get(null) ?? []))

  const relsRoot = parse(relsXml)?.root
  const rels = new Map(
    relsRoot ? walk(relsRoot).map((el) => [value(el, 'Id') ?? '', value(el, 'Target') ?? '']) : [],
  )
  compare(
    expected.filter((s) => s.fields.length || s.links.length),
    byTop(output, rels).filter((s) => s.fields.length || s.links.length),
  )
}

/**
 * Pairs the blocks expected with those written, in order: a written block holding only links
 * the expectation does not ask for is passed over; any other must be the expected one.
 */
function compare(expected: Segment[], written: Segment[]): void {
  let w = 0
  for (const e of expected) {
    const passed = (s?: Segment) =>
      s && !s.fields.length && (e.fields.length || minus(e.links, s.links).length)
    while (passed(written[w])) w++
    const got = written[w++] ?? { fields: [], links: [] }
    const lost = minus(e.links, got.links)
    if (lost.length) throw fieldRefusal(`document: a link lost: ${lost[0]!.slice(0, 80)}`)
    const change = fieldDifference(e.fields, got.fields)
    if (change) throw fieldRefusal(`document: ${change}`)
  }
  const made = written.slice(w).find((s) => s.fields.length)
  if (made) throw fieldRefusal(`document: ${fieldDifference([], made.fields)}`)
}
