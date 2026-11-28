// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Morph (docs/spec/editors.md, Morph).
import { describe, expect, it, vi } from 'vitest'
import { createPage, createShape, createText } from '../utils/factory'
import { morphPairs, morphTween, playMorph } from './morph'

describe('Morph', () => {
  it('matches elements by name, then by content, each once', () => {
    const from = createPage()
    const to = createPage()
    const logo = createShape({ name: 'Logo', x: 0 })
    const title = createText({ text: 'Results', x: 10 })
    const circle = createShape({ shapeId: 'circle' })
    from.elements = [logo, title, circle, createShape({ shapeId: 'circle' })]
    const logo2 = createShape({ name: 'Logo', shapeId: 'star-5', x: 500 })
    const title2 = createText({ text: 'Results', x: 400, color: '#ff0000' })
    const circle2 = createShape({ shapeId: 'circle' })
    const fresh = createText({ text: 'New' })
    to.elements = [logo2, title2, circle2, fresh]
    expect(morphPairs(from, to).map((p) => [p.from.id, p.to.id])).toEqual([
      [logo.id, logo2.id],
      [title.id, title2.id],
      [circle.id, circle2.id],
    ])
  })

  it('a morph slide tweens what the slides share and fades in the rest of the new one', () => {
    const from = createPage()
    const to = createPage()
    const title = createText({ text: 'Results', x: 10, y: 20, color: '#000000' })
    const title2 = createText({ text: 'Results', x: 400, y: 20, color: '#ff0000' })
    const fresh = createText({ text: 'New', opacity: 0.8 })
    from.elements = [title]
    to.elements = [title2, fresh]
    // the new slide as the show draws it
    const root = document.createElement('div')
    const calls = new Map<string, Keyframe[][]>()
    for (const el of to.elements) {
      const node = root.appendChild(document.createElement('div'))
      node.dataset.elId = el.id
      const text = node.appendChild(document.createElement('div'))
      for (const [n, id] of [
        [node, el.id],
        [text, `${el.id} text`],
      ] as const)
        n.animate = vi.fn((frames: Keyframe[]) => {
          calls.set(id, [...(calls.get(id) ?? []), frames])
          return {} as Animation
        }) as never
    }
    playMorph(root, morphPairs(from, to), to, 700)
    // the shared title moves from where it was, and changes colour
    expect(calls.get(title2.id)![0]!.map((f) => f.left)).toEqual(['10px', '400px'])
    expect(calls.get(`${title2.id} text`)![0]!.map((f) => f.color)).toEqual(['#000000', '#ff0000'])
    // what only the new slide has fades in to its own opacity
    expect(calls.get(fresh.id)![0]!.map((f) => f.opacity)).toEqual(['0', '0.8'])
  })

  it('an element id holding quotes or backslashes still morphs', () => {
    const to = createPage()
    const fresh = { ...createText({ text: 'New' }), id: 'a"b\\c' }
    to.elements = [fresh]
    const root = document.createElement('div')
    const node = root.appendChild(document.createElement('div'))
    node.dataset.elId = fresh.id
    node.animate = vi.fn(() => ({}) as Animation) as never
    expect(() => playMorph(root, [], to, 700)).not.toThrow()
    expect(node.animate).toHaveBeenCalled()
  })

  // the fixed camera's tween (docs/spec/slides-stage.md, 13.3)
  it('morphTween moves the box, turn and opacity from one element to the other', () => {
    const from = createShape({ x: 0, y: 100, width: 100, height: 50, rotation: 0, opacity: 1 })
    const to = { ...from, x: 200, y: 300, width: 300, height: 150, rotation: 90, opacity: 0 }
    const mid = morphTween(from, to, 0.25)
    expect([mid.x, mid.y, mid.width, mid.height, mid.rotation, mid.opacity]).toEqual([
      50, 150, 150, 75, 22.5, 0.75,
    ])
    expect(mid.id).toBe(from.id)
    expect(morphTween(from, to, 0)).toEqual(from)
    expect(morphTween(from, to, 1)).toEqual(to)
  })
})
