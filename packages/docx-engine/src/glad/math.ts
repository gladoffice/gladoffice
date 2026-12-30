// SPDX-License-Identifier: Apache-2.0
// Our converters are @gladoffice/math-latex (docs/spec/equations.md); the ones in upstream's
// math.ts are not used.
import { serializeXNode, type XNode } from '../xml-utils'

/** one m:oMath of a display equation with the wrapper that makes it one, its own properties
 * (`m:oMathParaPr`: the alignment) included */
export const inMathPara = (omml: string, pr: XNode | undefined): string =>
  `<m:oMathPara>${pr ? serializeXNode(pr) : ''}${omml}</m:oMathPara>`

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
