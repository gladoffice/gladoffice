// SPDX-License-Identifier: Apache-2.0
/**
 * Convert to outlines (docs/spec/editors/design-formatting.md): a text box as shapes of its
 * glyphs, one for each colour. The lines come from the page (export/measureText.ts) or, without a
 * browser, from `laidLines`.
 */
import type { TextLayouter } from '../agent/critic-types'
import { TEXT_ONLY } from '../animation/choreo/suits'
import { effectsOf, setEffects } from '../animation/effects'
import type { TextLine } from '../export/svg'
import {
  pathData,
  type Outliner,
  type OutlineStyle,
  type PathCommand,
} from '../fonts/glyph-outlines'
import { cssFont } from '../keep/fit'
import type { ElementBase, GroupElement, Responsive, ShapeElement, TextElement } from '../types'
import { createGroup, createShape } from '../utils/factory'
import { rectCenter, rotatePoint, unionRects, type Rect } from '../utils/geometry'
import { fitted } from './autofit'
import { runsLeft } from './keeps-text'
import { keepsWords } from './korean'
import { cased } from './warp'
import {
  firstFamily,
  resolveStyle,
  textParagraphs,
  verticalShift,
  type ResolvedRunStyle,
} from './runs'

const styleOf = (el: TextElement, s: ResolvedRunStyle): OutlineStyle => ({
  family: firstFamily(s.fontFamily),
  weight: s.fontWeight,
  italic: s.italic,
  axes: { ...(s.fontStretch === 100 ? {} : { wdth: s.fontStretch }), ...el.fontVariation },
  size: s.fontSize,
  spacing: s.letterSpacing * s.fontSize,
})

/**
 * The text's lines without a browser: broken by `layouter`, on the baselines CSS gives them.
 * A list, columns and a box whose runs differ in size need the browser's layout: null.
 */
export async function laidLines(
  box: TextElement,
  layouter: TextLayouter,
  outline: Outliner,
): Promise<TextLine[] | null> {
  const el = fitted(box)
  const paragraphs = textParagraphs(el)
  const runs = paragraphs.flatMap((p) => p.runs).map((r) => resolveStyle(el, r))
  if (
    (el.listStyle && el.listStyle !== 'none') ||
    el.columns ||
    paragraphs.some((p) => p.marker || p.level) ||
    runs.some((s) => s.fontSize !== runs[0]!.fontSize)
  )
    return null
  const ins = el.insets ?? { l: 0, t: 0, r: 0, b: 0 }
  const width = el.width - ins.l - ins.r
  const height = runs[0]!.fontSize * el.lineHeight
  const probe = await outline(el.text.trim()[0]!, styleOf(el, runs[0]!))
  // a font without glyphs: textShapes names it, wherever the lines are
  const { ascent, descent } = 'missing' in probe ? { ascent: 0, descent: 0 } : probe
  const lines: TextLine[] = []
  let top = 0
  for (const p of paragraphs) {
    top += p.spaceBefore ?? 0
    const parts = p.runs.map((r, i) => {
      const s = resolveStyle(el, r)
      const { text, ...style } = r
      return { style, s, text: cased(el, style, text, p.runs.slice(0, i)) }
    })
    const align = p.align ?? el.align
    const anchor = align === 'center' ? 'middle' : align === 'right' ? 'end' : 'start'
    const x = ins.l + (anchor === 'middle' ? width / 2 : anchor === 'end' ? width : 0)
    const broken = layouter.layout(
      parts.map(({ s, text }) => ({
        text,
        font: cssFont(s),
        letterSpacing: s.letterSpacing * s.fontSize,
        keepWords: keepsWords(el.text),
      })),
      el.wrap === false ? Infinity : Math.max(1, width),
    ).lines
    for (const line of broken) {
      const segments: TextLine['segments'] = []
      // the line's characters, taken off the runs in order
      for (let left = line.length; left > 0;) {
        const part = parts.find((q) => q.text)!
        const text = part.text.slice(0, left)
        part.text = part.text.slice(text.length)
        left -= text.length
        segments.push({ x, text, style: part.style, ...(segments.length ? { flow: true } : {}) })
      }
      const last = segments.at(-1)
      if (last) last.text = last.text.trimEnd()
      lines.push({
        y: top + (height + ascent - descent) / 2,
        anchor,
        segments,
      })
      top += height
    }
    top += p.spaceAfter ?? 0
  }
  const down = ins.t + (el.height - ins.t - ins.b - top) * verticalShift(el)
  return lines.map((line) => ({ ...line, y: line.y + down }))
}

/** what a shape keeps of the text box it was */
const KEPT = [
  'name',
  'opacity',
  'rotation',
  'locked',
  'hidden',
  'link',
  'animation',
  'animations',
  'depth',
  'time',
  'motionBlur',
  'layout',
  'role',
] as const satisfies readonly (keyof ElementBase)[]

/** the text as one shape, or a group of one for each colour; the family without a glyph */
export async function textShapes(
  box: TextElement,
  lines: TextLine[],
  outline: Outliner,
): Promise<ShapeElement | GroupElement | { missing: string }> {
  const el = fitted(box)
  const colours = new Map<string, PathCommand[]>()
  for (const line of lines) {
    const drawn = []
    for (const segment of line.segments) {
      const s = resolveStyle(el, segment.style ?? {})
      const made = await outline(segment.text, styleOf(el, s))
      if ('missing' in made) return made
      drawn.push({ made, segment, color: s.color })
    }
    const whole = drawn.reduce((w, d) => w + d.made.width, 0)
    const shift = line.anchor === 'middle' ? -whole / 2 : line.anchor === 'end' ? -whole : 0
    // pieces that follow each other: a right-to-left line ends at its left
    const flows = drawn.some(({ segment }) => segment.flow)
    if (flows && runsLeft(line.segments.map((s) => s.text).join(''))) drawn.reverse()
    let pen = (line.segments[0]?.x ?? 0) + shift
    for (const { made, segment, color } of drawn) {
      if (!flows) pen = segment.x + shift
      const into = colours.get(color) ?? []
      colours.set(color, into)
      for (const { command, args } of made.commands)
        into.push({ command, args: args.map((v, k) => v + (k % 2 ? line.y : pen)) })
      pen += made.width
    }
  }
  const pieces = [...colours].flatMap(([color, commands]) => {
    const rect = bounds(commands)
    return rect ? [{ color, commands, rect }] : []
  })
  if (!pieces.length) return { missing: firstFamily(el.fontFamily) }
  const shapes = pieces.map(({ color, commands, rect }) =>
    createShape({
      ...rect,
      fill: color,
      path: pathData(
        commands,
        (x, y) => [((x - rect.x) / rect.width) * 100, ((y - rect.y) / rect.height) * 100],
        3,
      ),
      ...(box.strokeColor && box.strokeWidth
        ? { stroke: box.strokeColor, strokeWidth: box.strokeWidth }
        : {}),
      ...(box.shadow ? { shadow: box.shadow } : {}),
      ...(box.glow ? { glow: box.glow } : {}),
    }),
  )
  const all = unionRects(pieces.map((p) => p.rect))
  // a turned box turns about its own middle, the shape about the ink's
  const middle = rotatePoint(
    { x: box.x + all.x + all.width / 2, y: box.y + all.y + all.height / 2 },
    rectCenter(box),
    box.rotation,
  )
  const place = { ...all, x: middle.x - all.width / 2, y: middle.y - all.height / 2 }
  const made =
    shapes.length === 1
      ? Object.assign(shapes[0]!, place)
      : createGroup({
          ...place,
          children: shapes.map((s) => ({ ...s, x: s.x - all.x, y: s.y - all.y })),
        })
  made.id = box.id
  for (const key of KEPT) if (box[key] !== undefined) Object.assign(made, { [key]: box[key] })
  if (made.type === 'shape' && box.blend) made.blend = box.blend
  if (box.responsive) made.responsive = narrower(box, made)
  setEffects(
    made,
    effectsOf(made).filter((a) => !TEXT_ONLY.has(a.effect) && !a.byParagraph && !a.split),
  )
  return made
}

/** the text's other widths: where a width moves the box or sets its size, the shape follows */
function narrower(box: TextElement, made: ShapeElement | GroupElement): Responsive {
  const out: Responsive = {}
  for (const [at, own] of Object.entries(box.responsive ?? {})) {
    const { fontSize, align: _align, lineHeight: _line, width: _w, height: _h, ...kept } = own
    const k = fontSize && made.type === 'shape' ? fontSize / box.fontSize : 1
    out[at as keyof Responsive] = {
      ...kept,
      ...(own.x === undefined ? {} : { x: own.x + (made.x - box.x) * k }),
      ...(own.y === undefined ? {} : { y: own.y + (made.y - box.y) * k }),
      ...(k === 1 ? {} : { width: made.width * k, height: made.height * k }),
    }
  }
  return out
}

function bounds(commands: PathCommand[]): Rect | null {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const { args } of commands)
    for (let k = 0; k < args.length; k += 2) {
      x0 = Math.min(x0, args[k]!)
      x1 = Math.max(x1, args[k]!)
      y0 = Math.min(y0, args[k + 1]!)
      y1 = Math.max(y1, args[k + 1]!)
    }
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } : null
}
