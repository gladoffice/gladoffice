// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * OMML (Office Math Markup) <-> display / authoring support.
 *
 * The converters (LaTeX -> OMML, OMML -> LaTeX, OMML -> MathML) live in
 * @gladoffice/math-latex (docs/spec/equations.md); this module keeps the paragraph-level
 * helpers and re-exports the OMML readers under their old names. LaTeX -> OMML is
 * `@gladoffice/math-latex/parse` only, so that Docs' first open never carries the parser.
 */
export { LatexError, ommlFragmentsOf, ommlToLatex, ommlToMathML } from '@gladoffice/math-latex'

/**
 * Alignment of a display equation (the first m:oMathParaPr/m:jc): left/right as given,
 * center and centerGroup (Word's default) centred; undefined when there is no oMathPara.
 */
export function displayMathAlign(xml: string): 'left' | 'center' | 'right' | undefined {
  if (!xml.includes('<m:oMathPara')) return undefined
  const jc = /<m:oMathParaPr\b[\s\S]*?<m:jc\b[^>]*\bm:val="([^"]+)"[\s\S]*?<\/m:oMathParaPr>/.exec(
    xml,
  )?.[1]
  return jc === 'left' || jc === 'right' ? jc : 'center'
}

/** visible <m:t> leaf texts in document order (the editable formula tokens) */
export function mathTokensOf(xml: string): string[] {
  const tokens: string[] = []
  const re = /<m:t(?:\s[^>]*)?>([\s\S]*?)<\/m:t>/g
  let match: RegExpExecArray | null
  while ((match = re.exec(xml)) !== null) {
    tokens.push(
      match[1]
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&amp;/g, '&'),
    )
  }
  return tokens
}

/** OMML for a display formula paragraph created by the editor */
export function mathParagraphXml(
  omml: string,
  align: 'left' | 'center' | 'right' = 'center',
): string {
  const jc = align === 'center' ? '' : `<w:pPr><w:jc w:val="${align}"/></w:pPr>`
  return (
    `<w:p>${jc}<m:oMathPara><m:oMathParaPr><m:jc m:val="${align === 'center' ? 'center' : align}"/></m:oMathParaPr>` +
    `<m:oMath>${omml}</m:oMath></m:oMathPara></w:p>`
  )
}
