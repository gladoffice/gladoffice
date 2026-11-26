// SPDX-License-Identifier: Apache-2.0
import { ommlToLatex } from '@gladoffice/math-latex'

/**
 * An equation's LaTeX: the editor's own, else read from a file's OMML, which opening a file
 * no longer does (docs/spec/equations.md, 2). For `formulaDisplay` and `docInlineMath` attrs.
 */
export function formulaLatexOf(
  formula: { latex?: unknown; omml?: unknown } | null | undefined,
): string | null {
  if (typeof formula?.latex === 'string' && formula.latex) return formula.latex
  return typeof formula?.omml === 'string' && formula.omml ? ommlToLatex(formula.omml) : null
}
