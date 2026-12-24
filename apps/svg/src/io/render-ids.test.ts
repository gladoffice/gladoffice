// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { gradientId, shapeAttributes } from '../components/CanvasStage/scene'
import { createForeign, createRect } from '../model/factories'
import type { Project } from '../model/types'
import { createRenderIdScope, scopeMarkupIds } from './render-ids'
import { exportStaticSvg } from './svg-export'

function project(): Project {
  const painted = createRect({
    id: 'card',
    width: 10,
    height: 10,
    fill: { kind: 'linear-gradient', from: { x: 0, y: 0 }, to: { x: 10, y: 0 }, stops: [] },
    attrs: { id: 'card', 'clip-path': 'url(#clip)', style: 'mask:url("#m")' },
  })
  const used = createForeign({
    id: 'use',
    tag: 'use',
    markup: '<use xlink:href="#card" data-id="keep"/>',
  })
  return {
    schema: 1,
    id: 'p',
    name: 'Ids',
    width: 20,
    height: 20,
    background: '#fff',
    fps: 30,
    duration: 1000,
    nodes: { card: painted, use: used },
    rootIds: ['card', 'use'],
    tracks: [],
    preserved: {
      rootAttributes: {},
      head: [],
      defs: '<clipPath id="clip"><rect width="5" height="5"/></clipPath><mask id=\'m\'/>',
    },
  }
}

describe('render-time ids', () => {
  it('two tabs render with distinct gradient and definition ids', () => {
    const source = project()
    const first = createRenderIdScope('a-').project(source)
    const second = createRenderIdScope('b-').project(source)

    expect(gradientId('card', 'fill', 'a-')).not.toBe(gradientId('card', 'fill', 'b-'))
    expect(shapeAttributes(first.nodes.card!, 'a-').fill).toBe(
      `url(#${gradientId('card', 'fill', 'a-')})`,
    )

    expect(first.preserved?.defs).toBe(
      '<clipPath id="a-clip"><rect width="5" height="5"/></clipPath><mask id=\'a-m\'/>',
    )
    expect(second.preserved?.defs).toContain('id="b-clip"')
    expect(first.nodes.card!.attrs).toEqual({
      id: 'a-card',
      'clip-path': 'url(#a-clip)',
      style: 'mask:url("#a-m")',
    })
    const use = first.nodes.use!
    expect(use.type === 'foreign' && use.markup).toBe('<use xlink:href="#a-card" data-id="keep"/>')
    // Node ids, which the canvas uses to find layers, stay as they are.
    expect(Object.keys(first.nodes)).toEqual(['card', 'use'])
    expect(first.nodes.card!.id).toBe('card')
  })

  it('every way to name an id is renamed, and nothing that only looks like one', () => {
    const p = (markup: string) => scopeMarkupIds(markup, 'p_')
    expect(p(`<rect fill="url('#My id')" style="mask:URL(&quot;#m&quot;)"/>`)).toBe(
      `<rect fill="url('#p_My id')" style="mask:URL(&quot;#p_m&quot;)"/>`,
    )
    expect(p('<animate begin="0.5s;a-1.end+1s; b.click" end="indefinite"/>')).toBe(
      '<animate begin="0.5s;p_a-1.end+1s; p_b.click" end="indefinite"/>',
    )
    expect(p('<g aria-labelledby="a b" fill="#abc" x:path-effect="#e1;#e2"/>')).toBe(
      '<g aria-labelledby="p_a p_b" fill="#abc" x:path-effect="#p_e1;#p_e2"/>',
    )
    expect(p('<style>.a{fill:url(#g)}</style><text> id="x" url(#g)</text>')).toBe(
      '<style>.a{fill:url(#p_g)}</style><text> id="x" url(#g)</text>',
    )
  })

  it('keeps saved and exported ids clean', () => {
    const source = project()
    createRenderIdScope('a-').project(source)
    const svg = exportStaticSvg(source)
    expect(svg).toContain('id="clip"')
    expect(svg).toContain('url(#clip)')
    expect(svg).toContain('id="gradient-1"')
    expect(source.nodes.card!.attrs?.id).toBe('card')
  })

  it('rewrites a node once, not on every frame', () => {
    const scope = createRenderIdScope('a-')
    const source = project()
    const first = scope.project(source)
    const next = scope.project({ ...source, nodes: { ...source.nodes } })
    expect(next.nodes.card).toBe(first.nodes.card)
    expect(scopeMarkupIds('<g id="x"><use href="#x"/></g>', 'p-')).toBe(
      '<g id="p-x"><use href="#p-x"/></g>',
    )
  })
})
