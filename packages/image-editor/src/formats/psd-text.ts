// SPDX-License-Identifier: Apache-2.0
// A text layer as a Photoshop type layer (docs/spec/image-editor.md, Tools › Text stays
// editable: Saving and Opening), with ag-psd's `layer.text`. The layer's drawn pixels go with
// it, so every reader shows it as drawn; reading one back (ours or Photoshop's) gives the text
// source with its runs. Runs in the format worker with psd.ts.
import type { LayerTextData, TextStyle } from 'ag-psd'
import { contentBounds, type Outside } from '../whole'
import type { Pixels } from '../pixels'
import type { OnPath, TextSource } from '../text/commit'
import { movedPath, onPathOf, pathLength } from '../text/on-path'
import { WARP_STYLES, type TextWarp } from '../text/warp'
import { textExtra, VERTICAL_CSS, type TextExtra } from '../text/extra'
import { LINE, splitLines } from '../text/layout'
import { baseStyle, fromRuns, normalize, runsOf, type Run, type RunStyle } from '../text/runs'

/** a layer's lettering: its canvas pixels and those past the canvas (Pixels outside the canvas) */
type Lettering = { pixels: Pixels; outside?: Outside | undefined }
import type { Affine } from '../text/affine'
import { isPaperId, type PaperId } from '../brush/ids'

/** the anchor's distance below the box's top, in the first line's largest size: the CSS baseline of a font with ascent 0.8 and descent 0.2 */
const ANCHOR = (LINE - 1) / 2 + 0.8

/** the largest size on the first line (or column) */
function firstSize(runs: readonly Run[], fallback: RunStyle): number {
  const [first] = splitLines(runs, fallback)
  return Math.max(first!.style.size, ...first!.pieces.map((p) => p.style.size))
}

const rgb = (hex: string) => {
  const n = parseInt(hex.slice(1, 7), 16) || 0
  return { r: n >> 16, g: (n >> 8) & 255, b: n & 255 }
}
function hex(color: TextStyle['fillColor']): string | undefined {
  if (!color) return undefined
  const c = color as Partial<Record<'r' | 'g' | 'b' | 'fr' | 'fg' | 'fb', number>>
  const parts =
    c.r !== undefined
      ? [c.r, c.g ?? 0, c.b ?? 0]
      : c.fr !== undefined
        ? [c.fr * 255, (c.fg ?? 0) * 255, (c.fb ?? 0) * 255]
        : null
  return parts
    ? `#${parts
        .map((v) =>
          Math.round(Math.min(255, Math.max(0, v)))
            .toString(16)
            .padStart(2, '0'),
        )
        .join('')}`
    : undefined
}

/** a text source as ag-psd's type-layer data, at the place its lettering has moved to */
export function textToPsd(source: TextSource, layer: Lettering): LayerTextData {
  const { spec } = source
  // a Move keeps the source where it was drawn (text/commit.ts, moved)
  const now = contentBounds(layer) ?? source.box
  const [dx, dy] = [now[0] - source.box[0], now[1] - source.box[1]]
  const extra = textExtra(spec.box.extra)
  const runs = runsOf(spec)
  const base = baseStyle(spec)
  const size = firstSize(runs, base)
  const stroke =
    extra.strokeWidth > 0
      ? { strokeFlag: true, strokeColor: rgb(extra.strokeColor), outlineWidth: extra.strokeWidth }
      : {}
  const styleOf = (s: RunStyle): TextStyle => ({
    font: { name: s.font },
    fontSize: s.size,
    fauxBold: s.bold,
    fauxItalic: s.italic,
    underline: s.underline,
    fillColor: rgb(s.color),
    ...stroke,
  })
  // Photoshop's box text measures its frame from the transform's origin, the frame's top-left
  const frame = !extra.vertical && spec.frame
  const anchor: [number, number] = frame
    ? [spec.x, spec.y]
    : extra.vertical
      ? [spec.x - (size * LINE) / 2, spec.y]
      : [spec.x, spec.y + ANCHOR * size]
  // a transformed text: its whole transform, the anchor mapped through it
  const [a, b, c, d, e, f] = source.transform ?? [1, 0, 0, 1, 0, 0]
  return {
    text: spec.value.replace(/\n/g, '\r'),
    transform: [
      a,
      b,
      c,
      d,
      a * anchor[0] + c * anchor[1] + e + dx,
      b * anchor[0] + d * anchor[1] + f + dy,
    ],
    orientation: extra.vertical ? 'vertical' : 'horizontal',
    style: styleOf(base),
    styleRuns: runs.map((r) => ({ length: r.text.length, style: styleOf(r.style) })),
    ...(frame ? { shapeType: 'box' as const, boxBounds: [0, 0, frame.width, frame.height] } : {}),
    ...(spec.warp && !spec.path
      ? {
          warp: {
            style: spec.warp.style,
            value: spec.warp.bend,
            perspective: spec.warp.h,
            perspectiveOther: spec.warp.v,
            rotate: spec.warp.vertical ? ('vertical' as const) : ('horizontal' as const),
          },
        }
      : source.psdWarp
        ? { warp: source.psdWarp as NonNullable<LayerTextData['warp']> }
        : {}),
  }
}

/**
 * a text still as opened from the type layer `raw` (`Layer.psdKept`; text/commit.ts drops it when
 * the text is drawn again): that layer moved, turned or scaled, as it holds what the editor has no
 * setting for (tracking, leading, justification, caps, the font's own face)
 */
export function textOverPsd(
  source: TextSource,
  layer: Lettering,
  raw: LayerTextData,
): LayerTextData {
  const now = textToPsd(source, layer)
  const read = textFromPsd(raw, layer)
  if (!read) return now
  const was = textToPsd(read, layer)
  const t = raw.transform ?? [1, 0, 0, 1, 0, 0]
  // our sizes have the scale of the type layer's transform in them (textFromPsd)
  const scale = Math.hypot(t[2]!, t[3]!) || 1
  // a resized picture scales its texts' sources (size/scale-sources.ts)
  const k = source.spec.size / read.spec.size
  const at = (v: number, now: number, was: number, i: number) =>
    i < 4 ? (v + (now - was) * scale) * k : v * k + (now - was * k)
  return { ...raw, transform: t.map((v, i) => at(v, now.transform![i]!, was.transform![i]!, i)) }
}

/** what a PSD's type layer cannot hold of a text, kept in the file's XMP: a path, a vertical paragraph frame, the shadow */
export interface TextRecord {
  path?: OnPath
  frame?: Frame
  shadow?: Partial<TextExtra>
}
type Frame = { width: number; height: number }

const shadowOf = (e: TextExtra): Partial<TextExtra> => ({
  shadow: true,
  shadowX: e.shadowX,
  shadowY: e.shadowY,
  shadowBlur: e.shadowBlur,
  shadowColor: e.shadowColor,
  shadowOpacity: e.shadowOpacity,
})

/** a text's GladOffice record, its path moved with its lettering; none when the type layer holds it all */
export function textRecordToPsd(source: TextSource, layer: Lettering): TextRecord | undefined {
  const { path, frame, box } = source.spec
  const extra = textExtra(box.extra)
  // Photoshop's box text is horizontal only in ag-psd's writer: a vertical frame goes here
  const vertical = frame && extra.vertical ? frame : undefined
  if (!path && !vertical && !extra.shadow) return undefined
  const now = contentBounds(layer) ?? source.box
  return {
    ...(path ? { path: movedPath(path, now[0] - source.box[0], now[1] - source.box[1]) } : {}),
    ...(vertical ? { frame: { width: vertical.width, height: vertical.height } } : {}),
    ...(extra.shadow ? { shadow: shadowOf(extra) } : {}),
  }
}

// Photoshop's own text-on-path record lives in the engine data, which ag-psd reads but does
// not write, so these go in a GladOffice element of the file's XMP, by layer id
const TAG = 'gladoffice:texts'

/** the picture's paper (Brush options UI › Paper is the picture's), in the same element of the XMP */
const PAPER_TAG = 'gladoffice:paper'

/**
 * the XMP packet that holds the text records (layer id → record), URI-encoded JSON so no
 * markup needs escaping, and the picture's paper when it is not smooth
 */
export function textsXmp(records: Map<number, TextRecord>, paper?: PaperId): string {
  const json = encodeURIComponent(JSON.stringify(Object.fromEntries(records)))
  return (
    '<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>' +
    '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
    `<rdf:Description rdf:about="" xmlns:gladoffice="https://gladoffice.com/ns/image/1.0/"><${TAG}>${json}</${TAG}>` +
    (paper && paper !== 'smooth' ? `<${PAPER_TAG}>${paper}</${PAPER_TAG}>` : '') +
    '</rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>'
  )
}

/** the paper a file's XMP names, if one we know */
export function paperFromXmp(xmp: string | undefined): PaperId | undefined {
  const paper = xmp && new RegExp(`<${PAPER_TAG}>([a-z]+)</${PAPER_TAG}>`).exec(xmp)?.[1]
  return isPaperId(paper) ? paper : undefined
}

const frameOf = (v: unknown): Frame | undefined => {
  const f = v as Partial<Frame> | null
  return f && [f.width, f.height].every((n) => typeof n === 'number' && Number.isFinite(n) && n > 0)
    ? { width: f.width!, height: f.height! }
    : undefined
}

/** the text records in a file's XMP; a missing or damaged one gives none */
export function textsFromXmp(xmp: string | undefined): Map<number, TextRecord> {
  const out = new Map<number, TextRecord>()
  const body = xmp && new RegExp(`<${TAG}>([^<]*)</${TAG}>`).exec(xmp)?.[1]
  if (!body) return out
  try {
    const all = JSON.parse(decodeURIComponent(body)) as Record<
      string,
      { path?: unknown; frame?: unknown; shadow?: Partial<TextExtra> } | null
    >
    for (const [id, v] of Object.entries(all)) {
      const path = onPathOf(v?.path)
      const frame = frameOf(v?.frame)
      const shadow = /^#[\da-f]{6}$/i.test(v?.shadow?.shadowColor ?? '')
        ? shadowOf(textExtra({ ...v!.shadow }))
        : undefined
      if (path || frame || shadow)
        out.set(Number(id), {
          ...(path ? { path } : {}),
          ...(frame ? { frame } : {}),
          ...(shadow ? { shadow } : {}),
        })
    }
  } catch {
    // a damaged record: the texts open as point text
  }
  return out
}

/**
 * the path a Photoshop text stands on, laid out from its place (`x`, `y`) at `scale`: Bézier
 * segments of four points each in its frame's coordinates, and where the text starts, counted in
 * segments. None for a text on the path's other side, which we do not draw.
 */
function pathFrom(data: LayerTextData, x: number, y: number, scale: number): OnPath | undefined {
  const { bezierCurve, data: frame } = data.textPath ?? {}
  const flat = bezierCurve?.controlPoints ?? []
  // a text on no path has a frame too, of type 1 and without a matrix
  if (frame?.type !== 2 || frame.pathData.reversed || flat.length < 8) return undefined
  const [a, b, c, d, e, f] = frame.frameMatrix as Affine
  const [xs, ys] = [0, 1].map((k) => flat.filter((_, i) => i % 2 === k))
  const points = xs!.map((px, i): [number, number] => [
    x + (a * px + c * ys![i]! + e) * scale,
    y + (b * px + d * ys![i]! + f) * scale,
  ])
  const count = Math.floor(points.length / 4)
  const anchors = Array.from({ length: count + 1 }, (_, i) => {
    const [ax, ay] = points[i < count ? i * 4 : i * 4 - 1]!
    return {
      x: ax,
      y: ay,
      in: points[i * 4 - 2] ?? null,
      out: points[i * 4 + 1] ?? null,
      smooth: false,
    }
  })
  const [first, last] = [anchors[0]!, anchors.at(-1)!]
  const closed = count > 1 && Math.hypot(first.x - last.x, first.y - last.y) < 0.01
  if (closed) first.in = anchors.pop()!.in
  const path = { closed, anchors }
  return onPathOf({ path, offset: pathLength(path, frame.textRange[0]!) }) ?? undefined
}

/** a type layer's warp as a text's, when it is one of the styles we draw (the rest, Custom and Cylinder, open unwarped) */
function warpFrom(w: LayerTextData['warp']): { warp?: TextWarp } {
  const style = WARP_STYLES.find((s) => s === w?.style)
  if (!style || !w) return {}
  const pct = (v: number | undefined) =>
    Number.isFinite(v) ? Math.max(-100, Math.min(100, v!)) : 0
  return {
    warp: {
      style,
      bend: pct(w.value),
      h: pct(w.perspective),
      v: pct(w.perspectiveOther),
      ...(w.rotate === 'vertical' ? { vertical: true } : {}),
    },
  }
}

/** a font name's family, and the bold or italic its PostScript style suffix says */
export function familyOf(name: string): { family: string; bold: boolean; italic: boolean } {
  let family = name.trim()
  let bold = false
  let italic = false
  // a PostScript name: no spaces, a style after a dash, an MT or PS ending
  const postscript = !family.includes(' ') && (/-/.test(family) || /(MT|PS)$/.test(family))
  if (!postscript) return { family, bold, italic }
  const dash = family.lastIndexOf('-')
  if (dash > 0) {
    const style = family.slice(dash + 1)
    family = family.slice(0, dash)
    bold = /bold|black|heavy|demi/i.test(style)
    italic = /italic|oblique/i.test(style)
  }
  family = family.replace(/(PSMT|MT|PS)$/, '')
  // words written together: TimesNewRoman, SourceHanSansCN
  family = family.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
  return { family: family || name, bold, italic }
}

/** ag-psd's type-layer data as a text source, the layer's pixels as drawn */
export function textFromPsd(
  data: LayerTextData,
  layer: Lettering,
  record: TextRecord = {},
): TextSource | undefined {
  // eslint-disable-next-line no-control-regex -- Photoshop uses U+0003 for a line break
  const value = data.text.replace(/\r\n?|\u0003/g, '\n').replace(/\n$/, '')
  if (!value.trim()) return undefined
  const t = data.transform ?? [1, 0, 0, 1, 0, 0]
  // Photoshop scales a type layer's points by its transform; the rest of it (a turn, a flip,
  // an uneven scale) is the text's transform about its anchor
  const scale = Math.hypot(t[2] ?? 0, t[3] ?? 1) || 1
  const rest: Affine = [t[0]! / scale, t[1]! / scale, t[2]! / scale, t[3]! / scale, 0, 0]
  const turned = rest.some((v, i) => Math.abs(v - (i === 0 || i === 3 ? 1 : 0)) > 1e-6)
  const fallback: RunStyle = {
    font: 'Arial',
    size: 12,
    bold: false,
    italic: false,
    underline: false,
    color: '#000000',
  }
  const styleFrom = (s: TextStyle | undefined, over: RunStyle): RunStyle => {
    const face = s?.font?.name ? familyOf(s.font.name) : null
    return {
      font: face?.family ?? over.font,
      size: s?.fontSize !== undefined ? Math.round(s.fontSize * scale * 100) / 100 : over.size,
      // a run without a setting takes the base's; a Bold or Italic face sets it too
      bold: (s?.fauxBold ?? over.bold) || face?.bold === true,
      italic: (s?.fauxItalic ?? over.italic) || face?.italic === true,
      underline: s?.underline ?? over.underline,
      color: hex(s?.fillColor) ?? over.color,
    }
  }
  const base = styleFrom(data.style, fallback)
  const runs: Run[] = []
  let pos = 0
  for (const run of data.styleRuns ?? []) {
    if (pos >= value.length) break
    runs.push({ text: value.slice(pos, pos + run.length), style: styleFrom(run.style, base) })
    pos += run.length
  }
  if (pos < value.length) runs.push({ text: value.slice(pos), style: runs.at(-1)?.style ?? base })
  const list = normalize(runs)
  const vertical = data.orientation === 'vertical'
  const size = firstSize(list, base)
  const path = record.path ?? pathFrom(data, t[4]!, t[5]!, scale)
  // a box text's frame, from the transform's origin; its points scale with the transform as the
  // sizes do (Photoshop gives a text on a path, `type` 2, one too, round the path)
  const onPath = path || data.textPath?.data?.type === 2
  const bounds = data.shapeType === 'box' && !vertical && !onPath ? data.boxBounds : undefined
  const framed =
    bounds?.length === 4 &&
    bounds.every(Number.isFinite) &&
    bounds[2]! > bounds[0]! &&
    bounds[3]! > bounds[1]!
  const frame = framed
    ? { width: (bounds[2]! - bounds[0]!) * scale, height: (bounds[3]! - bounds[1]!) * scale }
    : vertical && record.frame
      ? { width: record.frame.width * scale, height: record.frame.height * scale }
      : undefined
  const x = framed ? t[4]! + bounds[0]! * scale : vertical ? t[4]! + (size * LINE) / 2 : t[4]!
  const y = framed ? t[5]! + bounds[1]! * scale : vertical ? t[5]! : t[5]! - ANCHOR * size
  const strokeRun = [data.style, ...(data.styleRuns ?? []).map((r) => r.style)].find(
    (s) => s?.strokeFlag && s.outlineWidth,
  )
  const extra: Record<string, unknown> = { vertical, ...record.shadow }
  if (strokeRun) {
    extra.strokeWidth = strokeRun.outlineWidth
    extra.strokeColor = hex(strokeRun.strokeColor) ?? '#ffffff'
  }
  const spec = {
    x,
    y,
    ...fromRuns(list, base),
    box: { extra, css: vertical ? VERTICAL_CSS : '' },
    ...(frame ? { frame } : {}),
    ...(path ? { path } : {}),
    ...warpFrom(data.warp),
  }
  const box: [number, number, number, number] = contentBounds(layer) ?? [
    Math.round(x),
    Math.round(y),
    Math.round(x) + 1,
    Math.round(y) + 1,
  ]
  const foreign =
    data.warp && data.warp.style !== 'none' && !spec.warp ? { psdWarp: data.warp } : {}
  if (!turned) return { spec, box, ...foreign }
  const [px, py] = [t[4]!, t[5]!]
  rest[4] = px - rest[0] * px - rest[2] * py
  rest[5] = py - rest[1] * px - rest[3] * py
  return { spec, box, transform: rest, ...foreign }
}
