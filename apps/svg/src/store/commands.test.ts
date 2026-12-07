// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { createRect } from '../model/factories'
import type { Project, SceneNode } from '../model/types'
import { byNode, forAll, patchFor, SetNodePropsCommand } from './commands'

function projectWith(nodes: SceneNode[]): Project {
  return {
    schema: 1,
    id: 'commands-project',
    name: 'Commands test',
    width: 200,
    height: 200,
    background: '#fff',
    fps: 30,
    duration: 1000,
    nodes: Object.fromEntries(nodes.map((node) => [node.id, node])),
    rootIds: nodes.map((node) => node.id),
    tracks: [],
  }
}

describe('SetNodePropsCommand', () => {
  it('drops a preserved paint once that paint is edited', () => {
    const node = createRect({
      id: 'card',
      fill: { kind: 'none' },
      stroke: null,
      attrs: { id: 'source', fill: 'url(#radialGrad)', stroke: 'context-stroke' },
    })
    const project = projectWith([node])

    const filled = SetNodePropsCommand(
      [node.id],
      forAll({ fill: { kind: 'solid', color: '#ff0000' } }),
    ).apply(project)
    expect(filled.nodes.card.attrs).toEqual({ id: 'source', stroke: 'context-stroke' })
    expect(filled.nodes.card.fill).toEqual({ kind: 'solid', color: '#ff0000' })

    const cleared = SetNodePropsCommand([node.id], forAll({ fill: { kind: 'none' } })).apply(
      project,
    )
    expect(cleared.nodes.card.attrs).toEqual({ id: 'source', stroke: 'context-stroke' })

    const stroked = SetNodePropsCommand([node.id], forAll({ stroke: null })).apply(project)
    expect(stroked.nodes.card.attrs).toEqual({ id: 'source', fill: 'url(#radialGrad)' })
  })

  it('leaves preserved attributes alone when nothing paints over them', () => {
    const node = createRect({ id: 'card', attrs: { id: 'source', fill: 'url(#radialGrad)' } })
    const project = projectWith([node])

    const moved = SetNodePropsCommand([node.id], forAll({ transform: { x: 5 } })).apply(project)
    expect(moved.nodes.card.attrs).toEqual({ id: 'source', fill: 'url(#radialGrad)' })
    expect(SetNodePropsCommand([node.id], forAll({ transform: { x: 0 } })).apply(project)).toBe(
      project,
    )
  })

  it('patches per layer never read a layer id as a property name', () => {
    // ids that are also patch fields: `width`, `transform`
    const width = createRect({ id: 'width', width: 40, height: 20 })
    const transform = createRect({ id: 'transform', width: 40, height: 20 })
    const project = projectWith([width, transform])
    const patched = SetNodePropsCommand(
      ['width', 'transform'],
      byNode({ width: { rx: 5 }, transform: { transform: { x: 7 } } }),
    ).apply(project)
    expect(patched.nodes.width).toMatchObject({ width: 40, rx: 5 })
    expect(patched.nodes.transform).toMatchObject({ width: 40, transform: { x: 7 } })
    // a shared patch still reaches every layer
    const shared = SetNodePropsCommand(['width', 'transform'], forAll({ rx: 3 })).apply(project)
    expect(shared.nodes.width).toMatchObject({ width: 40, rx: 3 })
    expect(shared.nodes.transform).toMatchObject({ width: 40, rx: 3 })
    expect(patchFor(forAll({ rx: 3 }), 'width')).toEqual({ rx: 3 })
    // only forAll and byNode make the argument: a plain patch or map is a type error
    const neverRun = () => {
      // @ts-expect-error a plain patch is neither
      SetNodePropsCommand(['width'], { rx: 3 })
      // @ts-expect-error a plain map is neither
      SetNodePropsCommand(['width'], { width: { rx: 3 } })
    }
    expect(neverRun).toBeTypeOf('function')
    expect(patchFor(byNode({ width: { rx: 3 } }), 'transform')).toBeUndefined()
  })
})
