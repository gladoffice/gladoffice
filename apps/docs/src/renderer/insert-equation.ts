// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: extract pure equation insertion and gallery definitions from EquationModal.tsx.
import type { Editor } from '@tiptap/core'
import { latexToOmml, ommlToMathML } from '@gladoffice/docx-engine'
import type { StringKey } from '@gladoffice/docs-core/i18n/locale'
import { equationBlockJson, inlineEquationNodeJson } from '@gladoffice/docs-core/editor/equation'
/** Built-in equation library (the common preset set for the "Insert Equation" dropdown) */
export const BUILTIN_EQUATIONS: Array<{ name: string; nameKey: StringKey; latex: string }> = [
  { name: 'Area of Circle', nameKey: 'appEqCircleArea', latex: 'A = \\pi r^2' },
  {
    name: 'Binomial Theorem',
    nameKey: 'appEqBinomial',
    latex: '(x+a)^n = \\sum_{k=0}^{n} \\binom{n}{k} x^k a^{n-k}',
  },
  {
    name: 'Expansion of a Sum',
    nameKey: 'appEqSumExpansion',
    latex: '(1+x)^n = 1 + \\frac{nx}{1!} + \\frac{n(n-1)x^2}{2!} + \\cdots',
  },
  {
    name: 'Fourier Series',
    nameKey: 'appEqFourier',
    latex:
      'f(x) = a_0 + \\sum_{n=1}^{\\infty} \\left( a_n \\cos \\frac{n\\pi x}{L} + b_n \\sin \\frac{n\\pi x}{L} \\right)',
  },
  { name: 'Pythagorean Theorem', nameKey: 'appEqPythagorean', latex: 'a^2 + b^2 = c^2' },
  {
    name: 'Quadratic Formula',
    nameKey: 'appEqQuadratic',
    latex: 'x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}',
  },
  {
    name: 'Taylor Expansion',
    nameKey: 'appEqTaylor',
    latex:
      'e^x = 1 + \\frac{x}{1!} + \\frac{x^2}{2!} + \\frac{x^3}{3!} + \\cdots, -\\infty < x < \\infty',
  },
  {
    name: 'Trig Identity',
    nameKey: 'appEqTrigIdentity',
    latex:
      '\\sin \\alpha \\pm \\sin \\beta = 2 \\sin \\frac{1}{2} (\\alpha \\pm \\beta) \\cos \\frac{1}{2} (\\alpha \\mp \\beta)',
  },
]

/** Build an equation block from LaTeX and insert it (protected block, genXml goes through the save path) */
export function insertEquationFromLatex(editor: Editor, latex: string): void {
  if (!editor.schema.nodes.docProtected) return
  if (editor.isDestroyed || !editor.isEditable) return
  editor.chain().focus().insertContent(equationBlockJson(latex)).run()
}

/** Insert an inline equation at the cursor that flows with the text */
export function insertInlineEquationFromLatex(editor: Editor, latex: string): void {
  if (!editor.schema.nodes.docInlineMath) return
  if (editor.isDestroyed || !editor.isEditable) return
  editor.chain().focus().insertContent(inlineEquationNodeJson(latex)).run()
}

/** Equation re-edit target (inline = inline node; block = standalone protected equation block) */
export interface MathEditTarget {
  pos: number
  latex: string
  kind: 'inline' | 'block'
}

export function equationPreview(latex: string): { mathml: string } | { error: string } | null {
  if (!latex.trim()) return null
  try {
    const mathml = ommlToMathML(`<m:oMath>${latexToOmml(latex)}</m:oMath>`)
    return mathml ? { mathml } : { error: '' }
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) }
  }
}
