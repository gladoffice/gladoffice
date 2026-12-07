// SPDX-License-Identifier: Apache-2.0
// Every stroke's width and parts are read as a browser reads them: units converted, the
// CSS cascade followed (docs/spec/svg-editor.md, Kept paints).
import { describe, expect, it } from 'vitest'
import { importSvg } from './svg-import'

function strokeOf(body: string, viewBox = '0 0 100 100') {
  const { project, warnings } = importSvg(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">${body}</svg>`,
  )
  const node = Object.values(project.nodes).find((item) => item.name === 'p' || item.id === 'p')
  return { stroke: node?.stroke, warnings }
}

const width = (value: string, viewBox?: string) =>
  strokeOf(`<path id="p" d="M0 0 L50 50" stroke="red" stroke-width="${value}"/>`, viewBox).stroke
    ?.width

describe('stroke cascade', () => {
  it('the stroke cascade follows CSS', () => {
    const paint = (body: string) => {
      const stroke = strokeOf(body).stroke
      return stroke?.paint.kind === 'solid' ? stroke.paint.color : (stroke?.paint.kind ?? null)
    }
    const red = '#ff0000'
    const blue = '#0000ff'
    // an earlier !important beats a later duplicate; otherwise the last one wins
    expect(paint(`<path id="p" d="M0 0H9" style="stroke:red !important;stroke:blue"/>`)).toBe(red)
    expect(paint(`<path id="p" d="M0 0H9" style="stroke:red;stroke:blue"/>`)).toBe(blue)
    // comments are no part of a value, even one holding a semicolon
    expect(paint(`<path id="p" d="M0 0H9" style="stroke:/* a;b */ blue"/>`)).toBe(blue)
    // presentation attribute < stylesheet < inline < stylesheet !important
    const sheet = (rule: string, rest: string) =>
      paint(`<style>#p { ${rule} }</style><path id="p" d="M0 0H9" ${rest}/>`)
    expect(sheet('stroke: red', 'stroke="blue"')).toBe(red)
    expect(sheet('stroke: red', 'style="stroke:blue"')).toBe(blue)
    expect(sheet('stroke: red !important', 'style="stroke:blue"')).toBe(red)
    expect(sheet('stroke: red !important', 'style="stroke:blue !important"')).toBe(blue)
    // var() reads a custom property of the layer or an ancestor, else its fallback; one
    // that resolves to nothing inherits
    expect(paint(`<g style="--c: red"><path id="p" d="M0 0H9" style="stroke:var(--c)"/></g>`)).toBe(
      red,
    )
    expect(paint(`<path id="p" d="M0 0H9" style="stroke:var(--c, blue)"/>`)).toBe(blue)
    expect(
      paint(`<g stroke="blue"><path id="p" d="M0 0H9" stroke="red" style="stroke:var(--c)"/></g>`),
    ).toBe(blue)
    expect(
      strokeOf(`<path id="p" d="M0 0H9" stroke="red" style="stroke-width:var(--w, 3)"/>`).stroke
        ?.width,
    ).toBe(3)
    // a presentation attribute takes var() too; a :root palette reaches every layer
    expect(
      strokeOf(`<path id="p" d="M0 0H9" stroke="red" stroke-width="var(--w, 3)"/>`).stroke?.width,
    ).toBe(3)
    expect(
      paint(
        `<style>:root { --ink: blue } .line { stroke: var(--ink) }</style><path id="p" class="line" d="M0 0H9"/>`,
      ),
    ).toBe(blue)
    // a custom property holding a var() is computed where it is set
    expect(
      paint(
        `<g style="--base:red; --ink:var(--base)"><path id="p" d="M0 0H9" style="--base:blue; stroke:var(--ink)"/></g>`,
      ),
    ).toBe(red)
  })
})

describe('stroke width units', () => {
  it('a width in mm or pt is converted to user units', () => {
    expect(width('2mm')).toBeCloseTo((2 * 96) / 25.4)
    expect(width('0.75pt')).toBeCloseTo(1)
    expect(width('1in')).toBeCloseTo(96)
    expect(width('3px')).toBe(3)
    expect(width('3')).toBe(3)
    // a font unit is of the layer's font size
    expect(
      strokeOf(`<g font-size="32"><path id="p" d="M0 0H9" stroke="red" stroke-width=".25em"/></g>`)
        .stroke?.width,
    ).toBe(8)
    // an invalid value is ignored (the inherited width), never its numeric prefix
    const invalid = strokeOf(`<path id="p" d="M0 0 L50 50" stroke="red" stroke-width="4foo"/>`)
    expect(invalid.stroke?.width).toBe(1)
    expect(invalid.warnings.join(' ')).toContain('stroke-width')
  })

  it('a percentage width is resolved against the viewport', () => {
    // SVG resolves a stroke-width percentage against the viewport's normalised diagonal
    expect(width('10%', '0 0 300 400')).toBeCloseTo(Math.sqrt((300 ** 2 + 400 ** 2) / 2) / 10)
    expect(width('1%')).toBeCloseTo(1)
  })
})
