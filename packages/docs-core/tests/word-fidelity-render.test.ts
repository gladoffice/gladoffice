// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-word-fidelity.md: how the canvas draws the display models the engine
// builds for Word constructs the fidelity review found wrong.
import { afterEach, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import type { Block, DiagramDisplay } from '@gladoffice/docx-engine'
import { editorExtensions } from '../src/editor/extensions'
import { blocksToPmDoc } from '../src/editor/convert'

;(globalThis as { ClipboardEvent?: unknown }).ClipboardEvent ??= class extends Event {}

const editors: Editor[] = []
afterEach(() => {
  for (const e of editors.splice(0)) e.destroy()
  document.body.replaceChildren()
})

function render(blocks: Block[]): HTMLElement {
  const element = document.body.appendChild(document.createElement('div'))
  const e = new Editor({ element, extensions: editorExtensions })
  editors.push(e)
  e.commands.setContent(blocksToPmDoc(blocks) as never)
  return e.view.dom
}

const TEXT = 'Lorem ipsum dolor sit amet.'

function smartArt(diagram: Partial<DiagramDisplay>): Block {
  return {
    type: 'passthrough',
    label: 'SmartArt',
    docxIndex: 0,
    previewText: `${TEXT}\nNunc`,
    strayRuns: [{ text: TEXT }],
    diagramDisplay: {
      widthPx: 218,
      heightPx: 118,
      shapes: [{ xPx: 0, yPx: 0, wPx: 100, hPx: 50, fillHex: '808080', texts: ['Nunc'] }],
      offsetXEmu: 3657600,
      offsetYEmu: 55245,
      ...diagram,
    },
  } as Block
}

it('a square-wrapped SmartArt floats beside its paragraph text', () => {
  const dom = render([smartArt({ wrapSide: 'right', wrapEdgePx: 0, wrapGapPx: 12 })])
  const block = dom.querySelector('.doc-protected-textboxes.doc-protected-wrapside')!
  expect(block).not.toBeNull()
  const side = block.querySelector<HTMLElement>(':scope > .doc-textbox-side')!
  expect(side.style.float).toBe('right')
  expect(side.querySelector('.doc-diagram')).not.toBeNull()
  // the float comes first so the text lines wrap beside it
  const stray = block.querySelector(':scope > .doc-textbox-stray')!
  expect(stray.textContent).toBe(TEXT)
  expect(side.compareDocumentPosition(stray) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

it('a wrapNone SmartArt overlays its paragraph text, which keeps its line', () => {
  const dom = render([smartArt({ floating: true })])
  const block = dom.querySelector('.doc-protected-floating.doc-protected-floating-stray')!
  expect(block).not.toBeNull()
  expect(block.querySelector('.doc-textbox-stray')?.textContent).toBe(TEXT)
  const diagram = block.querySelector<HTMLElement>('.doc-diagram')!
  expect(diagram.style.position).toBe('absolute')
  expect(diagram.style.left).toBe('384px')
})

it('a paragraph holding only a SET field is an empty line, not a chip', () => {
  const dom = render([
    {
      type: 'passthrough',
      label: 'Field (SET)',
      docxIndex: 0,
      previewText: '99',
      fieldDisplay: { kind: 'text', left: '' },
    } as Block,
  ])
  const field = dom.querySelector('.doc-protected-field .doc-field-text')!
  expect(field).not.toBeNull()
  expect(field.textContent).toBe('')
  expect(field.querySelector('br')).not.toBeNull()
})
