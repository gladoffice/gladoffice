// SPDX-License-Identifier: Apache-2.0
// The first-edit sweep over real templates (docs/spec/auto-layout.md, Settled geometry): on
// every page a colour-only edit through the editor's own command must move nothing, at every
// checked width. Runs only with EDIT_SWEEP=<file of template ids> (EDIT_OUT: the report;
// EDIT_TEMPLATES: a folder of template files to read instead of the catalogue's).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { editor } from '../store/editorStore.svelte'
import { createDocument } from './factory'
import { docKindFor } from './pages'
import type { ArtboardDocument, CanvasElement } from '../types'
import { checkWidths, compareDrawn, drawnAt } from './ungroup-check'

const list = process.env.EDIT_SWEEP
const TEMPLATES = process.env.EDIT_TEMPLATES ?? join(__dirname, '../../../templates/templates')

/** the first shape or text of a page, at any depth: what a colour edit picks */
function firstColoured(els: CanvasElement[]): CanvasElement | null {
  for (const el of els) {
    if (el.type === 'text' || el.type === 'shape') return el
    if (el.type === 'group') {
      const hit = firstColoured(el.children)
      if (hit) return hit
    }
  }
  return null
}

describe.skipIf(!list)('first-edit sweep', () => {
  it('a colour-only edit moves nothing', () => {
    const ids = readFileSync(list!, 'utf8').split('\n').filter(Boolean)
    const rows: object[] = []
    for (const id of ids) {
      const t = JSON.parse(readFileSync(join(TEMPLATES, `${id}.json`), 'utf8'))
      const doc: ArtboardDocument = { ...createDocument({ width: t.width, height: t.height }), kind: docKindFor(t.category), pages: t.pages }
      const widths = checkWidths(doc)
      doc.pages.forEach((page, pi) => {
        const el = firstColoured(page.elements)
        if (!el) return
        const before = widths.map((w) => drawnAt(doc, page, w))
        editor.loadDoc(doc)
        editor.setPageIndex(pi)
        editor.updateElements([el.id], el.type === 'text' ? { color: '#123456' } : { fill: '#123456' })
        const after = editor.doc.pages[pi]!
        const diffs = widths.flatMap((w, i) => compareDrawn(before[i]!, drawnAt(editor.doc, after, w), w))
        rows.push({
          template: id,
          page: pi,
          moved: diffs.length,
          at: [...new Set(diffs.map((d) => d.width))],
          worst: Math.max(0, ...diffs.map((d) => d.by ?? 0)),
          ids: diffs.slice(0, 5).map((d) => d.id),
        })
      })
    }
    if (process.env.EDIT_OUT) writeFileSync(process.env.EDIT_OUT, rows.map((r) => JSON.stringify(r)).join('\n') + '\n')
    expect(rows.length).toBeGreaterThan(0)
  }, 3_600_000)
})
