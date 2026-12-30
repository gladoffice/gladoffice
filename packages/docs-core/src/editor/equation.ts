// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import {
  displayMathAlign,
  mathParagraphXml,
  mathTokensOf,
  type FormulaDisplay,
} from '@gladoffice/docx-engine'
import { ommlFragmentsOf, ommlToMathML } from '@gladoffice/math-latex'
import { t } from '../i18n/locale'
import type { PmNode } from './convert'

type LatexParser = typeof import('@gladoffice/math-latex/parse')
let parser: LatexParser | null = null

/**
 * The LaTeX parser loads right after the editor, outside Docs' first open
 * (docs/spec/equations.md, The LaTeX subset): building an equation from LaTeX needs it.
 * Callers that can run before it has arrived (opening a Markdown file, an AI tool call,
 * the CLI) await this first; AutoCorrect simply waits for it.
 */
export const latexParserReady: Promise<void> = import('@gladoffice/math-latex/parse').then(
  (module) => {
    parser = module
  },
)

/** whether equations can be built from LaTeX yet */
export const latexParserLoaded = (): boolean => parser !== null

function latexToOmml(latex: string): string {
  if (!parser) throw new Error('The LaTeX reader is still loading. Try again in a moment.')
  return parser.latexToOmml(latex)
}

/**
 * A formula's LaTeX (docs/spec/equations.md, 2): the LaTeX the editor made it from, else
 * read from its OMML; null while the reader is loading or when the OMML has no LaTeX form.
 */
function latexOf(latex: unknown, omml: unknown): string | null {
  if (typeof latex === 'string' && latex) return latex
  if (!parser || typeof omml !== 'string' || !omml) return null
  return parser.ommlToLatex(omml)
}

/** a display equation's LaTeX (`formulaDisplay`) */
export const formulaLatex = (
  formula: { latex?: string | null; omml?: string | null } | null | undefined,
): string | null => latexOf(formula?.latex, formula?.omml)

/** an inline equation's LaTeX (`docInlineMath` attributes) */
export const inlineMathLatex = (attrs: Record<string, unknown> | null | undefined): string | null =>
  latexOf(attrs?.latex, attrs?.omml)

interface EquationSource {
  latex?: string | null
  omml?: string | null
  tokens?: string[]
}

/** each equation of a formula: a Word paragraph can hold several, which have no LaTeX together */
export function equationsOf(formula: EquationSource): EquationSource[] {
  const each = formula.latex ? [] : ommlFragmentsOf(formula.omml ?? '')
  return each.length > 1 ? each.map((omml) => ({ omml, tokens: mathTokensOf(omml) })) : [formula]
}

/**
 * MathML of an equation in a paragraph: inline, unless its m:oMathPara makes it a display one
 * or it is `alone`, with no text beside it
 */
export function inlineMathML(omml: string, alone = false): string {
  const mathml = ommlToMathML(omml)
  return alone || displayMathAlign(omml)
    ? mathml
    : mathml.replace(/ display="block"/g, ' display="inline"')
}

/** `xml` with its equations `was` (in order) replaced by `now`; null when one is not in it */
export function replaceEquations(xml: string, was: string[], now: string[]): string | null {
  let out = ''
  let at = 0
  for (const [i, equation] of was.entries()) {
    const found = xml.indexOf(equation, at)
    if (found < 0) return null
    out += xml.slice(at, found) + now[i]
    at = found + equation.length
  }
  return out + xml.slice(at)
}

/** `omml` with one of its equations replaced by `made`, what stands around it kept */
function withEquation(omml: string, index: number, made: string): string {
  const was = ommlFragmentsOf(omml)
  const now = was.map((equation, i) => {
    if (i !== index) return equation
    // Word puts the break between two equations of an m:oMathPara in the last run of the first
    const lineEnd =
      /<m:r(?=[\s>])(?:(?!<\/m:r>|<m:t[\s>])[\s\S])*<w:br\b[^>]*\/><\/m:r>(?=<\/m:oMath>$)/
    return made.replace(/(?=<\/m:oMath>$)/, () => lineEnd.exec(equation)?.[0] ?? '')
  })
  return replaceEquations(omml, was, now) ?? made
}

/**
 * Atomic inline formula node built from LaTeX (throws on unsupported syntax).
 * Flows with paragraph text; saves as a Run.math (<m:oMath> emitted verbatim).
 */
export function inlineEquationNodeJson(latex: string): PmNode {
  const inner = latexToOmml(latex)
  const omml = `<m:oMath>${inner}</m:oMath>`
  return {
    type: 'docInlineMath',
    attrs: {
      omml,
      mathml: inlineMathML(omml),
      latex: latex.trim(),
      text: mathTokensOf(omml).join(''),
    },
  }
}

/** `docInlineMath` attributes with new LaTeX; a display equation keeps its m:oMathPara */
export function editedInlineEquationAttrs(
  attrs: Record<string, unknown>,
  latex: string,
): Record<string, unknown> {
  const made = inlineEquationNodeJson(latex).attrs!
  const omml = withEquation(String(attrs.omml), 0, String(made.omml))
  return { ...made, omml, mathml: inlineMathML(omml) }
}

/**
 * The display equation block `attrs` belongs to, with new LaTeX for one of its equations. One
 * from the file keeps its place in it, so the save replaces the equation alone
 * (formulaXmlPatch) and the paragraph's alignment, style and bookmarks stay.
 */
export function editedEquationBlockJson(
  attrs: Record<string, unknown>,
  latex: string,
  index = 0,
): PmNode {
  const made = equationBlockJson(latex)
  if (attrs.docxIndex == null) return made
  const formula = attrs.formulaDisplay as FormulaDisplay
  const { omml: equation, latex: source } = made.attrs!.formulaDisplay as FormulaDisplay
  const omml = withEquation(formula.omml ?? '', index, equation!)
  const alone = ommlFragmentsOf(omml).length === 1
  const tokens = mathTokensOf(omml)
  return {
    type: made.type,
    attrs: {
      ...attrs,
      previewText: alone ? source : tokens.join(''),
      formulaDisplay: {
        ...formula,
        tokens,
        mathml: ommlToMathML(omml),
        omml,
        latex: alone ? source : undefined,
      },
    },
  }
}

/**
 * Protected display-equation block built from LaTeX (throws on syntax outside
 * the supported subset). Shared by the insert dialog/gallery and the AI
 * <formula> tag; genXml carries the OMML through the save path.
 */
export function equationBlockJson(latex: string): PmNode {
  const omml = latexToOmml(latex)
  return {
    type: 'docProtected',
    attrs: {
      docxIndex: null,
      blockType: 'passthrough',
      label: t('editorEquation'),
      previewText: latex.trim(),
      genXml: mathParagraphXml(omml),
      formulaDisplay: {
        tokens: mathTokensOf(omml),
        mathml: ommlToMathML(`<m:oMath>${omml}</m:oMath>`),
        omml: `<m:oMath>${omml}</m:oMath>`,
        latex: latex.trim(),
      },
    },
  }
}
