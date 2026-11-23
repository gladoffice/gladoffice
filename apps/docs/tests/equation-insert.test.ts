// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { Editor } from '@tiptap/core'
import { parseDocx, saveDocx } from '@gladoffice/docx-engine'
import { describe, expect, it } from 'vitest'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { BUILTIN_EQUATIONS, insertEquationFromLatex } from '../src/renderer/insert-equation'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '@gladoffice/docs-core/editor/convert'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'

async function openDoc(): Promise<{
  editor: Editor
  parsed: Awaited<ReturnType<typeof parseDocx>>
}> {
  const source = await buildDocx({ bodyXml: '<w:p><w:r><w:t>hello</w:t></w:r></w:p>' })
  const parsed = await parseDocx(source)
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: blocksToPmDoc(parsed.blocks) as never,
  })
  return { editor, parsed }
}

describe('equation insertion', () => {
  it('inserts a display equation that renders native MathML in the editor', async () => {
    const { editor } = await openDoc()
    insertEquationFromLatex(editor, 'x = \\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}')

    const host = editor.view.dom.querySelector('.doc-formula-math')
    expect(host).not.toBeNull()
    expect(host!.innerHTML).toContain('<mfrac>')
    expect(host!.innerHTML).toContain('<msqrt>')
    // the editable token strip exists alongside as the edit-mode fallback
    expect(editor.view.dom.querySelectorAll('.doc-formula-token').length).toBeGreaterThan(0)
    editor.destroy()
  })

  it('saves the inserted equation and reparses it as a formula block', async () => {
    const { editor, parsed } = await openDoc()
    insertEquationFromLatex(editor, 'a^2 + b^2 = c^2')

    const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
    expect(plan.changedCount).toBe(1)
    const bytes = await saveDocx(parsed, plan.saveBlocks)
    const reparsed = await parseDocx(bytes)

    const formulaBlock = reparsed.blocks.find((b) => b.formulaDisplay)
    expect(formulaBlock).toBeDefined()
    expect(formulaBlock!.formulaDisplay!.mathml).toContain('<msup>')
    expect(formulaBlock!.formulaDisplay!.tokens.join('')).toContain('=')
    editor.destroy()
  })

  it('every builtin gallery equation converts without error', async () => {
    const { editor } = await openDoc()
    const expected = {
      appEqCircleArea: 'msup',
      appEqBinomial: 'mfrac',
      appEqSumExpansion: 'mfrac',
      appEqFourier: 'msub',
      appEqPythagorean: 'msup',
      appEqQuadratic: 'msqrt',
      appEqTaylor: 'mfrac',
      appEqTrigIdentity: 'mfrac',
    }
    for (const [index, eq] of BUILTIN_EQUATIONS.entries()) {
      insertEquationFromLatex(editor, eq.latex)
      const formulas = editor.view.dom.querySelectorAll('.doc-formula-math')
      expect(formulas, eq.nameKey).toHaveLength(index + 1)
      const expectedTag = expected[eq.nameKey as keyof typeof expected]
      expect(expectedTag, eq.nameKey).toBeDefined()
      let equation: HTMLElement | undefined
      editor.state.doc.forEach((node, offset) => {
        if (node.attrs.formulaDisplay?.latex === eq.latex)
          equation = editor.view.nodeDOM(offset) as HTMLElement
      })
      expect(
        equation?.querySelector(`.doc-formula-math ${expectedTag}`),
        eq.nameKey,
      ).toBeInstanceOf(Element)
    }
    editor.destroy()
  })
})
