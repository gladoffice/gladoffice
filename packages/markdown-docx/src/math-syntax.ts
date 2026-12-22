// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice. Moved from apps/markdown (renderer/editor/mathSyntax.ts) for the
// Code & Text Markdown preview, then here so its worker lexes formulas the same way.
/**
 * Stricter inline math than the upstream default (`$...$` with any content):
 * the content must not start or end with whitespace, the closing `$` must not
 * be followed by a digit, and `<amount> <words> <amount>` prose (`$5 and
 * 10$`) is currency rather than a formula; any operator or symbol between the
 * amounts (`$2 + 3$`, `$3 \times 4$`) keeps it math. An escaped dollar never
 * delimits: it may stand inside the content (`$\text{5\$} + x$`), which may not
 * end in a backslash (`$5\$` is not a
 * formula with a literal `$`, it is not a formula at all), and the closing `$`
 * is not one of a run (`$x$$` is currency-adjacent prose, not `$x$` followed by
 * a stray dollar).
 */
// sticky: it matches at the given position only, so a `$` with no formula after it never
// searches the rest of the document (a price list was quadratic)
const INLINE_MATH_RE = /\$(?!\s)((?:\\\$|[^$\n])*[^\\\s$])\$(?![$\d])/y
const CURRENCY_SPAN_RE = /^\d[\d.,]*(?:\s+[\p{L}\p{N}]+)*\s+\d[\d.,]*$/u

/** An escaped dollar ("costs \$5") never opens a formula, so the tokenizer has to
 * start at the first unescaped one instead of the first `$` in the source. */
const UNESCAPED_DOLLAR_RE = /(?<!\\)(?:\\\\)*\$/g

/** the first unescaped `$` at or after `from`, or -1 */
function unescapedDollarFrom(src: string, from: number): number {
  UNESCAPED_DOLLAR_RE.lastIndex = from
  const match = UNESCAPED_DOLLAR_RE.exec(src)
  return match ? match.index + match[0].length - 1 : -1
}

export function strictInlineMathStart(src: string): number {
  return unescapedDollarFrom(src, 0)
}

function inlineMathAt(src: string, at: number): { raw: string; latex: string } | undefined {
  INLINE_MATH_RE.lastIndex = at
  const match = INLINE_MATH_RE.exec(src)
  if (!match || CURRENCY_SPAN_RE.test(match[1])) return undefined
  return { raw: match[0], latex: match[1].trim() }
}

export function matchInlineMath(src: string): { raw: string; latex: string } | undefined {
  return inlineMathAt(src, 0)
}

export function blockMathStart(src: string): number {
  return src.search(/^\$\$/m)
}

export function matchBlockMath(src: string): { raw: string; latex: string } | undefined {
  const match = /^\$\$([\s\S]+?)\$\$[ \t]*(?:\n|$)/.exec(src)
  return match ? { raw: match[0], latex: match[1]!.trim() } : undefined
}

/** true when the text, written back as-is, would tokenize a `$...$` or `$$...$$` span */
export function containsMathSyntax(text: string): boolean {
  for (let i = unescapedDollarFrom(text, 0); i >= 0; i = unescapedDollarFrom(text, i + 1)) {
    if (text.startsWith('$$', i) || inlineMathAt(text, i)) return true
  }
  return false
}
