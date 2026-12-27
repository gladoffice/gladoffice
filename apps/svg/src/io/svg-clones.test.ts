// SPDX-License-Identifier: Apache-2.0
/**
 * Clones (docs/spec/svg-editor.md): a `<use>` shows its original as the source does, on the
 * canvas and in the saved file, by pixels.
 */
import { describe, expect, it } from 'vitest'
import { applySvgOpsWith } from '../agent/svg-ops'
import { serializeSvgFile } from './svg-file'
import { forAll, SetNodePropsCommand } from '../store/commands'
import { UngroupCommand } from '../store/structure-commands'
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
  'a place in em': `${BOX}<use href="#a" font-size="24" x="1em"/>`,
}

const BARE = '<rect id="a" x="8" y="8" width="24" height="16"/>'
const PAINTS: Record<string, string> = {
  'a fill of its own': `${BARE}<use href="#a" x="40" fill="#fc0"/>`,
  'no fill and a stroke': `${BARE}<use href="#a" y="40" style="fill:none;stroke:#d00;stroke-width:6"/>`,
  'a group of unset shapes': `<g id="a"><g>${BARE.replace(' id="a"', '')}<circle cx="20" cy="40" r="6" stroke="blue"/></g></g><use href="#a" x="40" fill="#fc0"/>`,
  'an original in a group': `<g>${BARE}</g><use href="#a" x="40" fill="#fc0" stroke="red"/>`,
  'an explicit black': `${BARE.replace('/>', ' fill="black"/>')}<use href="#a" x="40" fill="#fc0"/>`,
  'an explicit no stroke': `${BARE.replace('/>', ' stroke="none"/>')}<use href="#a" x="40" stroke="#fc0" stroke-width="6"/>`,
  'an inner fill': `<g id="a" fill="green">${BARE.replace(' id="a"', '')}</g><use href="#a" x="40" fill="#fc0"/>`,
  'the fill of its group': `${BARE}<g fill="#fc0"><use href="#a" x="40"/></g>`,
  'a stroke of its group': `<defs>${BARE}</defs><g stroke="#fc0" stroke-width="5"><use href="#a" x="40"/></g>`,
  'a clone of a clone': `${BARE}<use id="b" href="#a" x="40"/><use href="#b" y="40" fill="#fc0"/>`,
  'a class': `<style>.y{fill:#fc0} rect{stroke:none}</style>${BARE}<use class="y" href="#a" x="40"/>`,
}

describe('clones', () => {
  it.each(Object.entries(PAINTS))('%s: a clone has the paint the source gives it', (_name, body) =>
    expectSame(svg(body)),
  )

  it('an unset fill the user sets reaches the original and its clones, as SVG has it', () => {
    const { project } = importSvg(svg(PAINTS['a fill of its own']!))
    const set = (color: string) =>
      SetNodePropsCommand(['a'], forAll({ fill: { kind: 'solid', color } })).apply(project)
    for (const color of ['#cc0000', '#000000']) {
      const wanted = svg(PAINTS['a fill of its own']!.replace('/>', ` fill="${color}"/>`))
      expect(difference(wanted, canvas(set(color))), 'canvas').toBeLessThan(5)
      expect(difference(wanted, exportStaticSvg(set(color))), 'saved').toBeLessThan(5)
    }
    expect(project.nodes.a!.fill).toEqual({ kind: 'solid', color: '#000000' })
  })

  it.each([
    ['', 'fill="black" stroke="none"'],
    ['', 'style="fill:#000;stroke:none"'],
    ['<style>.k{fill:#000;stroke:none}</style>', 'class="k"'],
  ])('a black its group says stays when that group goes: %s %s', (sheet, says) => {
    const source = svg(
      `${sheet}<g id="a" fill="red" stroke="blue"><g id="n" ${says}>${BARE.replace(' id="a"', '')}</g></g><use href="#a" x="40"/>`,
    )
    expectSame(source)
    const ungrouped = UngroupCommand('n').apply(importSvg(source).project)
    expect(difference(source, canvas(ungrouped)), 'canvas').toBeLessThan(5)
    expect(difference(source, exportStaticSvg(ungrouped)), 'saved').toBeLessThan(5)
  })

  it.each(Object.entries(PLACES))(
    '%s: a clone is where the source has it, whatever its viewBox',
    (_name, body) => {
      expectSame(svg(body, '-50 -50'))
      expectSame(svg(`<g transform="translate(50 50)">${body}</g>`))
      expectSame(svg(body.replaceAll('"-', '"'), '-3 7'))
    },
  )
})

it('an unrelated edit keeps each use’s inherited style', () => {
  const body =
    '<g fill="red" stroke="orange" stroke-width="3" font-family="serif" font-size="16" opacity=".8"><g id="dot"><circle cx="15" cy="50" r="10"/><text y="85">A</text></g></g>' +
    '<use x="35" xlink:href="#dot" fill="blue" stroke="green" font-family="sans-serif"/><use x="70" href="#dot" fill="green"/>'
  const edited = applySvgOpsWith(importSvg(svg(body)).project, [
    { op: 'addRect', x: 1, y: 1, width: 2, height: 2 },
  ])
  if (!('project' in edited)) throw new Error(JSON.stringify(edited))
  const saved = serializeSvgFile(edited.project)
  expect(difference(svg(body), saved)).toBeLessThan(5)
  const doc = new DOMParser().parseFromString(saved, 'image/svg+xml')
  expect(doc.querySelector('#dot')!.outerHTML).not.toMatch(
    / (fill|stroke|font-family|font-size|opacity)=/,
  )
  expect(doc.querySelector('g[font-family="serif"]')?.getAttribute('font-size')).toBe('16')
})

it('two uses inherit font sizes from their own groups', () => {
  const { project } = importSvg(
    svg(
      '<text id="word">A</text><g font-size="12"><use href="#word"/></g><g font-size="24"><use href="#word" x="30"/></g>',
    ),
  )
  const doc = new DOMParser().parseFromString(serializeSvgFile(project), 'image/svg+xml')
  expect(doc.querySelector('#word')!.hasAttribute('font-size')).toBe(false)
  expect(
    Array.from(doc.querySelectorAll('use'), (u) =>
      u.closest('g[font-size]')?.getAttribute('font-size'),
    ),
  ).toEqual(['12', '24'])
})

it('an original stays editable where its clone stands in the same style', () => {
  const { project } = importSvg(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" fill="none" font-family="serif"><g stroke="red"><rect id="box" width="9" height="9"/><text id="word" y="40">A</text><use href="#box" x="20"/><use href="#word" x="20"/></g></svg>`,
  )
  const types = Object.values(project.nodes).map((node) => node.type)
  expect(types).toContain('rect')
  expect(types).toContain('text')
})
