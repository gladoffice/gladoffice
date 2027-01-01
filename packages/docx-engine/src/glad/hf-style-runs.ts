// SPDX-License-Identifier: Apache-2.0
// What a header or footer line's paragraph style says of its characters
// (docs/spec/docs-word-fidelity.md, Header and footer height).
import type { DocDefaults, HfParagraph, HfStyleRun, StyleDisplay, StyleInfo } from '../types'

const KEYS = [
  'sizeHalfPoints',
  'bold',
  'italic',
  'underline',
  'strike',
  'caps',
  'color',
  'charSpacingTwips',
] as const

function styleRunOf(
  style: StyleDisplay,
  normal: StyleDisplay,
  defaults: DocDefaults,
): HfStyleRun | undefined {
  const base: StyleDisplay = { color: 'auto', ...defaults, ...normal }
  const out: HfStyleRun = {}
  for (const key of KEYS) {
    const own = style[key]
    if (own !== undefined && own !== base[key] && (own || base[key]))
      Object.assign(out, { [key]: own })
  }
  const ascii = normal.fontAscii ?? defaults.asciiFont
  const eastAsia = normal.eastAsiaFont ?? defaults.eastAsiaFont
  if (
    (style.fontAscii && style.fontAscii !== ascii) ||
    (style.eastAsiaFont && style.eastAsiaFont !== eastAsia)
  ) {
    out.font = style.font
    out.fontAscii = style.fontAscii ?? ascii
  }
  return Object.keys(out).length > 0 ? out : undefined
}

export function addHfStyleRuns(
  paras: HfParagraph[],
  styles: Map<string, StyleInfo>,
  defaults: DocDefaults = {},
): void {
  const normal =
    [...styles.values()].find((s) => s.type === 'paragraph' && s.isDefault)?.display ?? {}
  const add = (line: { styleId?: string; styleRun?: HfStyleRun } | undefined) => {
    const display = line?.styleId ? styles.get(line.styleId)?.display : undefined
    const styleRun = display && styleRunOf(display, normal, defaults)
    if (styleRun) line!.styleRun = styleRun
  }
  for (const para of paras) {
    add(para)
    for (const cell of para.cells ?? []) cell.paraProps?.forEach(add)
  }
}
