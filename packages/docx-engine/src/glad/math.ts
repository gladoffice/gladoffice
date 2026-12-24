// SPDX-License-Identifier: Apache-2.0
// Our converters are @gladoffice/math-latex (docs/spec/equations.md); the ones in upstream's
// math.ts are not used.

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
