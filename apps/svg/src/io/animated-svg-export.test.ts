// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { sampleTrack } from '../engine/sample'
import { createPath, createRect } from '../model/factories'
import type { AnimTrack, Project, SceneNode } from '../model/types'
import { exportAnimatedSvg } from './animated-svg-export'

function track(
  id: string,
  nodeId: string,
  property: AnimTrack['property'],
  keyframes: AnimTrack['keyframes'],
): AnimTrack {
  return { id, nodeId, property, keyframes }
}

function projectWithTracks(nodes: SceneNode[], tracks: AnimTrack[]): Project {
  return {
    schema: 1,
    id: 'animated-export',
    name: 'Animated export & preview',
    width: 320,
    height: 180,
    background: '#ffffff',
    fps: 30,
    duration: 1000,
    nodes: Object.fromEntries(nodes.map((node) => [node.id, node])),
    rootIds: nodes.map((node) => node.id),
    tracks,
  }
}

function occurrences(value: string, search: string): number {
  return value.split(search).length - 1
}

describe('exportAnimatedSvg', () => {
  it('writes grouped CSS animations with edge holds, easing, and editor transform order', () => {
    const shape = createRect({
      id: 'shape',
      name: 'Shape',
      width: 40,
      height: 20,
      transform: { x: 5, y: 7, rotation: 8, scaleX: 1.2, scaleY: 0.8, anchorX: 20, anchorY: 10 },
      fill: { kind: 'solid', color: '#112233' },
      opacity: 0.9,
      stroke: {
        paint: { kind: 'solid', color: '#445566' },
        width: 2,
        cap: 'round',
        join: 'miter',
        dash: [8, 4],
        dashOffset: 0,
      },
    })
    const project = projectWithTracks(
      [shape],
      [
        track('x', shape.id, 'x', [
          { id: 'x1', time: 250, value: 10, easing: { kind: 'preset', name: 'easeInQuad' } },
          { id: 'x2', time: 750, value: 50, easing: { kind: 'hold' } },
        ]),
        track('fill', shape.id, 'fillColor', [
          { id: 'f1', time: 0, value: '#112233', easing: { kind: 'linear' } },
          { id: 'f2', time: 1000, value: '#abcdef', easing: { kind: 'linear' } },
        ]),
        track('opacity', shape.id, 'opacity', [
          { id: 'o1', time: 0, value: 0.9, easing: { kind: 'hold' } },
          { id: 'o2', time: 500, value: 0.2, easing: { kind: 'linear' } },
        ]),
        track('stroke-width', shape.id, 'strokeWidth', [
          { id: 's1', time: 0, value: 2, easing: { kind: 'linear' } },
          { id: 's2', time: 1000, value: 6, easing: { kind: 'linear' } },
        ]),
        track('stroke-color', shape.id, 'strokeColor', [
          { id: 'c1', time: 0, value: '#445566', easing: { kind: 'linear' } },
          { id: 'c2', time: 1000, value: '#ffffff', easing: { kind: 'linear' } },
        ]),
        track('dash', shape.id, 'dashOffset', [
          {
            id: 'd1',
            time: 0,
            value: 0,
            easing: { kind: 'bezier', p1: { x: 0.1, y: 0.2 }, p2: { x: 0.3, y: 0.4 } },
          },
          { id: 'd2', time: 1000, value: 24, easing: { kind: 'linear' } },
        ]),
      ],
    )

    const svg = exportAnimatedSvg(project, { loop: true })

    expect(svg).toContain('<g class="n-shape"><rect class="n-el"')
    expect(svg).toContain('transform-origin:20px 10px')
    expect(svg).toContain('transform:translate(5px, 7px) rotate(8deg) scale(1.2, 0.8)')
    expect(svg).toContain('25%{transform:translate(10px, 7px) rotate(8deg) scale(1.2, 0.8)')
    expect(svg).toContain('75%{transform:translate(50px, 7px) rotate(8deg) scale(1.2, 0.8)')
    expect(svg).toContain('cubic-bezier(0.55, 0.085, 0.68, 0.53)')
    expect(svg).toContain('cubic-bezier(0.1, 0.2, 0.3, 0.4)')
    expect(svg).toContain('steps(1, end)')
    expect(svg).toContain('animation-duration:1000ms')
    expect(svg).toContain('animation-iteration-count:infinite')
    expect(svg).toContain('animation-fill-mode:forwards')
    expect(occurrences(svg, '@keyframes n-shape-transform{')).toBe(1)
    expect(occurrences(svg, '@keyframes n-shape-fillColor{')).toBe(1)
    expect(occurrences(svg, '@keyframes n-shape-opacity{')).toBe(1)
    expect(occurrences(svg, '@keyframes n-shape-strokeWidth{')).toBe(1)
    expect(occurrences(svg, '@keyframes n-shape-strokeColor{')).toBe(1)
    expect(occurrences(svg, '@keyframes n-shape-dashOffset{')).toBe(1)
    expect(svg).toContain('stroke:#ffffff')
    expect(svg).toContain('0%{transform:translate(10px, 7px)')
    expect(svg).toContain('100%{transform:translate(50px, 7px)')

    const parsed = new DOMParser().parseFromString(svg, 'image/svg+xml')
    expect(parsed.querySelector('parsererror')).toBeNull()
    const wrapper = parsed.querySelector('.n-shape')
    expect(wrapper?.getAttribute('transform')).toBeNull()
    expect(wrapper?.firstElementChild?.getAttribute('transform')).toBeNull()
    expect(wrapper?.firstElementChild?.getAttribute('fill')).toBe('#112233')
  })

  it('two keys at one time stay a jump in the animated SVG', () => {
    const linear = { kind: 'linear' } as const
    const jump = (values: (number | string)[]) =>
      [0, 500, 500, 1000].map((time, index) => ({
        id: `k${index}`,
        time,
        value: values[index]!,
        easing: linear,
      }))
    const shape = createPath({ id: 'shape', name: 'Shape', d: 'M0 0 L1 1' })
    const exported = exportAnimatedSvg(
      projectWithTracks(
        [shape],
        [
          track('o', 'shape', 'opacity', jump([1, 1, 0.2, 0.6])),
          track('x', 'shape', 'x', jump([0, 10, 20, 40])),
          track('d', 'shape', 'pathD', jump(['M0 0 L1 1', 'M0 0 L2 2', 'M0 0 L3 3', 'M0 0 L4 4'])),
        ],
      ),
      { loop: false },
    )
    expect(exported).toMatch(
      /[^.]50%\{opacity:1;[^}]*\}50\.01%\{opacity:0\.2;[^}]*\}100%\{opacity:0\.6;/,
    )
    expect(exported).toMatch(
      /[^.]50%\{transform:translate\(10px, 0px\)[^}]*\}50\.01%\{transform:translate\(20px, 0px\)/,
    )
    expect(exported).toContain('keyTimes="0;0.5;0.5001;1"')
    expect(exported).toContain('values="M0 0 L1 1;M0 0 L2 2;M0 0 L3 3;M0 0 L4 4"')
  })

  it('at the time of a jump the animated SVG shows the value the canvas shows', () => {
    const keys = (times: number[]) =>
      track(
        'o',
        'shape',
        'opacity',
        times.map((time, index) => ({
          id: `k${index}`,
          time,
          value: [1, 0.8, 0.5, 0.2][index]!,
          easing: { kind: 'linear' },
        })),
      )
    for (const times of [
      [0, 500, 500, 1000],
      [0, 500, 500, 500],
      [0, 0, 500, 1000],
      [500, 500, 500, 500],
      [0, 500, 1000, 1000],
    ]) {
      const opacity = keys(times)
      const exported = exportAnimatedSvg(
        projectWithTracks([createPath({ id: 'shape', name: 'Shape', d: 'M0 0 L1 1' })], [opacity]),
        { loop: false },
      )
      for (const time of times)
        expect(
          new RegExp(`[{}]${time / 10}%\\{opacity:([\\d.]+);`).exec(exported)?.[1],
          `${times} at ${time}`,
        ).toBe(String(sampleTrack(opacity, time)))
    }
  })

  it('uses spline SMIL for compatible path data and honors loop versus one-shot export', () => {
    const morph = createPath({ id: 'morph', name: 'Morph', d: 'M0 0 L20 0 Z' })
    const pathTrack = track('path', morph.id, 'pathD', [
      {
        id: 'p1',
        time: 0,
        value: 'M0 0 L20 0 Z',
        easing: { kind: 'hold' },
      },
      {
        id: 'p2',
        time: 500,
        value: 'M0 0 L25 5 Z',
        easing: { kind: 'bezier', p1: { x: 0.2, y: 0.1 }, p2: { x: 0.8, y: 0.9 } },
      },
      { id: 'p3', time: 1000, value: 'M0 0 L30 10 Z', easing: { kind: 'linear' } },
    ])
    const project = projectWithTracks(
      [morph],
      [
        pathTrack,
        track('opacity', morph.id, 'opacity', [
          { id: 'o1', time: 0, value: 1, easing: { kind: 'linear' } },
          { id: 'o2', time: 1000, value: 0.5, easing: { kind: 'linear' } },
        ]),
      ],
    )

    const looping = exportAnimatedSvg(project, { loop: true })
    const oneShot = exportAnimatedSvg(project, { loop: false })
    const parsed = new DOMParser().parseFromString(looping, 'image/svg+xml')
    const animate = parsed.querySelector('animate[attributeName="d"]')

    expect(parsed.querySelector('parsererror')).toBeNull()
    expect(animate?.getAttribute('calcMode')).toBe('spline')
    expect(animate?.getAttribute('keyTimes')).toBe('0;0.5;0.5;1')
    expect(animate?.getAttribute('keySplines')).toBe('0 0 1 1;0 0 1 1;0.2 0.1 0.8 0.9')
    expect(animate?.getAttribute('values')).toBe(
      'M0 0 L20 0 Z;M0 0 L20 0 Z;M0 0 L25 5 Z;M0 0 L30 10 Z',
    )
    expect(animate?.getAttribute('repeatCount')).toBe('indefinite')
    expect(looping).toContain('animation-iteration-count:infinite')
    expect(oneShot).toContain('repeatCount="1"')
    expect(oneShot).toContain('animation-iteration-count:1')
    expect(oneShot).toContain('fill="freeze"')
  })

  it('keeps preserved markup, attributes and the source id in the animated export', () => {
    const shape = createRect({
      id: 'node-1',
      name: 'Shape',
      width: 40,
      height: 20,
      attrs: { id: 'card', class: 'cls-1', 'clip-path': 'url(#clipA)' },
      preservedChildren: '<title>Card</title>',
    })
    const hidden = createRect({ id: 'hidden', name: 'Hidden', visible: false })
    const project = {
      ...projectWithTracks(
        [shape, hidden],
        [
          track('x', shape.id, 'x', [
            { id: 'x1', time: 0, value: 0, easing: { kind: 'linear' as const } },
            { id: 'x2', time: 1000, value: 40, easing: { kind: 'linear' as const } },
          ]),
        ],
      ),
      preserved: {
        rootAttributes: {
          'xmlns:inkscape': 'http://www.inkscape.org/namespaces/inkscape',
          version: '1.1',
        },
        head: ['<title>Doc</title>'],
        defs: '<clipPath id="clipA"><rect width="10" height="10"/></clipPath>',
      },
    }

    const svg = exportAnimatedSvg(project, { loop: true })
    expect(svg).toContain('xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"')
    expect(svg).toContain('<title>Doc</title>')
    expect(svg).toContain('<clipPath id="clipA">')
    expect(svg).toContain('clip-path="url(#clipA)"')
    expect(svg).toContain('id="card"')
    expect(svg).toContain('class="n-el cls-1"')
    expect(svg).toContain('.n-card{')
    expect(svg).toContain('<title>Card</title>')
    expect(svg).not.toContain('data-name="Hidden"')
    expect(
      new DOMParser().parseFromString(svg, 'image/svg+xml').querySelector('parsererror'),
    ).toBeNull()
  })

  it('falls back to discrete SMIL with an XML-safe warning for incompatible paths', () => {
    const morph = createPath({ id: 'morph--unsafe', d: 'M0 0 L20 0' })
    const project = projectWithTracks(
      [morph],
      [
        track('path', morph.id, 'pathD', [
          { id: 'p1', time: 0, value: 'M0 0 L20 0', easing: { kind: 'linear' } },
          { id: 'p2', time: 1000, value: 'M0 0 C5 5 15 5 20 0', easing: { kind: 'linear' } },
        ]),
      ],
    )

    const svg = exportAnimatedSvg(project, { loop: false })
    const parsed = new DOMParser().parseFromString(svg, 'image/svg+xml')

    expect(svg).toContain('Warning: incompatible pathD commands')
    expect(parsed.querySelector('parsererror')).toBeNull()
    expect(parsed.querySelector('animate')?.getAttribute('calcMode')).toBe('discrete')
    expect(parsed.querySelector('animate')?.hasAttribute('keySplines')).toBe(false)
  })

  it('a held move keeps a linear turn in the same span turning', () => {
    const shape = createRect({ id: 'shape', name: 'Shape', width: 10, height: 10 })
    const svg = exportAnimatedSvg(
      projectWithTracks(
        [shape],
        [
          track('x', shape.id, 'x', [
            { id: 'x1', time: 0, value: 0, easing: { kind: 'hold' } },
            { id: 'x2', time: 1000, value: 100, easing: { kind: 'linear' } },
          ]),
          track('r', shape.id, 'rotation', [
            { id: 'r1', time: 0, value: 0, easing: { kind: 'linear' } },
            { id: 'r2', time: 1000, value: 360, easing: { kind: 'linear' } },
          ]),
        ],
      ),
      { loop: true },
    )
    // halfway the shape has turned half way and not moved yet
    expect(svg).toContain('50%{transform:translate(0px, 0px) rotate(180deg)')
  })

  it('a skewed shape keeps its skew when another property is animated', () => {
    const shape = createRect({
      id: 'shape',
      name: 'Shape',
      width: 10,
      height: 10,
      transform: {
        x: 0,
        y: 0,
        rotation: 0,
        scaleX: 1,
        scaleY: 1,
        anchorX: 0,
        anchorY: 0,
        skewX: 30,
      },
    })
    const svg = exportAnimatedSvg(
      projectWithTracks(
        [shape],
        [
          track('o', shape.id, 'opacity', [
            { id: 'o1', time: 0, value: 1, easing: { kind: 'linear' } },
            { id: 'o2', time: 1000, value: 0, easing: { kind: 'linear' } },
          ]),
        ],
      ),
      { loop: true },
    )
    expect(svg).toContain('scale(1, 1) skewX(30deg)')
  })
})
