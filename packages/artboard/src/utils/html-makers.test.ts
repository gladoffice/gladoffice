// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The canvas shows these makers' SVG with {@html}, unsanitised (docs/spec/architecture.md,
// Trusted Types, step 4): whatever a document holds, their markup is drawing only.
import { expect, it } from 'vitest'
import { embedPlaceholderSvg } from '../embed/embed'
import { grainSvg } from '../textures/grain'
import type { LineElement, ShapeElement } from '../types'
import { connectorSvg, lineCapSvg } from './connectors'
import { drawnGeometry, drawnSvg } from './drawn'
import { createLine, createShape } from './factory'
import { fadeMaskSvg } from './fade-cuts'
import { recolorFilter } from './recolor-filter'
import { sketchFillSvg } from './sketchFill'

const EVIL =
  '1"/><script>top.ran=1</script><image href="https://x.test/a" onerror="top.ran=1"/><a href="javascript:1" style="background:url(https://x.test/b)">'

const DRAWING = new Set(
  (
    'svg g path rect circle ellipse line text mask pattern filter fecolormatrix feturbulence ' +
    'fecomponenttransfer fefuncr fefuncg fefuncb fefunca'
  ).split(' '),
)

function expectDrawing(markup: string, what: string) {
  const holder = document.createElement('template')
  holder.innerHTML = `<svg>${markup}</svg>`
  for (const element of holder.content.querySelectorAll('*')) {
    expect(DRAWING, what).toContain(element.localName.toLowerCase())
    for (const { name, value } of element.attributes) {
      expect(name, what).not.toMatch(/^on|href|^src/i)
      expect(value, what).not.toMatch(/^\s*(?:url\((?!#)|javascript:)/i)
    }
  }
}

/** fields that name one of our own kinds: the reader drops an unknown one, the makers need it known */
const WORDS = new Set(['strokeKind', 'fillSketch', 'connector'])

const evil = <T>(value: unknown) => value as T
/**
 * every text the document gives, replaced one at a time; its numbers are numbers, as the .glad
 * reader refuses or repairs others (export/glad-strict.ts, export/gladoffice-file.ts)
 */
function eachHostile<T extends object>(element: T, run: (hostile: T, key: string) => void) {
  for (const [key, value] of Object.entries(element))
    if (typeof value !== 'number' && !WORDS.has(key)) run({ ...element, [key]: EVIL }, key)
}

it('the canvas makers write drawing only, whatever the document holds', () => {
  const line = (extra: object) =>
    ({
      ...createLine({ x: 0, y: 0, width: 200, height: 100, connector: { kind: 'elbow' } }),
      stroke: '#123456',
      startCap: 'arrow',
      endCap: 'circle',
      startCapSize: { length: 3, width: 3 },
      ...extra,
    }) as LineElement
  for (const kind of [{}, { strokeCompound: 'double' }, { strokeKind: 'hand-drawn' }])
    eachHostile(line(kind), (el, key) =>
      expectDrawing(connectorSvg(el, undefined, `${EVIL}-bands`), `connector ${key}`),
    )
  for (const cap of ['arrow', 'stealth', 'diamond', 'triangle', 'circle', 'square', 'bar'] as const)
    expectDrawing(lineCapSvg(cap, 0, 1, 1, 10, evil(EVIL), EVIL), cap)

  const shape = {
    ...createShape({ width: 100, height: 80 }),
    fill: '#ff0000',
    fillSketch: { style: 'hachure' },
  } as unknown as ShapeElement
  eachHostile(shape, (el, key) =>
    expectDrawing(sketchFillSvg(el, { d: 'M0 0H100V100H0Z' }), `sketch ${key}`),
  )
  expectDrawing(
    drawnSvg(
      drawnGeometry({ id: EVIL, kind: 'hand-drawn', width: 4, d: 'M0 0L90 90', dash: evil(EVIL) }),
      EVIL,
    ),
    'drawn',
  )
  expectDrawing(fadeMaskSvg(EVIL, 100, 0.5, evil(EVIL), 'butt', [0, 0, evil(EVIL), 1]), 'fade mask')
  for (const kind of ['film', EVIL])
    expectDrawing(grainSvg(evil({ kind, size: EVIL, amount: EVIL }), 'grain-1'), 'grain')
  for (const recolor of [
    { kind: 'duotone', colors: [EVIL, EVIL] },
    { kind: 'biLevel', threshold: EVIL },
    { kind: 'clrChange', from: EVIL, to: EVIL, useA: true },
  ])
    expectDrawing(recolorFilter(evil(recolor)), recolor.kind)
  expectDrawing(
    embedPlaceholderSvg(
      { width: 400, height: 300, host: EVIL, title: EVIL, src: EVIL, code: EVIL, kind: 'snippet' },
      EVIL,
    ),
    'embed',
  )
})
