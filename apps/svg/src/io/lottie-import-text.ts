// SPDX-License-Identifier: Apache-2.0
// Lottie import, part 6: a text layer as text nodes (docs/spec/svg-editor.md, Lottie import).
import { createGroup, createText } from '../model/factories'
import type { SceneNode, TextNode } from '../model/types'
import {
  type ImportContext,
  type JsonObject,
  decodeVector,
  uniqueId,
  warn,
} from './lottie-import-read'
import { registerNode } from './lottie-import-shapes'
import { colorString } from './lottie-import-style'
import '../i18n/en-late'

const WEIGHTS: Array<[RegExp, number]> = [
  [/thin|hairline/i, 100],
  [/extra\s*light|ultra\s*light/i, 200],
  [/light/i, 300],
  [/medium/i, 500],
  [/semi\s*bold|demi\s*bold/i, 600],
  [/extra\s*bold|ultra\s*bold/i, 800],
  [/bold/i, 700],
  [/black|heavy/i, 900],
]
const ANCHORS: Record<number, TextNode['textAnchor']> = { 0: 'start', 1: 'end', 2: 'middle' }

function fontWeight(style: string): number {
  return WEIGHTS.find(([pattern]) => pattern.test(style))?.[1] ?? 400
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function color(value: unknown, path: string): string | null {
  if (!Array.isArray(value) || value.length < 3) return null
  return colorString(decodeVector(value, path))
}

/** The first text document of a text layer as text nodes (one per line), unplaced. */
export function importText(
  layer: JsonObject,
  name: string,
  fonts: Map<string, JsonObject>,
  context: ImportContext,
): SceneNode | null {
  const data = (layer.t ?? {}) as JsonObject
  const documents = ((data.d ?? {}) as JsonObject).k
  const first = Array.isArray(documents) ? (documents[0] as JsonObject | undefined)?.s : undefined
  if (typeof first !== 'object' || first === null) return null
  const textDocument = first as JsonObject
  const simplified = () =>
    warn(
      context,
      `Text layer “${name}”: animated text, text animators, text on a path and paragraph wrapping are unsupported; its first text was imported.`,
      'io.lottie.textSimplified',
      { name },
    )
  if (
    (Array.isArray(documents) && documents.length > 1) ||
    (Array.isArray(data.a) && data.a.length > 0) ||
    (data.p !== undefined && Object.keys(data.p as object).length > 0)
  )
    simplified()

  const size = Math.max(0, numberOr(textDocument.s, 32))
  const font = fonts.get(String(textDocument.f ?? ''))
  const family = String(font?.fFamily ?? textDocument.f ?? 'sans-serif')
  const weight =
    typeof font?.fWeight === 'string' && /^\d+$/.test(font.fWeight)
      ? Number(font.fWeight)
      : fontWeight(String(font?.fStyle ?? ''))
  const justification = numberOr(textDocument.j, 0)
  const anchor = ANCHORS[justification] ?? 'start'
  const lineHeight = numberOr(textDocument.lh, size * 1.2)
  const fill = color(textDocument.fc, `${name}.fc`)
  const strokeColor = color(textDocument.sc, `${name}.sc`)
  const strokeWidth = numberOr(textDocument.sw, 0)
  // A paragraph box: its left, right or centre and its first baseline (about one size down).
  let originX = 0
  let originY = 0
  if (Array.isArray(textDocument.sz) && Array.isArray(textDocument.ps)) {
    simplified()
    const [width] = decodeVector(textDocument.sz, `${name}.sz`)
    const [x, y] = decodeVector(textDocument.ps, `${name}.ps`)
    originX = x + (anchor === 'end' ? width : anchor === 'middle' ? width / 2 : 0)
    originY = y + size
  }
  const lines = String(textDocument.t ?? '')
    // After Effects ends lines with \r; some writers use U+0003
    .replaceAll('\u0003', '\r')
    .split(/\r\n|\r|\n/)
  const nodes = lines.flatMap((line, index) =>
    line.trim()
      ? [
          createText({
            id: uniqueId(lines.length === 1 ? layer.smId : undefined, context),
            name: lines.length === 1 ? name : line,
            text: line,
            fontFamily: family,
            fontSize: size,
            fontWeight: weight,
            textAnchor: anchor,
            fill: fill ? { kind: 'solid', color: fill } : { kind: 'none' },
            stroke:
              strokeColor && strokeWidth > 0
                ? {
                    paint: { kind: 'solid', color: strokeColor },
                    width: strokeWidth,
                    cap: 'butt',
                    join: 'miter',
                    dash: [],
                    dashOffset: 0,
                  }
                : null,
            transform: { x: originX, y: originY + index * lineHeight },
          }),
        ]
      : [],
  )
  if (nodes.length === 0) return null
  if (nodes.length === 1 && originX === 0 && originY === 0) return nodes[0]
  nodes.forEach((node) => registerNode(node, context))
  return createGroup({
    id: uniqueId(layer.smId, context),
    name,
    fill: { kind: 'none' },
    stroke: null,
    children: nodes.map((node) => node.id),
  })
}
