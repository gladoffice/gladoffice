// SPDX-License-Identifier: Apache-2.0
/**
 * Clones (docs/spec/svg-editor.md): a `<use>` shows its original as the source does, on the
 * canvas and in the saved file, by pixels.
 */
import { describe, expect, it } from 'vitest'
import { canvas, difference, svg, usePixels } from './canvas-testing'
import { exportStaticSvg } from './svg-export'
import { importSvg } from './svg-import'

usePixels()

function expectSame(source: string): void {
  const { project } = importSvg(source)
  expect(difference(source, canvas(project)), 'canvas').toBeLessThan(5)
  const saved = exportStaticSvg(project)
  expect(difference(source, saved), 'saved').toBeLessThan(5)
  const reopened = importSvg(saved).project
  expect(difference(source, canvas(reopened)), 'reopened').toBeLessThan(5)
  expect(difference(source, exportStaticSvg(reopened)), 'saved again').toBeLessThan(5)
}

const DOT = '<circle id="a" cx="4" cy="-6" r="9" fill="#06c"/>'
const BOX = '<rect id="a" x="-20" y="-15" width="24" height="16" fill="#06c"/>'
const GRADIENT =
  '<linearGradient id="g" gradientUnits="userSpaceOnUse" x1="-20" x2="4"><stop stop-color="red"/><stop offset="1" stop-color="blue"/></linearGradient>'
const PLACES: Record<string, string> = {
  'both at the root': `<use href="#a" x="-30" opacity=".4"/><g id="a">${DOT.replace(' id="a"', '')}</g>`,
  'a circle at the root': `${DOT}<use href="#a" x="20" y="25"/>`,
  'a moved and turned original': `${BOX.replace('/>', ' transform="translate(9 5) rotate(20)"/>')}<use href="#a" x="20" y="25"/>`,
  'a turned clone': `${BOX}<use href="#a" x="10" transform="rotate(60) scale(1.2)"/>`,
  'an original in defs': `<defs>${BOX}</defs><use href="#a" x="20" y="25"/>`,
  'an original in a group': `<g transform="translate(-9 3)">${BOX}</g><use href="#a" x="20" y="25"/>`,
  'a clone in a group': `${BOX}<g transform="rotate(30)"><use href="#a" x="20" y="25"/></g>`,
  'both in one group': `<g transform="rotate(30)">${BOX}<use href="#a" x="20" y="25"/></g>`,
  'a clone of a clone': `${BOX}<use id="b" href="#a" y="20"/><use href="#b" x="22" transform="scale(.9)"/>`,
  'a clone in a cloned group': `${BOX}<g id="b"><use href="#a" y="20"/></g><use href="#b" x="22"/>`,
  'a clone of a symbol': `<symbol id="s" overflow="visible">${BOX}</symbol><use href="#s" x="20" y="25"/>`,
  'a clip by a drawn shape': `${DOT}<clipPath id="c"><use href="#a" x="5"/></clipPath><rect x="-30" y="-30" width="60" height="60" fill="green" clip-path="url(#c)"/>`,
  'a clipped clone': `<clipPath id="c"><rect x="-10" y="-40" width="20" height="80"/></clipPath>${BOX}<use href="#a" x="10" y="25" clip-path="url(#c)"/>`,
  'a masked clone': `<mask id="c" maskUnits="userSpaceOnUse" x="-50" y="-50" width="100" height="100"><rect x="-10" y="-40" width="20" height="80" fill="#fff"/></mask>${BOX}<use href="#a" x="10" y="25" mask="url(#c)"/>`,
  'an original with a gradient': `<defs>${GRADIENT}</defs>${BOX.replace('#06c', 'url(#g)')}<use href="#a" x="20" y="25"/>`,
  'an original that is clipped': `<clipPath id="c"><rect x="-10" y="-40" width="20" height="80"/></clipPath>${BOX.replace('/>', ' clip-path="url(#c)"/>')}<use href="#a" x="20" y="25"/>`,
  'a place in percent': `${BOX}<use href="#a" x="20%" y="1mm"/>`,
}

describe('clones', () => {
  it.each(Object.entries(PLACES))(
    '%s: a clone is where the source has it, whatever its viewBox',
    (_name, body) => {
      expectSame(svg(body, '-50 -50'))
      expectSame(svg(`<g transform="translate(50 50)">${body}</g>`))
      expectSame(svg(body.replaceAll('"-', '"'), '-3 7'))
    },
  )
})
