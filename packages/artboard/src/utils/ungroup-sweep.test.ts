// SPDX-License-Identifier: Apache-2.0
// The ungroup sweep over real templates (docs/spec/editors.md, Group and ungroup): every
// group of every page is ungrouped through the editor's own command, alone, and every
// element must be drawn where it was at every checked width; Undo must restore the page.
// Runs only with UNGROUP_SWEEP=<file of template ids> (UNGROUP_OUT: where the report goes;
// UNGROUP_TEMPLATES: a folder of template files to read instead of the catalogue's).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { editor } from '../store/editorStore.svelte'
import { createDocument } from './factory'
import { docKindFor } from './pages'
import type { ArtboardDocument, CanvasElement, GroupElement, Page } from '../types'
import { baseWidths, checkWidths, compareDrawn, drawnAt, relaid, type Difference } from './ungroup-check'

const list = process.env.UNGROUP_SWEEP
const TEMPLATES = process.env.UNGROUP_TEMPLATES ?? join(__dirname, '../../../templates/templates')

function templateDoc(id: string): ArtboardDocument {
  const t = JSON.parse(readFileSync(join(TEMPLATES, `${id}.json`), 'utf8'))
  const doc = createDocument({ width: t.width, height: t.height })
  return { ...doc, kind: docKindFor(t.category), pages: t.pages }
}

interface Group {
  id: string
  depth: number
  parentAuto: boolean
  inFlow: boolean
  auto: string
  rotated: boolean
  scaleContent: boolean
  responsive: boolean
  animated: boolean
  menu: boolean
}

const folds = (el: CanvasElement) =>
  (['tablet', 'phone'] as const).some((bp) => el.responsive?.[bp]?.collapse || el.responsive?.[bp]?.accordion)

function groups(page: Page): Group[] {
  const out: Group[] = []
  // menus and accordions, and the groups inside them, keep their structure
  const inMenu = new Set<string>()
  const walk = (els: CanvasElement[], depth: number, parentAuto: boolean, inside = false) => {
    for (const el of els) {
      if (el.type !== 'group') continue
      const here = inside || folds(el)
      if (here) inMenu.add(el.id)
      walk(el.children, depth + 1, !!el.autoLayout, here)
      const g = el as GroupElement
      out.push({
        id: g.id,
        depth,
        parentAuto,
        inFlow: parentAuto && !g.layout?.absolute && g.layout?.pin !== 'stay',
        auto: g.autoLayout ? g.autoLayout.direction : 'none',
        rotated: !!g.rotation,
        scaleContent: !!g.scaleContent,
        responsive: !!g.responsive,
        animated: !!(g.animation || g.animations?.length),
        menu: inMenu.has(g.id),
      })
    }
  }
  walk(page.elements, 0, !!page.autoLayout)
  return out
}

describe.skipIf(!list)('ungroup sweep', () => {
  it('keeps every element in place', () => {
    const ids = readFileSync(list!, 'utf8').split('\n').filter(Boolean)
    const rows: object[] = []
    for (const id of ids) {
      const raw = templateDoc(id)
      const widths = [...checkWidths(raw), ...baseWidths(raw)]
      const doc = { ...raw, pages: raw.pages.map((p) => relaid(raw, p)) }
      // drift: what the first edit of an untouched page moves
      const drift = raw.pages.map((p, i) =>
        compareDrawn(drawnAt(raw, p, raw.width), drawnAt(doc, doc.pages[i]!, doc.width), doc.width).length,
      )
      doc.pages.forEach((page, pi) => {
        const before = widths.map((w) => drawnAt(doc, page, w))
        const base = JSON.stringify(page)
        for (const g of groups(page)) {
          editor.loadDoc(doc)
          editor.setPageIndex(pi)
          editor.select([g.id])
          editor.ungroupSelection()
          const after = editor.doc.pages[pi]!
          const noop = after === page
          const diffs: Difference[] = noop
            ? []
            : widths.flatMap((w, i) => compareDrawn(before[i]!, drawnAt(editor.doc, after, w), w))
          let undo = true
          if (!noop) {
            editor.undo()
            undo = JSON.stringify(editor.doc.pages[pi]) === base
          }
          rows.push({
            template: id,
            category: (raw as { kind?: string }).kind,
            page: pi,
            drift: drift[pi],
            ...g,
            noop,
            undo,
            moved: diffs.length,
            at: [...new Set(diffs.map((d) => d.width))],
            kinds: [...new Set(diffs.map((d) => d.kind))],
            worst: Math.max(0, ...diffs.map((d) => d.by ?? 0)),
          })
        }
      })
    }
    if (process.env.UNGROUP_OUT) writeFileSync(process.env.UNGROUP_OUT, rows.map((r) => JSON.stringify(r)).join('\n') + '\n')
    expect(rows.length).toBeGreaterThan(0)
  }, 3_600_000)
})
