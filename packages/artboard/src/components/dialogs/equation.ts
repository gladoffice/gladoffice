// SPDX-License-Identifier: Apache-2.0
// Insert › Equation (docs/spec/editors.md, Equations): LaTeX through the Docs pipeline
// (LaTeX → OMML → MathML), drawn by the browser and kept as a transparent picture.
import { latexToMathML } from '@gladoffice/math-latex/parse'
import { MATH_STACK, mathPictureCss, useMathFont } from '@gladoffice/fonts'
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import { canvasAtTwice } from '../../utils/canvasAtTwice'

/** PowerPoint's common formulas */
export const EQUATION_PRESETS = [
  'A = \\pi r^2',
  'a^2 + b^2 = c^2',
  'x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}',
  '(x+a)^n = \\sum_{k=0}^{n} \\binom{n}{k} x^k a^{n-k}',
  'e^x = 1 + \\frac{x}{1!} + \\frac{x^2}{2!} + \\frac{x^3}{3!} + \\cdots',
  '\\sin \\alpha \\pm \\sin \\beta = 2 \\sin \\frac{1}{2}(\\alpha \\pm \\beta) \\cos \\frac{1}{2}(\\alpha \\mp \\beta)',
]

/** the font the formula is drawn in (as Docs draws equations), and its size in CSS px */
export const MATH_FONT = MATH_STACK
export const MATH_PX = 40
/** glyphs (radicals, large operators) can paint slightly outside their box */
export const MATH_PAD = 6

/** the formula as MathML, or what is wrong with it; null for nothing typed */
export function mathml(latex: string): ReturnType<typeof latexToMathML> {
  const out = latexToMathML(latex)
  // the browser's own `math { font-family: math }` would skip MATH_FONT
  return out && 'mathml' in out
    ? { mathml: out.mathml.replace(/<math(?=[\s>])/g, '<math style="font-family:inherit"') }
    : out
}

/**
 * The picture's SVG: MathML in a foreignObject (namespaced: the subtree is parsed as XML)
 * at twice the size, with `fontCss` (the inlined math font, or '') for a page that drew
 * the preview in a web font the data: SVG would not see.
 */
export function equationSvg(markup: string, width: number, height: number, fontCss: string) {
  const namespaced = markup.replace(
    /<math(?=[\s>])/g,
    '<math xmlns="http://www.w3.org/1998/Math/MathML"',
  )
  const style =
    `font-family:${MATH_FONT};font-size:${MATH_PX}px;color:#000;` +
    `display:inline-block;padding:${MATH_PAD}px`
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width * 2}" height="${height * 2}" ` +
    `viewBox="0 0 ${width} ${height}">${fontCss ? `<style>${fontCss}</style>` : ''}` +
    `<foreignObject width="${width}" height="${height}">` +
    `<div xmlns="http://www.w3.org/1999/xhtml" style="${style}">${namespaced}</div>` +
    '</foreignObject></svg>'
  )
}

/**
 * A formula drawn as the dialog draws it, without the dialog (the agent's addEquation,
 * agent/picture-host.ts): measured in a hidden copy of the preview, then rasterized.
 * Throws when the LaTeX does not parse.
 */
export async function drawEquation(
  latex: string,
): Promise<{ src: string; width: number; height: number }> {
  const out = mathml(latex)
  if (!out || !('mathml' in out)) throw out?.error ?? new Error('Nothing to draw')
  await useMathFont()
  const probe = document.createElement('span')
  probe.dataset.artboardPage = ''
  probe.style.cssText = `position:fixed;left:-99999px;top:0;visibility:hidden;display:inline-block;font-family:${MATH_FONT};font-size:${MATH_PX}px`
  // our own MathML from the LaTeX parser, as the dialog's preview shows it
  probe.innerHTML = trustedHtml(out.mathml)
  document.body.append(probe)
  try {
    await document.fonts?.ready
    const rect = probe.getBoundingClientRect()
    const width = Math.max(1, Math.ceil(rect.width)) + MATH_PAD * 2
    const height = Math.max(1, Math.ceil(rect.height)) + MATH_PAD * 2
    return { src: await rasterizeMathml(out.mathml, width, height), width, height }
  } finally {
    probe.remove()
  }
}

/**
 * MathML drawn into a PNG of `width` × `height` CSS px (at twice that), black on
 * transparent: equations are document content, the same in both themes.
 */
export async function rasterizeMathml(
  markup: string,
  width: number,
  height: number,
): Promise<string> {
  const svg = equationSvg(markup, width, height, await mathPictureCss())
  const src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  return (await canvasAtTwice(src, { width, height })).toDataURL('image/png')
}
