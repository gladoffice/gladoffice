// SPDX-License-Identifier: Apache-2.0
// The Node tool on the canvas and in Properties › Path, each checked by the path data it
// leaves (docs/spec/svg-editor.md, Node editing; docs/testing/coverage/svg.json).
import { fireEvent } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadLazyParts } from '../lazy-parts'
import { createPath } from '../model/factories'
import { mountApp, stubCanvasLayout } from './test/app-testing'

// the Node tool's points load on first use (lazy-parts.ts): here at once
beforeAll(loadLazyParts)
beforeEach(stubCanvasLayout)
afterEach(() => {
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

function editing(d: string) {
  const app = mountApp([createPath({ id: 'p', name: 'p', d })])
  app.editor.selection.select(['p'])
  app.key({ key: 'n' })
  const d_ = () => {
    const node = app.project().nodes.p!
    return node.type === 'path' ? node.d : ''
  }
  const at = (selector: string) => app.viewport.querySelector(selector)!
  const button = (name: string) => app.view.getByRole('button', { name })
  return { ...app, d: d_, at, button }
}

describe('the Node tool', { timeout: 30_000 }, () => {
  it('dragging an anchor moves it, as one undo step', () => {
    const app = editing('M0 0 L100 0 L100 100')
    app.drag(
      [
        [100, 0],
        [110, 5],
        [120, 10],
      ],
      {},
      app.at('[data-anchor="p:0:1"]'),
    )
    expect(app.d()).toMatch(/^M\s*0 0 L\s*120 10 L\s*100 100$/)
    app.key({ key: 'z', ctrlKey: true })
    expect(app.d()).toBe('M0 0 L100 0 L100 100')
  })

  it('a handle drag moves its pair; with Alt only the dragged handle moves', () => {
    const curve = 'M0 0 C30 -30 70 -30 100 0 C130 30 170 30 200 0'
    const pairMoved = (alt: boolean) => {
      const app = editing(curve)
      app.editor.nodeEdit.select([{ nodeId: 'p', subpath: 0, index: 1 }])
      flushSync()
      app.drag(
        [
          [130, 30],
          [140, 60],
        ],
        { altKey: alt },
        app.at('[data-handle="p:0:1:out"]'),
      )
      const after = app.d()
      expect(after).not.toBe(curve)
      // the in handle of anchor 1 is the second control point of the first curve
      const inHandle = /C\s*30 -30 ([-\d.]+) ([-\d.]+) 100 0/.exec(after)
      document.body.replaceChildren()
      return !inHandle || inHandle[1] !== '70' || inHandle[2] !== '-30'
    }
    expect(pairMoved(false)).toBe(true)
    expect(pairMoved(true)).toBe(false)
  })

  it('a double-click on a segment inserts an anchor there and selects it', () => {
    const app = editing('M0 0 L100 0 L100 100')
    const segment = app.at('[data-segment="p:0:0"]')
    document.elementFromPoint = () => segment.firstElementChild ?? segment
    fireEvent.dblClick(app.viewport, { clientX: 50, clientY: 0 })
    flushSync()
    expect(app.d()).toMatch(/^M\s*0 0 L\s*50 0 L\s*100 0 L\s*100 100$/)
    expect(app.editor.nodeEdit.selected).toEqual([{ nodeId: 'p', subpath: 0, index: 1 }])
  })

  it('Properties › Path sets the point type, adds, deletes, closes and opens, and moves an anchor', () => {
    const app = editing('M0 0 L100 0 L100 100')
    const select = (...indexes: number[]) => {
      app.editor.nodeEdit.select(indexes.map((index) => ({ nodeId: 'p', subpath: 0, index })))
      flushSync()
    }
    select(1)
    app.button('Smooth').click()
    flushSync()
    expect(app.d()).toContain('C')
    app.key({ key: 'z', ctrlKey: true })
    expect(app.d()).toBe('M0 0 L100 0 L100 100')

    select(0, 1)
    app.button('Add node').click()
    flushSync()
    expect(app.d()).toMatch(/^M\s*0 0 L\s*50 0 L\s*100 0 L\s*100 100$/)

    select(1)
    app.button('Delete node').click()
    flushSync()
    expect(app.d()).toMatch(/^M\s*0 0 L\s*100 0 L\s*100 100$/)
    // one undo step brings the node back, Redo deletes it again
    app.key({ key: 'z', ctrlKey: true })
    expect(app.d()).toMatch(/^M\s*0 0 L\s*50 0 L\s*100 0 L\s*100 100$/)
    app.key({ key: 'y', ctrlKey: true })
    expect(app.d()).toMatch(/^M\s*0 0 L\s*100 0 L\s*100 100$/)

    select(0)
    app.button('Close path').click()
    flushSync()
    expect(app.d()).toMatch(/Z\s*$/i)
    app.button('Open path').click()
    flushSync()
    expect(app.d()).not.toMatch(/Z\s*$/i)

    select(2)
    const field = (name: string) =>
      app.view.container.querySelector<HTMLInputElement>(
        `.path-node-section input[aria-label="${name}"]`,
      )!
    for (const [name, value] of [
      ['X', '80'],
      ['Y', '90'],
    ]) {
      fireEvent.focus(field(name!))
      field(name!).value = value!
      fireEvent.input(field(name!))
      fireEvent.blur(field(name!))
      flushSync()
    }
    expect(app.d()).toMatch(/L\s*80 90$/)
  })
})
