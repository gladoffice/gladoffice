// SPDX-License-Identifier: Apache-2.0
// design_check on what the editor itself makes (docs/spec/agent-editors.md).
import { describe, expect, it } from 'vitest'
import { createChart } from '../chart/data'
import { createMedia } from '../media/media'
import { createDocument, createText } from '../utils/factory'
import { createTable } from '../utils/table'
import { checkDesign } from './validate'

describe('design_check', () => {
  it('a deck with a table, a chart and a video passes design_check', () => {
    const doc = createDocument({ width: 1920, height: 1080 })
    doc.kind = 'deck'
    doc.pages[0]!.elements.push(
      createTable({ rows: 2, cols: 2, x: 100, y: 100, width: 400, height: 200 }),
      createChart({ x: 600, y: 100, width: 600, height: 400 }),
      createMedia({ kind: 'video', src: 'data:video/mp4;base64,AAAA', mimeType: 'video/mp4' }),
    )
    expect(checkDesign(doc)).toEqual({ errors: [], warnings: [] })
  })

  it('a design may use a device font with a warning; a template may not', () => {
    const doc = createDocument({ width: 1920, height: 1080 })
    doc.pages[0]!.elements.push(createText({ text: 'Agenda', fontFamily: 'Segoe UI' }))
    for (const kind of ['deck', 'design', 'site', 'app'] as const) {
      doc.kind = kind
      const verdict = checkDesign(doc)
      expect(verdict.errors, kind).toEqual([])
      expect(verdict.warnings.join(), kind).toMatch(/"Segoe UI" is not an GladOffice font/)
    }
  })
})
