import type { ReactElement } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createForeign, createGroup, createRect } from '../../model/factories'
import type { Project, SceneNode } from '../../model/types'
import { SceneDefs, renderNode } from './renderNode'

function projectWith(nodes: SceneNode[], preserved?: Project['preserved']): Project {
  return {
    version: 1,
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

function render(element: ReactElement): { container: HTMLElement; cleanup(): void } {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  flushSync(() => root.render(<svg>{element}</svg>))
  return {
    container,
    cleanup: () => {
      flushSync(() => root.unmount())
      container.remove()
    },
  }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('renderNode', () => {
  it('renders preserved attributes without React warnings and lets mapped props win', () => {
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
    const { container, cleanup } = render(renderNode(projectWith([card]), card.id)!)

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
    const { container, cleanup } = render(renderNode(projectWith([card]), card.id)!)

    const rect = container.querySelector('rect')!
    expect(rect.getAttribute('width')).toBe('10')
    expect(rect.getAttribute('height')).toBe('20')
    // The model has no radial gradient, so the preserved paint renders instead.
    expect(rect.getAttribute('fill')).toBe('url(#radialGrad)')
    expect(rect.getAttribute('ry')).toBe('3')
    expect(errors).not.toHaveBeenCalled()
    cleanup()
  })

  it('renders group attributes and foreign markup', () => {
    const foreign = createForeign({ id: 'used', tag: 'use', markup: '<use href="#card"/>' })
    const group = createGroup({ id: 'layer', children: [foreign.id], attrs: { 'inkscape:groupmode': 'layer' } })
    const project = projectWith([group, foreign])
    const { container, cleanup } = render(renderNode(project, group.id)!)

    expect(container.querySelector('g[inkscape\\:groupmode="layer"]')).not.toBeNull()
    expect(container.querySelector('[data-node-type="foreign"]')?.innerHTML).toBe('<use href="#card"></use>')
    cleanup()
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
    const { container, cleanup } = render(<SceneDefs project={project} />)

    expect(container.querySelector('#clipA')).not.toBeNull()
    expect(container.querySelector('linearGradient')).not.toBeNull()
    cleanup()
  })
})
