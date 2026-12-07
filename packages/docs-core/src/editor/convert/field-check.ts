// SPDX-License-Identifier: Apache-2.0
// The body's fields after a save (docs/spec/docs-source-roundtrip.md, Every field written
// once): the writer is not changed, the check only reads. Each block of the file must be
// written with its own fields, as the editor's model of that block changed them (a field
// deleted, a table's row or column deleted with its fields: the model no longer holds them);
// a block the editor deleted takes its fields with it, a block it made brings its own. Every
// other field, one the model does not show too (in a text box, inside another's result), is
// written as it was. A link folded into a field is written as a link to the same target.
// Else the save refuses: nothing is written, the edits stay in the open tab.
import {
  needsOoxmlNormalization,
  normalizeOoxmlXml,
  readSections,
  type ParsedDocFull,
} from '@gladoffice/docx-engine'
import { attributes, decode, mainPartName, partText } from '@gladoffice/ooxml-repair/word-xml'
import { unzipSync } from 'fflate'
import { blocksToPmDoc, pmDocOptions, type PmNode } from '../convert'
import { fieldModel, type FieldModel } from './field-model'
import { fieldRefusal } from './field-refusal'
import {
  expectedFields,
  fieldDifference,
  fieldEntries,
  foldedLink,
  minus,
  unended,
  wordPrefixed,
} from './field-signature'

/** a part's text as the reader reads it (Strict and odd prefixes normalized, zip-load.ts) */
function normalized(text: string): string {
  return needsOoxmlNormalization(text) ? normalizeOoxmlXml(text) : text
}

/**
 * Refuse `written` (the writer's bytes for a save over the file `parsed` was read from, of
 * the model `model` shows, `fieldModel`) when a block's fields are not those the editor's
 * model explains.
 */
export async function checkBodyFields(
  parsed: ParsedDocFull,
  written: Uint8Array,
  model: FieldModel,
): Promise<void> {
  const source = parsed.internal.documentXml
  const names = new Set<string>()
  const rels = unzipSync(written, {
    filter: (f) => (names.add(f.name), f.name === '_rels/.rels'),
  })['_rels/.rels']
  const main = (rels && mainPartName(partText(rels), (p) => names.has(p))) ?? 'word/document.xml'
  const slash = main.lastIndexOf('/')
  const relsName = `${main.slice(0, slash + 1)}_rels/${main.slice(slash + 1)}.rels`
  const files = unzipSync(written, { filter: (f) => f.name === main || f.name === relsName })
  const output = files[main] ? normalized(partText(files[main])) : ''
  if (output === source) return

  const opened = new Map(
    fieldModel(blocksToPmDoc(parsed.blocks, readSections(parsed), pmDocOptions(parsed)) as PmNode)
      .held,
  )
  // each field of the file, with the block it is in (by the block's range)
  const ranges = parsed.blocks
    .filter((b) => !b.hidden && b.docxIndex !== null)
    .map((b) => ({ index: b.docxIndex!, ...parsed.extras.elements[b.docxIndex!]! }))
    .sort((a, b) => a.start - b.start)
  // a body under another prefix of the Word namespace is read rewritten: its offsets are not
  // the blocks', so every field stays where it was (nothing is explained)
  const placed = wordPrefixed(source) === source
  const blockAt = (at: number) => {
    let found: number | null = null
    if (!placed) return found
    for (const r of ranges) {
      if (r.start > at) break
      if (at < r.end) found = r.index
    }
    return found
  }
  const byBlock = new Map<number | null, string[]>()
  for (const { field, at } of fieldEntries(source)) {
    const index = blockAt(at)
    byBlock.set(index, [...(byBlock.get(index) ?? []), field])
  }

  // fields outside every block the editor holds (a hidden block, the body's own markup) stay
  const expected = (byBlock.get(null) ?? []).map(unended)
  const links: string[] = []
  // a block the editor deleted (or joined into another) takes its fields with it: only the
  // blocks it holds are expected; one held as markup and made again writes its new markup
  for (const [index, after] of model.held) {
    if (!after) continue
    const fields = byBlock.get(index) ?? []
    const before = opened.get(index) ?? { fields: [], links: [] }
    expected.push(...expectedFields(fields, before.fields, after.fields))
    // a link folded into a field: written as a link, unless the editor removed it
    const dropped = minus(before.links, after.links)
    for (const field of fields) {
      const target = foldedLink(field)
      if (target === null) continue
      const at = dropped.indexOf(target)
      if (at >= 0) dropped.splice(at, 1)
      else links.push(target)
    }
  }
  // blocks the editor made: their fields as it shows them, and their markup's, read together
  // (a table of contents is one field over one block per line)
  expected.push(...model.made)
  expected.push(...fieldEntries(model.madeXml.join('')).map((e) => unended(e.field)))

  const writtenFields = fieldEntries(output).map((e) => unended(e.field))
  const change = fieldDifference(
    expected.filter((f) => foldedLink(f) === null),
    writtenFields.filter((f) => foldedLink(f) === null),
  )
  if (change) throw fieldRefusal(`document: ${change}`)
  const linked = [
    ...writtenFields.flatMap((f) => foldedLink(f) ?? []),
    ...writtenLinks(output, files[relsName] ? partText(files[relsName]) : ''),
  ]
  const lost = minus(links, linked)
  if (lost.length) throw fieldRefusal(`document: a link lost: ${lost[0]!.slice(0, 80)}`)
}

/** the targets of the links `xml` holds (`w:hyperlink` by its relationship in `rels`) */
function writtenLinks(xml: string, rels: string): string[] {
  const targets = new Map<string, string>()
  for (const [tag] of rels.matchAll(/<Relationship\b(?:[^>"']|"[^"]*"|'[^']*')*>/g)) {
    const a = attributes(tag)
    targets.set(a.get('Id') ?? '', decode(a.get('Target') ?? ''))
  }
  const out: string[] = []
  for (const [tag] of xml.matchAll(/<w:hyperlink\b(?:[^>"']|"[^"]*"|'[^']*')*>/g)) {
    const target = targets.get(attributes(tag).get('r:id') ?? '')
    if (target !== undefined) out.push(target)
  }
  return out
}
