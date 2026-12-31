// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { applyDiagramOp, diagramFromText, DiagramOpError, outlineText } from '../src'

const TEXT = `(Start)
Read the order
In stock?
  [Yes] Pack it
  [No] Order it -> [arrived] Pack it
Two\\nlines
(End)`

describe('outline text', () => {
  it('an outline comes back from its own text', () => {
    const d = diagramFromText('flowchart-down', TEXT)
    expect(d.nodes.map((n) => [n.text, n.level, n.kind, n.label])).toEqual([
      ['Start', 0, 'start', undefined],
      ['Read the order', 0, undefined, undefined],
      ['In stock?', 0, 'decision', undefined],
      ['Pack it', 1, undefined, 'Yes'],
      ['Order it', 1, undefined, 'No'],
      ['Two\nlines', 0, undefined, undefined],
      ['End', 0, 'end', undefined],
    ])
    expect(d.nodes[4]!.links).toEqual([{ to: 'n4', label: 'arrived' }])
    expect(outlineText(d)).toBe(TEXT)
    expect(diagramFromText('flowchart-down', outlineText(d))).toEqual(d)
    // brackets are only text in a mind map
    const map = diagramFromText('mind-map', '(Root)\n\t[x] A -> B\n\t\tC')
    expect(map.nodes.map((n) => [n.text, n.level])).toEqual([
      ['(Root)', 0],
      ['[x] A -> B', 1],
      ['C', 2],
    ])
  })

  it('an edited line keeps its node and an unchanged one all it has', () => {
    const d = diagramFromText('flowchart-down', 'One\nTwo\nThree?\nFour')
    const with2 = applyDiagramOp(d, {
      op: 'setPicture',
      id: 'n2',
      picture: 'data:image/png;base64,AA',
    })
    const next = diagramFromText('flowchart-down', 'Zero\nOne\n  Second\nThree?', with2.diagram)
    expect(next.nodes.map((n) => [n.id, n.text, n.level])).toEqual([
      ['n5', 'Zero', 0],
      ['n1', 'One', 0],
      ['n2', 'Second', 1],
      ['n3', 'Three?', 0],
    ])
    expect(next.nodes[2]!.picture).toBe('data:image/png;base64,AA')
    // a step that ends in a question mark and was made a plain step stays one
    const plain = applyDiagramOp(d, { op: 'setKind', id: 'n3', kind: 'step' }).diagram
    expect(diagramFromText('flowchart-down', outlineText(plain), plain)).toEqual(plain)
  })

  it('a moved line keeps its node, and an empty or listed text stays', () => {
    const d = diagramFromText('mind-map', 'Root\n  Sales\n  Ops\n  x\n  y')
    const swapped = diagramFromText('mind-map', 'Root\n  Ops\n  Sales\n  new\n  y', d)
    expect(swapped.nodes.map((n) => n.id)).toEqual(['n1', 'n3', 'n2', 'n4', 'n5'])
    let odd = applyDiagramOp(d, { op: 'setText', id: 'n2', text: '' }).diagram
    odd = applyDiagramOp(odd, { op: 'setText', id: 'n3', text: '- 10%' }).diagram
    expect(diagramFromText('mind-map', outlineText(odd), odd)).toEqual(odd)
    expect(diagramFromText('mind-map', outlineText(odd)).nodes).toEqual(odd.nodes)
    expect(() => diagramFromText('mind-map', 'a\n'.repeat(501))).toThrow(DiagramOpError)
  })

  it('an outline edited as a mind map keeps what only a flowchart shows', () => {
    const flow = diagramFromText('flowchart-down', 'A\n[Yes] Good? -> [No] A')
    const map = applyDiagramOp(flow, { op: 'setLayout', layout: 'mind-map' }).diagram
    const { nodes } = diagramFromText('mind-map', 'A\nReady?', map)
    expect(outlineText({ layout: 'flowchart-down', nodes })).toBe('A\n[Yes] Ready? -> [No] A')
  })

  it('links name nodes by their text', () => {
    const d = diagramFromText('flowchart-down', 'A -> C -> Nowhere\nB\nC')
    expect(d.nodes[0]).toMatchObject({ text: 'A -> Nowhere', links: [{ to: 'n3' }] })
    // a target that is renamed in the same edit is still the same node
    const kept = diagramFromText('flowchart-down', 'A -> C\nB\nC')
    const edited = diagramFromText('flowchart-down', 'A -> C\nB\nCc', kept)
    expect(edited.nodes[0]!.links).toEqual([{ to: 'n3' }])
    expect(diagramFromText('flowchart-down', '').nodes).toHaveLength(1)
  })
})
