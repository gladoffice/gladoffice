// SPDX-License-Identifier: Apache-2.0
/**
 * `@gladoffice/svg/io/batch-pdf`: an SVG file as one vector PDF page for Batch convert
 * (docs/spec/conversions.md 10.3), without an editor. Loaded on use.
 */
import { exportPdf } from './pdf-export'
import { readSvgFile } from './svg-file'
import { GEOMETRY_PROPERTIES } from './svg-import-style'
import { prepareSvgText } from './svg-text-export'

/** import messages about what no picture of the drawing shows either */
const UNSEEN = new Set([
  'io.svg.definitionHoisted',
  'io.svg.duplicateId',
  // each such element says so itself when it is drawn (`exact`)
  'io.svg.foreignPreserved',
  'io.svg.outsideStripped',
  'io.svg.scriptPreserved',
  'io.svg.scriptStripped',
])

/** a layer placed or shaped in CSS, which the import does not read */
const CSS_GEOMETRY = new RegExp(`[\\s;{"'](${[...GEOMETRY_PROPERTIES].join('|')})\\s*:`)
/** letters placed one by one, of which the import keeps the first place */
const LETTER_PLACES =
  /<(text|tspan)\s[^>]*?\b(x|y|dx|dy|rotate)\s*=\s*["']\s*[^\s,"']+[\s,]+[^\s"']/
/** gradient stops coloured by a stylesheet, which the import reads without it */
const styledStops = (svg: string) =>
  (svg.match(/<style[\s>][\s\S]*?<\/style>/gi) ?? []).some((css) =>
    /stop-(color|opacity)/.test(css),
  )

/** whether the model holds all of the drawing in the file `svg` */
export const readWhole = (
  svg: string,
  { fromMetadata, warnings, markupDiffers, newer, newerFormat }: ReturnType<typeof readSvgFile>,
): boolean =>
  // a saved drawing's model says it all, whatever CSS its animation is written in
  (fromMetadata || !(CSS_GEOMETRY.test(svg) || LETTER_PLACES.test(svg) || styledStops(svg))) &&
  !markupDiffers &&
  !newer &&
  !newerFormat &&
  warnings.every((warning) => typeof warning !== 'string' && UNSEEN.has(warning.key))

const PT_PER_MM = 72 / 25.4

/** The PDF, or null when its page would not look as the drawing does. */
export async function svgToPdf(
  svg: string,
  name: string,
  { pageSize, margin }: { pageSize: 'fit' | 'a4' | 'letter'; margin: number },
): Promise<Uint8Array | null> {
  const opened = readSvgFile(svg, name)
  if (!readWhole(svg, opened)) return null
  const { bytes, exact } = await exportPdf(opened.project, {
    text: await prepareSvgText(opened.project, 'outline'),
    ...(pageSize === 'fit' ? {} : { paper: { size: pageSize, margin: margin * PT_PER_MM } }),
  })
  return exact ? bytes : null
}
