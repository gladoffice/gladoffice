// SPDX-License-Identifier: Apache-2.0
// Insert › Equation (docs/spec/editors.md, Equations): LaTeX through the Docs pipeline
// (LaTeX → OMML → MathML), drawn by the browser and kept as a transparent picture.
import { latexToOmml, ommlToMathML } from '@gladoffice/docx-engine/math'

/** PowerPoint's common formulas */
export const EQUATION_PRESETS = [
  'A = \\pi r^2',
  'a^2 + b^2 = c^2',
  'x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}',
  '(x+a)^n = \\sum_{k=0}^{n} \\binom{n}{k} x^k a^{n-k}',
  'e^x = 1 + \\frac{x}{1!} + \\frac{x^2}{2!} + \\frac{x^3}{3!} + \\cdots',
  '\\sin \\alpha \\pm \\sin \\beta = 2 \\sin \\frac{1}{2}(\\alpha \\pm \\beta) \\cos \\frac{1}{2}(\\alpha \\mp \\beta)',
]

/** the font the formula is drawn in, and its size in CSS px */
export const MATH_FONT = "'STIX Two Math', 'Cambria Math', 'Latin Modern Math', serif"
export const MATH_PX = 40
/** glyphs (radicals, large operators) can paint slightly outside their box */
export const MATH_PAD = 6

/** the formula as MathML, or what is wrong with it; null for nothing typed */
export function mathml(latex: string): { mathml: string } | { error: string } | null {
  if (!latex.trim()) return null
  try {
    const out = ommlToMathML(`<m:oMath>${latexToOmml(latex)}</m:oMath>`)
    return out ? { mathml: out } : { error: latex }
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) }
  }
}

/**
 * MathML drawn into a PNG of `width` × `height` CSS px (at twice that), black on
 * transparent: equations are document content, the same in both themes.
 */
export function rasterizeMathml(markup: string, width: number, height: number): Promise<string> {
  const namespaced = markup.replace(
    /<math(?=[\s>])/g,
    '<math xmlns="http://www.w3.org/1998/Math/MathML"',
  )
  const style =
    `font-family:${MATH_FONT};font-size:${MATH_PX}px;color:#000;` +
    `display:inline-block;padding:${MATH_PAD}px`
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width * 2}" height="${height * 2}" ` +
    `viewBox="0 0 ${width} ${height}"><foreignObject width="${width}" height="${height}">` +
    `<div xmlns="http://www.w3.org/1999/xhtml" style="${style}">${namespaced}</div>` +
    '</foreignObject></svg>'
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = width * 2
      canvas.height = height * 2
      const context = canvas.getContext('2d')
      if (!context) return reject(new Error('no 2d canvas'))
      context.drawImage(image, 0, 0, canvas.width, canvas.height)
      resolve(canvas.toDataURL('image/png'))
    }
    image.onerror = () => reject(new Error('the equation could not be drawn'))
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  })
}
