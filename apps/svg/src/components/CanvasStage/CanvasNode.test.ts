// SPDX-License-Identifier: Apache-2.0
import { render as renderComponent } from '@testing-library/svelte'
import type { Component } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createForeign, createGroup, createRect } from '../../model/factories'
import type { Project, SceneNode } from '../../model/types'
import CanvasNode from './CanvasNode.svelte'
import SceneDefs from './SceneDefs.svelte'

function projectWith(nodes: SceneNode[], preserved?: Project['preserved']): Project {
  return {
    schema: 1,
    id: 'canvas',
    name: 'Canvas',
    width: 100,
    height: 100,
    background: '#ffffff',
    fps: 30,
    duration: 1000,
    nodes: Object.fromEntries(nodes.map((node) => [node.id, node])),
    rootIds: [nodes[0].id],
    tracks: [],
    preserved,
  }
}

/** Mounts an SVG fragment component inside an `<svg>`, where the canvas uses it. */
function render<Props extends Record<string, unknown>>(
  component: Component<Props>,
  props: Props,
): { container: Element; cleanup(): void } {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  document.body.appendChild(svg)
  const { unmount } = renderComponent(component, { target: svg, props })
  return {
    container: svg,
    cleanup: () => {
      unmount()
      svg.remove()
    },
  }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('CanvasNode', () => {
  it('renders preserved attributes without warnings and lets mapped props win', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const card = createRect({
      id: 'card',
      width: 10,
      height: 10,
      fill: { kind: 'solid', color: '#123456' },
      attrs: {
        id: 'source-id',
        class: 'cls-1',
        'clip-path': 'url(#clipA)',
        'fill-opacity': '0.5',
        filter: 'url(#blurA)',
        'inkscape:label': 'Layer 1',
        fill: 'ignored',
      },
      preservedChildren: '<title>Card</title>',
    })
    const project = projectWith([card])
    const { container, cleanup } = render(CanvasNode, { nodes: project.nodes, id: card.id })

    const rect = container.querySelector('rect')!
    expect(rect.getAttribute('id')).toBe('source-id')
    expect(rect.getAttribute('class')).toBe('cls-1')
    expect(rect.getAttribute('clip-path')).toBe('url(#clipA)')
    expect(rect.getAttribute('fill-opacity')).toBe('0.5')
    expect(rect.getAttribute('filter')).toBe('url(#blurA)')
    expect(rect.getAttribute('fill')).toBe('#123456')
    expect(container.querySelector('title')).toBeNull()
    expect(errors).not.toHaveBeenCalled()
    cleanup()
  })

  it('lets the model win over preserved geometry and keeps an unmappable paint', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const card = createRect({
      id: 'card',
      width: 10,
      height: 20,
      fill: { kind: 'none' },
      attrs: { width: '999', height: '999', fill: 'url(#radialGrad)', ry: '3' },
    })
    const project = projectWith([card])
    const { container, cleanup } = render(CanvasNode, { nodes: project.nodes, id: card.id })

    const rect = container.querySelector('rect')!
    expect(rect.getAttribute('width')).toBe('10')
    expect(rect.getAttribute('height')).toBe('20')
    // An unmappable paint (here a radial gradient the model cannot hold) renders as kept.
    expect(rect.getAttribute('fill')).toBe('url(#radialGrad)')
    // the model's ry wins too: none, so the corners follow rx
    expect(rect.getAttribute('ry')).toBeNull()
    expect(errors).not.toHaveBeenCalled()
    cleanup()
  })

  it('renders group attributes and foreign markup', () => {
    const foreign = createForeign({ id: 'used', tag: 'use', markup: '<use href="#card"/>' })
    const group = createGroup({
      id: 'layer',
      children: [foreign.id],
      attrs: { 'inkscape:groupmode': 'layer' },
    })
    const project = projectWith([group, foreign])
    const { container, cleanup } = render(CanvasNode, { nodes: project.nodes, id: group.id })

    // jsdom 30's selector engine cannot match an escaped `inkscape:` attribute name.
    expect(
      container.querySelector('g[data-node-id="layer"]')?.getAttribute('inkscape:groupmode'),
    ).toBe('layer')
    expect(container.querySelector('[data-node-type="foreign"]')?.innerHTML).toBe(
      '<use href="#card"></use>',
    )
    cleanup()
  })

  it("a foreign label's stylesheet never reaches the editor's page", () => {
    const markup =
      '<foreignObject width="80" height="20"><div xmlns="http://www.w3.org/1999/xhtml">' +
      '<style>button{display:none}</style><b>label</b></div></foreignObject>'
    const foreign = createForeign({ id: 'label', tag: 'foreignObject', markup })
    const project = projectWith([foreign])
    const { container, cleanup } = render(CanvasNode, { nodes: project.nodes, id: foreign.id })
    const drawn = container.querySelector('[data-node-type="foreign"]')!
    expect(drawn.querySelector('b')?.textContent).toBe('label')
    expect(document.querySelectorAll('style')).toHaveLength(0)
    // the node keeps its markup for the saved file
    expect(project.nodes.label).toMatchObject({ markup })
    cleanup()
  })

  it('kept markup is drawn from its parsed elements, each checked again', () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    // as a store that skipped the import's sanitising would hold it
    const hostile =
      '<foreignObject width="80" height="20" onclick="alert(1)">' +
      '<div xmlns="http://www.w3.org/1999/xhtml" class="toolbar" data-opens-document="" data-node-id="x" style="color:red">' +
      '<!--><iframe src="https://attacker.example/"></iframe>--><iframe src="/x"></iframe><b>label</b></div>' +
      '</foreignObject><use xlink:href="#card"/><script>alert(2)</script>'
    const foreign = createForeign({ id: 'label', tag: 'foreignObject', markup: hostile })
    const project = projectWith([foreign], { rootAttributes: {}, head: [], defs: hostile })
    for (const mounted of [
      render(CanvasNode, { nodes: project.nodes, id: foreign.id }),
      render(SceneDefs, { project }),
    ]) {
      const drawn = mounted.container
      expect(drawn.querySelector('b')?.textContent).toBe('label')
      expect(drawn.querySelector('iframe, script, [onclick]')).toBeNull()
      const label = drawn.querySelector('div')!
      expect(label.namespaceURI).toBe('http://www.w3.org/1999/xhtml')
      // nothing the app's own stylesheet or click handlers look for
      expect(label.getAttributeNames()).toEqual(['style'])
      const use = drawn.querySelector('use')!
      expect(use.getAttributeNS('http://www.w3.org/1999/xlink', 'href')).toBe('#card')
      mounted.cleanup()
    }
    expect(errors).not.toHaveBeenCalled()
  })

  it('markup that changes is drawn anew, and markup that does not is left alone', async () => {
    const foreign = createForeign({ id: 'f', tag: 'use', markup: '<use href="#a"/>' })
    const target = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    document.body.append(target)
    const { rerender, unmount } = renderComponent(CanvasNode, {
      target,
      props: { nodes: { f: foreign }, id: 'f' },
    })
    const first = target.querySelector('use')
    await rerender({ nodes: { f: { ...foreign, opacity: 0.5 } } })
    expect(target.querySelector('use')).toBe(first)
    await rerender({ nodes: { f: { ...foreign, markup: '<use href="#b"/>' } } })
    expect(target.querySelectorAll('use')).toHaveLength(1)
    expect(target.querySelector('use')?.getAttribute('href')).toBe('#b')
    unmount()
    target.remove()
  })
})

describe('SceneDefs', () => {
  it('injects the preserved definitions next to the generated gradients', () => {
    const card = createRect({
      id: 'card',
      fill: {
        kind: 'linear-gradient',
        from: { x: 0, y: 0 },
        to: { x: 10, y: 0 },
        stops: [{ offset: 0, color: '#000000', opacity: 1 }],
      },
    })
    const project = projectWith([card], {
      rootAttributes: {},
      head: [],
      defs: '<clipPath id="clipA"><rect width="4" height="4"/></clipPath>',
    })
    const { container, cleanup } = render(SceneDefs, { project })

    expect(container.querySelector('#clipA')).not.toBeNull()
    expect(container.querySelector('linearGradient')).not.toBeNull()
    cleanup()
  })

  it('a clipping group draws its others cut by the top shape and a kept group clip stays', () => {
    const photo = createRect({ id: 'photo', width: 50, height: 50 })
    const lens = createRect({ id: 'lens', width: 10, height: 10 })
    const clipping = {
      ...createGroup({ id: 'g', children: ['photo', 'lens'] }),
      clip: true as const,
    }
    const project = projectWith([clipping, photo, lens])
    const clipped = render(CanvasNode, { nodes: project.nodes, id: 'g' })
    const group = clipped.container.querySelector('[data-node-id="g"]')!
    expect(group.getAttribute('clip-path')).toMatch(/^url\(#clip-g\)$/)
    expect(clipped.container.querySelector('[data-node-id="lens"]')).toBeNull()
    clipped.cleanup()
    const kept = {
      ...createGroup({ id: 'k', children: ['photo'] }),
      attrs: { 'clip-path': 'url(#c)' },
    }
    const plain = render(CanvasNode, { nodes: projectWith([kept, photo]).nodes, id: 'k' })
    expect(plain.container.querySelector('[data-node-id="k"]')!.getAttribute('clip-path')).toBe(
      'url(#c)',
    )
    plain.cleanup()
  })
})
