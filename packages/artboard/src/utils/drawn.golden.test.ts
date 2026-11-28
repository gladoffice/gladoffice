// SPDX-License-Identifier: Apache-2.0
/// <reference types="node" />
// The seven original drawn kinds draw byte for byte what they drew before the layered
// kinds came (docs/spec/editors.md, Drawn and compound lines). The hashes in
// fixtures/drawn-golden.json were taken from the code before that change; regenerate
// them only for an intended change to those kinds: GOLDEN_UPDATE=1.
// Updated 2026-11-02: the rounded rectangle case draws circular corners now (12 % of the
// shorter side; docs/spec/editors.md, Rounded corners stay circular).
// Updated 2026-11-28: the seven "page" hashes only. Their page holds a circle, which the
// library now writes as two half circles (docs/spec/editors/design-editing.md, A small
// circle still draws); the kinds' own output is unchanged, and the stroke cases here do
// not use the library's circle.
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { pageToSvg } from '../export/svg'
import type { StrokeCompound } from '../types'
import { createDocument, createLine, createShape } from './factory'
import { clearDrawnCache, drawnGeometry, drawnSvg, simplifyDrawn, type DrawnStroke } from './drawn'

const FILE = fileURLToPath(new URL('./fixtures/drawn-golden.json', import.meta.url))
const OLD_KINDS = ['hand-drawn', 'yarn', 'stitch', 'chalk', 'woodcut', 'brush', 'crayon'] as const
const PATHS: Record<string, string> = {
  line: 'M0 50L400 50',
  rect: 'M0 0H300V200H0Z',
  ellipse: 'M200 0A200 100 0 1 1 199.99 0Z',
  curve: 'M0 100C80 0 160 0 200 100S320 200 400 100',
}
const DASHES = ['solid', 'dashed', 'dotted'] as const
const COMPOUNDS: (StrokeCompound | undefined)[] = [undefined, 'dbl']

const sha = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 24)

/** every case's drawn SVG (and a simplified one), hashed */
function hashes(): Record<string, string> {
  clearDrawnCache()
  const out: Record<string, string> = {}
  for (const kind of OLD_KINDS)
    for (const [name, d] of Object.entries(PATHS))
      for (const width of [1.5, 4, 9])
        for (const dash of DASHES)
          for (const compound of COMPOUNDS) {
            const stroke: DrawnStroke = { id: `${kind}-${name}`, kind, width, d, dash, compound }
            const g = drawnGeometry(stroke)
            const key = `${kind} ${name} ${width} ${dash} ${compound ?? 'single'}`
            out[key] = sha(drawnSvg(g, '#336699'))
            if (width === 9 && dash === 'solid' && !compound)
              out[`${key} simplified`] = sha(drawnSvg(simplifyDrawn(g, 400), '#336699'))
          }
  // triple rules and params at their ends
  for (const kind of OLD_KINDS) {
    const g = drawnGeometry({ id: 't', kind, width: 6, d: PATHS.curve!, compound: 'tri' })
    out[`${kind} curve 6 tri`] = sha(drawnSvg(g, '#336699'))
    for (const v of [0, 1]) {
      const params = { wobble: v, pressure: v, grain: v, taper: v, segment: v }
      const p = drawnGeometry({ id: 'p', kind, width: 5, d: PATHS.rect!, params })
      out[`${kind} rect 5 params ${v}`] = sha(drawnSvg(p, '#336699'))
    }
  }
  return out
}

/** whole pages through the SVG export: lines with caps, rotated and flipped shapes */
function pageHashes(): Record<string, string> {
  const out: Record<string, string> = {}
  for (const kind of OLD_KINDS) {
    const doc = createDocument({ width: 800, height: 600 })
    doc.pages[0]!.elements.push(
      createLine({ id: 'l0', x: 40, y: 40, width: 500, strokeWidth: 4, strokeKind: kind }),
      createLine({
        id: 'l37',
        x: 40,
        y: 200,
        width: 400,
        strokeWidth: 7,
        strokeKind: kind,
        rotation: 37,
        endCap: 'arrow',
        strokeStyle: 'dashed',
      }),
      createShape({
        id: 's',
        shapeId: 'rounded-rect',
        x: 300,
        y: 300,
        width: 300,
        height: 200,
        stroke: '#aa3300',
        strokeWidth: 5,
        strokeKind: kind,
        rotation: 37,
        flipH: true,
      }),
      createShape({
        id: 'e',
        shapeId: 'circle',
        x: 40,
        y: 350,
        width: 200,
        height: 120,
        stroke: '#003366',
        strokeWidth: 3,
        strokeKind: kind,
        strokeCompound: 'dbl',
        flipV: true,
      }),
    )
    out[`${kind} page`] = sha(pageToSvg(doc, 0))
  }
  return out
}

describe('drawn golden output', () => {
  it('the seven original kinds ignore the rotation and flips', () => {
    for (const kind of OLD_KINDS) {
      const stroke: DrawnStroke = { id: 'r', kind, width: 5, d: PATHS.rect! }
      clearDrawnCache()
      const plain = drawnSvg(drawnGeometry(stroke), '#336699')
      clearDrawnCache()
      const turned = drawnGeometry({ ...stroke, rotation: 37, flipH: true, flipV: true })
      expect(drawnSvg(turned, '#336699'), kind).toBe(plain)
    }
  })

  it('the seven original kinds draw what they drew before layers', () => {
    const now = { ...hashes(), ...pageHashes() }
    if (process.env.GOLDEN_UPDATE) writeFileSync(FILE, `${JSON.stringify(now, null, 2)}\n`)
    const before = JSON.parse(readFileSync(FILE, 'utf8')) as Record<string, string>
    expect(Object.keys(now).length).toBeGreaterThan(500)
    expect(now).toEqual(before)
  })
})
