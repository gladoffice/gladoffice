// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { Extension } from '@tiptap/core'
import { PluginKey } from '@tiptap/pm/state'
import { Decoration } from '@tiptap/pm/view'
import type { ParaFrame, TextFlowDirection } from '@gladoffice/docx-engine'
import { blockDecorationPlugin } from './local-edit'

/** CSS writing mode for a w:textDirection value (frames and section blocks share it) */
export function textFlowCss(dir: TextFlowDirection | null | undefined): string[] {
  if (dir === 'tbRl') return ['writing-mode:vertical-rl']
  if (dir === 'tbRlV') return ['writing-mode:vertical-rl', 'text-orientation:sideways']
  if (dir === 'btLr') return ['writing-mode:sideways-lr']
  return []
}

const pt = (twips: number) => `${(twips / 20).toFixed(2)}pt`

/** From the canvas's right edge back to the block's own section's; negative where the
 *  section is the wider one */
export const PAST_SECTION = 'calc(100% - var(--doc-content-w,100%))'

const CONTENT = 'var(--doc-content-w,100%)'
const MARGIN_LEFT = 'var(--doc-margin-left, 0px)'
const MARGIN_RIGHT = 'var(--doc-margin-right,0px)'
const PAGE_Y = 'var(--tblp-dy,0px)'

/** The page or margin edge the frame's Y counts from; undefined for a frame at its text. */
function pageY(frame: ParaFrame) {
  if (frame.vAnchor === 'text') return undefined
  const spec =
    frame.yAlign === 'top' || frame.yAlign === 'inside'
      ? 'top'
      : frame.yAlign === 'bottom' || frame.yAlign === 'outside'
        ? 'bottom'
        : frame.yAlign === 'center'
          ? 'center'
          : undefined
  if (!frame.yTwips && !spec) return undefined
  return { anchor: frame.vAnchor ?? 'page', spec }
}

/**
 * Classes, styles and data of a w:framePr paragraph (docs/spec/docs-word-fidelity.md, 18).
 * The frame is a float at its horizontal place, so body text wraps beside it; one placed
 * from the page or the margin gets its Y from the pagination, like a w:tblpPr table.
 */
export function paraFrameCss(
  frame: ParaFrame,
  dir: TextFlowDirection | null | undefined,
  // its own side lines, which stand outside the frame's width and place (para-box.ts)
  lined = false,
): { classes: string[]; styles: string[]; data: Record<string, string> } {
  const past = (sign: '+' | '-', ...sides: ('start' | 'end')[]) =>
    lined
      ? sides
          .map((s) => ` ${sign} var(--doc-gap-${s},0px) ${sign} var(--doc-line-${s},0px)`)
          .join('')
      : ''
  const width = frame.wTwips ? pt(frame.wTwips) : undefined
  const classes = ['doc-para-frame', ...(width ? [] : ['doc-para-frame-auto'])]
  const data: Record<string, string> = {}
  const styles: string[] = [
    'box-sizing:border-box',
    width
      ? `width:${lined ? `calc(${width}${past('+', 'start', 'end')})` : width}`
      : `max-width:${CONTENT}`,
    ...(lined ? ['padding-inline:var(--doc-gap-start,0px) var(--doc-gap-end,0px)'] : []),
  ]
  const flow = textFlowCss(dir)
  if (frame.hTwips) {
    // sideways text: the height is the line length, so it is fixed even for
    // atLeast (an auto orthogonal box would take the page height instead)
    const fixed = frame.hRule === 'exact' || flow.length > 0
    styles.push(`${fixed ? 'height' : 'min-height'}:${pt(frame.hTwips)}`)
    if (frame.hRule === 'exact') styles.push('overflow:hidden')
  }
  styles.push(...flow)

  const y = pageY(frame)
  const fromPage = frame.hAnchor !== 'margin' && frame.hAnchor !== 'text'
  const centered = frame.xAlign === 'center'
  // no text beside it: CSS wraps text on one side of a float only, so a centred frame
  // takes its lines whole too
  const band = frame.wrap === 'notBeside' || centered
  const over = !frame.wrap || frame.wrap === 'none'
  const floats = !!y || !band
  const right = frame.xAlign === 'right' || frame.xAlign === 'outside' || (!band && !!frame.right)
  const side = right ? 'right' : 'left'
  const inner = right ? 'left' : 'right'
  // from the section's left edge
  const x = centered
    ? fromPage
      ? `(${CONTENT} + ${MARGIN_RIGHT} - ${MARGIN_LEFT} - ${width ?? CONTENT})/2`
      : `(${CONTENT} - ${width ?? CONTENT})/2`
    : `${pt(frame.xAlign ? 0 : frame.xTwips)}${fromPage ? ` - ${MARGIN_LEFT}` : ''}`

  // no wider than a text column, or than what is left of the only one
  if (!width && (frame.maxTwips || (!centered && !right && frame.xTwips > 0))) {
    const rest = frame.maxTwips ? pt(frame.maxTwips) : `calc(${CONTENT} - (${x}))`
    styles.push(`--frame-w:${rest}`, `max-width:${rest}`)
  }
  if (floats) {
    classes.push('doc-para-frame-float', ...(right ? ['doc-para-frame-right'] : []))
    styles.push(`float:${side}`)
    if (over) styles.push(`margin-${inner}:-9999px`)
    else if (band && width) {
      const rest = `${CONTENT} - (${x}) - ${width}${past('-', 'end')}`
      styles.push(`margin-right:calc(${rest})`)
    } else if (frame.hSpaceTwips) styles.push(`margin-${inner}:${pt(frame.hSpaceTwips)}`)
  }
  // a float cannot be centred by its margins; it takes its lines whole anyway
  if (centered && !width && floats)
    styles.push(`width:${CONTENT}`, 'text-align:center', `margin-left:calc(${x})`)
  else if (centered && !width)
    styles.push('margin-left:auto', 'margin-right:auto', `left:calc(${PAST_SECTION}/-2)`)
  else if (!right) {
    if (!frame.xAlign || centered || fromPage || lined)
      styles.push(`margin-left:calc(${x}${past('-', 'start')})`)
  } else if (frame.xAlign)
    styles.push(
      `margin-right:${fromPage ? `calc(${PAST_SECTION} - ${MARGIN_RIGHT})` : PAST_SECTION}`,
    )
  else styles.push(`margin-right:calc(100% - (${x}) - ${width})`)

  if (y) {
    data['data-tblp-vy'] = (y.spec ? 0 : frame.yTwips / 15).toFixed(1)
    data['data-tblp-vanchor'] = y.anchor
    if (y.spec) data['data-tblp-vspec'] = y.spec
    styles.push(`margin-top:${PAGE_Y}`)
    // the lines above the frame keep the whole column
    if (!over) styles.push(`shape-outside:inset(${PAGE_Y} 0 0 0)`)
  } else if (frame.vAnchor === 'text' && Math.abs(frame.yTwips) > 1) {
    // Word writes 1 for "at the text": a margin for it would drop the paragraph's space before
    styles.push(`margin-top:${pt(frame.yTwips)}`)
    if (floats && !over && frame.yTwips > 0)
      styles.push(`shape-outside:inset(${pt(frame.yTwips)} 0 0 0)`)
  }
  if (frame.vSpaceTwips) styles.push(`margin-bottom:${pt(frame.vSpaceTwips)}`)
  return { classes, styles, data }
}

/**
 * The classes neighbours give frame paragraphs, `frames` being each block's frame attribute.
 * Paragraphs in a row with the same frame are one frame in Word. Of different frames in a
 * row, the text keeps clear of the lowest: floats would stack where Word lets them overlap.
 */
export function frameRowClasses(frames: readonly (string | null)[]): string[] {
  const out = frames.map(() => '')
  const parsed = frames.map((json) => json && (JSON.parse(json) as ParaFrame))
  // as they are laid out, whichever of it the style gives
  const laid = parsed.map((frame) => frame && JSON.stringify({ ...frame, own: undefined }))
  const same = (i: number) => i > 0 && !!laid[i] && laid[i] === laid[i - 1]
  const reach = (i: number) => {
    const frame = parsed[i] as ParaFrame
    return frame.yTwips + (frame.hTwips ?? 0)
  }
  // a frame at the text with none beside it: what follows goes below, a frame too
  const stands = (i: number) => {
    const frame = parsed[i] as ParaFrame
    return frame.wrap === 'notBeside' && frame.vAnchor === 'text'
  }
  for (let start = 0; start < frames.length; start++) {
    if (!frames[start]) continue
    let end = start
    const heads: number[] = []
    for (; frames[end]; end++) {
      if (same(end)) continue
      if (end > start && stands(end - 1)) break
      heads.push(end)
    }
    const lowest = heads.reduce((best, i) => (reach(i) >= reach(best) ? i : best), heads[0]!)
    let head = start
    for (let i = start; i < end; i++) {
      if (!same(i)) head = i
      out[i] = [
        same(i) || same(i + 1) ? 'doc-para-frame-part' : '',
        same(i) ? 'doc-para-frame-next' : '',
        head !== lowest ? 'doc-para-frame-float doc-para-frame-over' : '',
      ]
        .filter(Boolean)
        .join(' ')
    }
    start = end - 1
  }
  return out
}

/** Frames in a row (frameRowClasses): display only, the paragraphs keep their w:framePr. */
export const ParaFrameRowExtension = Extension.create({
  name: 'paraFrameRow',
  addProseMirrorPlugins() {
    return [
      blockDecorationPlugin({
        key: new PluginKey('paraFrameRow'),
        build(doc) {
          const frames: (string | null)[] = []
          const spans: [number, number][] = []
          doc.forEach((node, offset) => {
            frames.push((node.attrs.frame as string | null | undefined) ?? null)
            spans.push([offset, offset + node.nodeSize])
          })
          return frameRowClasses(frames).flatMap((cls, i) =>
            cls ? [Decoration.node(...spans[i]!, { class: cls })] : [],
          )
        },
        needsRecompute: (node) => !!node.attrs.frame,
        reads: (node) => node.attrs.frame,
      }),
    ]
  },
})
