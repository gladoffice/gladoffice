// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { mathParagraphXml, mathTokensOf, ommlToMathML } from '@gladoffice/docx-engine'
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

/**
 * Protected display-equation block built from LaTeX (throws on syntax outside
 * the supported subset). Shared by the insert dialog/gallery and the AI
 * <formula> tag; genXml carries the OMML through the save path.
 */
/** MathML for inline flow (ommlToMathML emits display="block" for equations) */
export function inlineMathML(omml: string): string {
  return ommlToMathML(omml).replace(/ display="block"/g, ' display="inline"')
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

/**
 * The display equation `attrs` belongs to, with new LaTeX. One from the file keeps its place
 * in it, so the save replaces the equation alone (formulaXmlPatch) and the paragraph's
 * alignment, style and bookmarks stay.
 */
export function editedEquationBlockJson(attrs: Record<string, unknown>, latex: string): PmNode {
  const made = equationBlockJson(latex)
  if (attrs.docxIndex == null) return made
  const { previewText, formulaDisplay } = made.attrs!
  return {
    type: made.type,
    attrs: {
      ...attrs,
      previewText,
      formulaDisplay: { ...(attrs.formulaDisplay as object), ...(formulaDisplay as object) },
    },
  }
}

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
