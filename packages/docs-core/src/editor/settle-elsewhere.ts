// SPDX-License-Identifier: Apache-2.0
// Accept All and Reject All of the tracked changes the editor does not list, in headers, notes,
// text boxes, sections: they are settled in the file's source, which is read again
// (docs-word-fidelity.md, 10).
import {
  countTrackedChangesXml,
  readSections,
  settleInBody,
  type ParsedDocFull,
} from '@gladoffice/docx-engine'
import type { Node } from '@tiptap/pm/model'
import type { Transaction } from '@tiptap/pm/state'
import { blocksToPmDoc, type pmDocOptions } from './convert'
import { TRACK_IGNORE } from './revision-fields'

/** how many changes the source holds that the editor does not list, by place */
export function changesElsewhere({ changesOutsideBody, internal }: ParsedDocFull) {
  const { documentXml } = internal
  const rest = countTrackedChangesXml(settleInBody(documentXml, 'accept'))
  const body = countTrackedChangesXml(documentXml) - rest
  return Object.entries({ ...changesOutsideBody, ...(body && { body }) })
}

export const holdsElsewhere = (parsed: ParsedDocFull) => changesElsewhere(parsed).length > 0

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
/** `next` wherever `live` still holds what `old` did */
function merged(live: unknown, old: unknown, next: unknown): unknown {
  if (same(live, old)) return next
  if (![live, old, next].every((value) => value && typeof value === 'object')) return live
  const [from, to, now] = [old, next, live] as Record<string, unknown>[]
  if (!same(Object.keys(now!), Object.keys(to!))) return live
  const entries = Object.entries(now!).map(([key, value]) => [
    key,
    merged(value, from![key], to![key]),
  ])
  return Array.isArray(live) ? entries.map(([, value]) => value) : Object.fromEntries(entries)
}

const nodesOf = (block: Node) => {
  const nodes = [{ node: block, at: 0 }]
  block.descendants((node, pos) => void nodes.push({ node, at: pos + 1 }))
  return nodes
}

/**
 * Gives the text boxes, nested tables and tables of the document what the settled source holds,
 * where they still hold what they were opened with. `options`: those the host opened it with.
 */
export function takeSettled(
  tr: Transaction,
  was: ParsedDocFull,
  now: ParsedDocFull,
  options?: (parsed: ParsedDocFull) => ReturnType<typeof pmDocOptions>,
): Transaction {
  tr.setMeta(TRACK_IGNORE, true)
  if (was.internal.documentXml === now.internal.documentXml) return tr
  const [before, after] = [was, now].map((parsed) => {
    const json = blocksToPmDoc(parsed.blocks, readSections(parsed), options?.(parsed))
    const { children } = tr.doc.type.schema.nodeFromJSON(json) as Node
    return new Map(children.map((block) => [block.attrs.docxIndex as number, nodesOf(block)]))
  })
  tr.doc.forEach((block, offset) => {
    const next = after!.get(block.attrs.docxIndex)
    const changes = (before!.get(block.attrs.docxIndex) ?? []).flatMap(({ node: old }, i) =>
      next?.[i] && !same(old.attrs, next[i].node.attrs) ? [{ old, next: next[i].node }] : [],
    )
    for (const { node, at } of nodesOf(block)) {
      // in order, as two alike may settle differently
      const alike = changes.filter(({ old }) => old.type === node.type)
      const change = alike.find(({ old }) => same(old.attrs, node.attrs)) ?? alike[0]
      if (!change) continue
      changes.splice(changes.indexOf(change), 1)
      // attributes alone, so that no position moves
      for (const [name, value] of Object.entries(node.attrs)) {
        const settled = merged(value, change.old.attrs[name], change.next.attrs[name])
        if (!same(settled, value)) tr.setNodeAttribute(offset + at, name, settled)
      }
    }
  })
  return tr
}
