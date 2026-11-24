// SPDX-License-Identifier: Apache-2.0
/**
 * A floating table rendered in flow (no room beside it) keeps its w:tblpX
 * (docs-word-fidelity.md section 9).
 */
import { Editor } from '@tiptap/core'
import { describe, expect, it } from 'vitest'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'

const cell = { type: 'docTableCell', content: [{ type: 'docParagraph' }] }
const row = { type: 'docTableRow', content: [cell] }
const editor = new Editor({ element: document.createElement('div'), extensions: editorExtensions })

function styleOf(attrs: Record<string, unknown>): string {
  const table = editor.schema.nodeFromJSON({ type: 'docTable', attrs, content: [row] })
  const [, a] = editor.schema.nodes.docTable.spec.toDOM!(table) as [string, Record<string, string>]
  return a.style ?? ''
}

// tdf109053: tblpX=579 from the page edge, tblW 10910 on a 9072-twip text column
const wideFloat = {
  tblFloat: null,
  tblFloatSource: 'left',
  tblFloatSuppressed: true,
  tblFloatHorzAnchor: 'page',
  tblFloatVertAnchor: 'text',
  tblFloatXTwips: 579,
  widthPx: 10910 / 15,
}

describe('in-flow floating table at its page-relative X', () => {
  it('a wide floating table anchored to the page starts at its tblpX and keeps its width', () => {
    const style = styleOf(wideFloat)
    expect(style).toContain(
      'margin-left:max(calc(0px - var(--doc-margin-left,0px)),calc(38.6px - var(--doc-margin-left,0px)))',
    )
    // the spill allowance grows by the distance pulled into the left margin
    expect(style).toContain(
      'width:min(727.3333333333334px,calc(var(--doc-content-w,100%) + var(--doc-margin-right,0px) - (calc(38.6px - var(--doc-margin-left,0px)))))',
    )
  })

  it('a margin-anchored floating table in flow moves by its tblpX', () => {
    const style = styleOf({ ...wideFloat, tblFloatHorzAnchor: 'margin', tblFloatXTwips: 300 })
    expect(style).toContain('margin-left:max(calc(0px - var(--doc-margin-left,0px)),20.0px)')
  })

  it('a table without tblpPr keeps its plain width cap', () => {
    const style = styleOf({ widthPx: 10910 / 15 })
    expect(style).not.toContain('margin-left')
    expect(style).toContain(
      'width:min(727.3333333333334px,calc(var(--doc-content-w,100%) + var(--doc-margin-right,0px)))',
    )
  })
})
