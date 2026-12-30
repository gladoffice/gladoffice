// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Editor } from '@tiptap/core'
import { latexToMathML } from '@gladoffice/math-latex/parse'
import type { StringKey } from '@gladoffice/docs-core/i18n/locale'
import { equationBlockJson, inlineEquationNodeJson } from '@gladoffice/docs-core/editor/equation'
import { cellOf, insertBlock, insertInline } from '@gladoffice/docs-core/editor/place'

/** Built-in equation library (the common preset set for the "Insert Equation" dropdown) */
export const BUILTIN_EQUATIONS: Array<{ nameKey: StringKey; latex: string }> = [
  { nameKey: 'appEqCircleArea', latex: 'A = \\pi r^2' },
  {
    nameKey: 'appEqBinomial',
    latex: '(x+a)^n = \\sum_{k=0}^{n} \\binom{n}{k} x^k a^{n-k}',
  },
  {
    nameKey: 'appEqSumExpansion',
    latex: '(1+x)^n = 1 + \\frac{nx}{1!} + \\frac{n(n-1)x^2}{2!} + \\cdots',
  },
  {
    nameKey: 'appEqFourier',
    latex:
      'f(x) = a_0 + \\sum_{n=1}^{\\infty} \\left( a_n \\cos \\frac{n\\pi x}{L} + b_n \\sin \\frac{n\\pi x}{L} \\right)',
  },
  { nameKey: 'appEqPythagorean', latex: 'a^2 + b^2 = c^2' },
  {
    nameKey: 'appEqQuadratic',
    latex: 'x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}',
  },
  {
    nameKey: 'appEqTaylor',
    latex:
      'e^x = 1 + \\frac{x}{1!} + \\frac{x^2}{2!} + \\frac{x^3}{3!} + \\cdots, -\\infty < x < \\infty',
  },
  {
    nameKey: 'appEqTrigIdentity',
    latex:
      '\\sin \\alpha \\pm \\sin \\beta = 2 \\sin \\frac{1}{2} (\\alpha \\pm \\beta) \\cos \\frac{1}{2} (\\alpha \\mp \\beta)',
  },
]

/** Build an equation block from LaTeX and insert it (protected block, genXml goes through the
 *  save path); a table cell holds it in a line */
export function insertEquationFromLatex(editor: Editor, latex: string): void {
  if (!editor.schema.nodes.docProtected) return
  if (editor.isDestroyed || !editor.isEditable) return
  if (cellOf(editor.state)) insertInlineEquationFromLatex(editor, latex)
  else insertBlock(editor, equationBlockJson(latex))
}

/** Insert an inline equation at the cursor that flows with the text */
export function insertInlineEquationFromLatex(editor: Editor, latex: string): void {
  if (!editor.schema.nodes.docInlineMath) return
  if (editor.isDestroyed || !editor.isEditable) return
  insertInline(editor, inlineEquationNodeJson(latex))
}

/** Equation re-edit target (inline = inline node; block = standalone protected equation block) */
export interface MathEditTarget {
  pos: number
  latex: string
  kind: 'inline' | 'block'
  /** which equation of a block that holds several */
  index?: number
}

/** the preview's MathML, or the error that stops it (said with latexErrorText); null for nothing typed */
export const equationPreview = latexToMathML
