// SPDX-License-Identifier: Apache-2.0
/**
 * LaTeX ↔ OMML ↔ MathML for every editor's equations (docs/spec/equations.md): Docs,
 * Slides and Sheets, the AI ops and the CLI all go through these three converters.
 */
import { rowXml } from './ast'
import { parseLatex } from './latex-parser'
import { ommlToMathML } from './omml-to-mathml'

export { LatexError, type LatexErrorCode } from './errors'
export { ommlToLatex } from './omml-to-latex'
export { ommlToMathML } from './omml-to-mathml'
export { ommlFragmentsOf } from './omml-tree'

/**
 * Strip the math delimiters people paste with their LaTeX ($…$, $$…$$, \(…\), \[…\]);
 * returns the formula and the offset of its first character in `latex`.
 */
function unwrap(latex: string): { body: string; offset: number } {
  const m = /^(\s*)(\$\$|\$|\\\(|\\\[)([\s\S]*?)(\$\$|\$|\\\)|\\\])\s*$/.exec(latex)
  const pairs: Record<string, string> = { $$: '$$', $: '$', '\\(': '\\)', '\\[': '\\]' }
  if (m && pairs[m[2]!] === m[4]) return { body: m[3]!, offset: m[1]!.length + m[2]!.length }
  return { body: latex, offset: 0 }
}

/**
 * The OMML for a LaTeX formula: the children of <m:oMath>. Throws LatexError, with the
 * offset of the problem in `latex`, when the formula cannot be read.
 */
export function latexToOmml(latex: string): string {
  const { body, offset } = unwrap(latex)
  if (offset === 0) return rowXml(parseLatex(latex))
  // offsets stay in the caller's string: parse with the delimiters blanked out
  const padded = ' '.repeat(offset) + body
  return rowXml(parseLatex(padded))
}

/** a formula as MathML for a preview, or the LatexError that stops it; null for nothing typed */
export function latexToMathML(
  latex: string,
): { mathml: string } | { error: import('./errors').LatexError | Error } | null {
  if (!latex.trim()) return null
  try {
    const mathml = ommlToMathML(`<m:oMath>${latexToOmml(latex)}</m:oMath>`)
    return mathml ? { mathml } : { error: new Error('Nothing to draw') }
  } catch (error) {
    return { error: error instanceof Error ? error : new Error(String(error)) }
  }
}
