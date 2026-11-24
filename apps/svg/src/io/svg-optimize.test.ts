// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { bone, makeProject, rect } from '../bones/testing'
import { createDefaultProject, createRect } from '../model/factories'
import type { Project } from '../model/types'
import { serializeSvgFile } from './svg-file'
import { optimizeMarkup, optimizedSvg } from './svg-optimize'
import {
  DEFAULT_OPTIMIZE_OPTIONS,
  OPTIMIZE_PLUGINS,
  readOptimizeOptions,
  svgoConfig,
} from './svg-optimize-options'

const fading = (): Project => {
  const box = createRect({ id: 'box', name: 'Box', width: 40, height: 20, opacity: 0 })
  return {
    ...createDefaultProject(),
    nodes: { box },
    rootIds: ['box'],
    tracks: [
      {
        id: 'fade',
        nodeId: 'box',
        property: 'opacity',
        keyframes: [
          { id: 'a', time: 0, value: 0, easing: { kind: 'linear' } },
          { id: 'b', time: 1000, value: 1, easing: { kind: 'linear' } },
        ],
      },
    ],
  }
}

describe('Optimized SVG', () => {
  it('the optimized SVG has no editor model or editor attributes and keeps keyframes, SMIL, title and desc', async () => {
    const project = fading()
    const out = await optimizedSvg(project, DEFAULT_OPTIMIZE_OPTIONS)
    expect(out.length).toBeLessThan(serializeSvgFile(project).length)
    expect(out).not.toMatch(/gladoffice|data-name|<metadata/)
    expect(out).toMatch(/@keyframes/)
    const smil =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><title>Logo</title><desc>A red box</desc>' +
      '<rect width="5" height="5"><animate attributeName="opacity" values="0;1" dur="1s"/></rect></svg>'
    const kept = await optimizeMarkup(smil, DEFAULT_OPTIMIZE_OPTIONS)
    expect(kept).toContain('<title>Logo</title>')
    expect(kept).toContain('<desc>A red box</desc>')
    expect(kept).toContain('<animate')
  })

  it('a shape that fades in from opacity 0 is kept', async () => {
    const hidden =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><style>@keyframes f{to{opacity:1}}.a{animation:f 1s infinite}</style>' +
      '<rect class="a" opacity="0" width="5" height="5"/><rect opacity="0" width="5" height="5"><animate attributeName="opacity" to="1" dur="1s"/></rect></svg>'
    const out = await optimizeMarkup(hidden, DEFAULT_OPTIMIZE_OPTIONS)
    expect(out.match(/opacity="0"/g)).toHaveLength(2)
    // SVGO's own default removes both
    const preset = readOptimizeOptions({ plugins: { removeHiddenElems: true } }).options
    expect(await optimizeMarkup(hidden, preset)).not.toMatch(/opacity="0"/)
  })

  it('a bone character keeps its wrapper groups', async () => {
    const project = makeProject({
      bones: [bone('hip', null, 100, 100, 15, 0)],
      nodes: [rect('torso', { x: 80, y: 60 }, 'hip')],
    })
    const out = await optimizedSvg(project, DEFAULT_OPTIMIZE_OPTIONS)
    expect(out).toMatch(/<g class="b-hip">\s*<[a-z]+ /)
  })

  it('an animated rect keeps its geometry attributes, and a d animation from its base keeps its path', async () => {
    const moving =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="5" height="5"><animate attributeName="x" to="5" dur="1s"/></rect></svg>'
    expect(await optimizeMarkup(moving, DEFAULT_OPTIMIZE_OPTIONS)).toContain('<rect')
    const morph =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0 L5 5 L9 0 Z"><animate attributeName="d" to="M0 1 L5 6 L9 1 Z" dur="1s"/></path></svg>'
    expect(await optimizeMarkup(morph, DEFAULT_OPTIMIZE_OPTIONS)).toContain('d="M0 0 L5 5 L9 0 Z"')
  })

  it("the options are SVGO's defaults but for the documented ones", () => {
    const differ = OPTIMIZE_PLUGINS.filter((each) => each.on !== each.preset).map((each) => each.id)
    expect(differ.sort()).toEqual(
      ['collapseGroups', 'convertShapeToPath', 'inlineStyles', 'removeHiddenElems'].sort(),
    )
    const config = svgoConfig(DEFAULT_OPTIMIZE_OPTIONS, '<svg/>')
    expect(config).toMatchObject({ multipass: false, floatPrecision: 3 })
    expect(config.plugins[0]).toEqual({
      name: 'preset-default',
      params: {
        overrides: {
          collapseGroups: false,
          convertShapeToPath: false,
          inlineStyles: false,
          removeHiddenElems: false,
          convertPathData: { transformPrecision: 5 },
          convertTransform: { transformPrecision: 5 },
        },
      },
    })
    expect(config.plugins).toHaveLength(1)
    const titled = readOptimizeOptions({ plugins: { removeTitle: true } }).options
    expect(svgoConfig(titled, '<svg/>').plugins).toContain('removeTitle')
  })

  it('unknown options are refused, numbers are clamped', () => {
    const { options, unknown } = readOptimizeOptions({
      floatPrecision: 12,
      pretty: true,
      colour: 1,
      plugins: { removeTitle: true, makeItSmall: true },
    })
    expect(unknown).toEqual(['colour', 'plugins.makeItSmall'])
    expect(options).toMatchObject({ floatPrecision: 8, pretty: true, multipass: false })
    expect(options.plugins.removeTitle).toBe(true)
  })

  it('precision, multipass and pretty print change the output', async () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><g><path d="M0.123456 0.123456 L5.5 5.5"/></g></svg>'
    const one = readOptimizeOptions({ floatPrecision: 1 }).options
    expect(await optimizeMarkup(svg, one)).toContain('d="m.1.1 5.4 5.4"')
    const pretty = readOptimizeOptions({ pretty: true, indent: 4 }).options
    expect(await optimizeMarkup(svg, pretty)).toMatch(/\n {4}<g>\n {8}<path/)
  })
})
