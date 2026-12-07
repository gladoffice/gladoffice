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

describe('stroke width units', () => {
  it('a width in mm or pt is converted to user units', () => {
    expect(width('2mm')).toBeCloseTo((2 * 96) / 25.4)
    expect(width('0.75pt')).toBeCloseTo(1)
    expect(width('1in')).toBeCloseTo(96)
    expect(width('3px')).toBe(3)
    expect(width('3')).toBe(3)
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
