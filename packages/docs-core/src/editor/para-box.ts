// SPDX-License-Identifier: Apache-2.0
// Where the borders and the fill of a paragraph stand (docs/spec/docs-word-fidelity.md, 20).
// Word leaves the text at its indents and draws round it; a first line that hangs is inside.
// The indent, the hang and the border each come from the style or from the paragraph itself, so
// they meet in custom properties (styles-canvas.css registers them: they are not inherited).

/** what Word leaves between a side line and the text besides its w:space (measured) */
const OWN_GAP_PT = 1.4

const SIDE = { l: 'start', r: 'end' } as const

/** the indents and first line of a paragraph that is no list item, as its box needs them */
export const startIndentDecls = (pt: number | string) => [
  `margin-inline-start:${pt}pt`,
  `--doc-ind-start:${pt}pt`,
]
export const endIndentDecls = (pt: number | string) => [
  `margin-inline-end:${pt}pt`,
  `--doc-ind-end:${pt}pt`,
]
export const firstLineDecls = (pt: number | string) => [
  `text-indent:${pt}pt`,
  `--doc-hang:${Math.max(0, -Number(pt))}pt`,
]

/** the room a side line takes outside the text; without `line` the side is reset to none */
export function sideLineDecls(
  side: 'l' | 'r',
  line: { szPt?: number; spacePt?: number } | null | undefined,
  widthPx = 0,
): string[] {
  const gap = line === null ? 0 : (line?.spacePt ?? 0) + OWN_GAP_PT
  return [`--doc-line-${SIDE[side]}:${widthPx}px`, `--doc-gap-${SIDE[side]}:${gap}pt`]
}

const v = (name: string) => `var(--doc-${name},0px)`

/** the box of a paragraph with a border or a fill; `important` for a style's rule, which a
 *  direct indent's own margin must not undo */
export function paraBoxDecls(important = false): string[] {
  const end = important ? ' !important' : ''
  const start = `${v('ind-start')} - ${v('hang')} - ${v('gap-start')} - ${v('line-start')}`
  return [
    `margin-inline:calc(${start}) calc(${v('ind-end')} - ${v('gap-end')} - ${v('line-end')})`,
    `padding-inline:calc(${v('hang')} + ${v('gap-start')}) ${v('gap-end')}`,
  ].map((decl) => decl + end)
}
