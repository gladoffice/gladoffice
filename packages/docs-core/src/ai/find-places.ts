// SPDX-License-Identifier: Apache-2.0
// Where a text still stands that a replacement in the body does not reach: for the Find panel
// (docs-navigation-ui.md) and findReplace's answer (docs-shared-agent.md).
import type { Node as PmNode } from '@tiptap/pm/model'
import type { Run, TextboxDisplay } from '@gladoffice/docx-engine'
import type { FindPlace } from './ops'
import type { AiCommentsAccess, AiHeaderFooterAccess } from './tools'
import type { AiNotesAccess } from './note-ops'
import { blockNumber } from './block-numbers'

import { resolveHf } from '../editor/hf-sections'
import { hfEditText } from '../editor/hf-text'
import { isBoxInText } from '../editor/run-picture'
import type { HfStore } from './hf-access'

/** Every header and footer the document holds, each section's own, for findReplace's answer. */
export function hfTexts(store: HfStore, numbers?: readonly number[]): FindPlace[] {
  const state = store.state()
  const count = Math.max(1, state.sections.length)
  return Array.from({ length: count }, (_, si) =>
    (['header', 'footer'] as const).flatMap((kind) =>
      (['default', 'first', 'even'] as const).flatMap((view) => {
        const { value, owner } = resolveHf(state, si, kind, view)
        if (!value || owner !== si) return []
        const name = view === 'default' ? kind : `${view}-page ${kind}`
        const section = count > 1 ? ` of section ${numbers?.[si] ?? si}` : ''
        return [{ name: name + section, kind, text: hfEditText(value) }]
      }),
    ),
  ).flat()
}

export const textOutsideBody = (
  hf?: Pick<AiHeaderFooterAccess, 'texts'>,
  notes?: Pick<AiNotesAccess, 'list'>,
  comments?: Pick<AiCommentsAccess, 'list'>,
  sections?: readonly number[],
): FindPlace[] => [
  ...(hf?.texts?.(sections) ?? []),
  ...(['footnote', 'endnote'] as const).flatMap((kind) =>
    (notes?.list(kind) ?? []).map((n) => ({ name: `${kind} ${n.id}`, kind, text: n.text })),
  ),
  ...(comments?.list() ?? []).map((c) => ({
    name: `comment ${c.id}`,
    kind: 'comment' as const,
    text: c.text,
  })),
]

const lineOf = (runs: Run[]) => runs.map((run) => (run.del ? '' : run.text)).join('')

function keptBlock({ attrs }: PmNode, number: number): FindPlace {
  const boxes = attrs.textboxes as TextboxDisplay[] | null
  return {
    name: `block ${number}`,
    kind: boxes ? 'textBox' : attrs.chartDisplay ? 'chart' : attrs.fieldDisplay ? 'field' : null,
    // the preview of a text box stays as read when the person edits the box
    text: boxes
      ? [
          lineOf(attrs.strayRuns ?? []),
          ...boxes.flatMap((box) => box.paras.map((para) => lineOf(para.runs))),
        ].join('\n')
      : String(attrs.previewText ?? ''),
  }
}

/** `replacement`: what the text was just replaced with; when it holds the text too, none is named */
export function placesLeft(
  doc: PmNode,
  outside: FindPlace[],
  found: (paragraph: PmNode) => boolean,
  replacement?: string,
): FindPlace[] {
  const { schema } = doc.type
  const holds = (line: string) =>
    !!line && found(schema.nodes.docParagraph!.create(null, schema.text(line)))
  if (replacement && holds(replacement)) return []
  const places = [...outside]
  doc.forEach((node, _pos, index) => {
    if (node.type.name === 'docProtected') places.push(keptBlock(node, blockNumber(doc, index)))
    else
      node.forEach((inline) => {
        if (isBoxInText(inline)) places.push(keptBlock(inline, blockNumber(doc, index)))
      })
  })
  return places.filter(({ text }) => text.split('\n').some(holds))
}
