// SPDX-License-Identifier: Apache-2.0
// Artboards on the canvas (docs/spec/svg-editor.md, Artboards).
import { fireEvent } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { applySvgOps } from '../agent/svg-ops'
import { loadLazyParts } from '../lazy-parts'
import { artboardsOf } from '../model/artboards'
import { createRect } from '../model/factories'
import { ARTBOARD_ATTR } from '../model/types'
import { mountApp, stubCanvasLayout } from './test/app-testing'

beforeAll(async () => {
  await loadLazyParts()
}, 60_000)
beforeEach(stubCanvasLayout)
afterEach(() => {
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

const board = createRect({
  id: 'home',
  name: 'Home',
  width: 60,
  height: 60,
  transform: { x: 200, y: 200 },
  fill: { kind: 'none' },
  attrs: { [ARTBOARD_ATTR]: '' },
})

it('Make artboards puts one round each selected layer, named as it, in one undo step', () => {
  const app = mountApp()
  app.editor.selection.select(['a', 'b'])
  app.contextMenu('a', 'Make artboards')
  expect(artboardsOf(app.project())).toMatchObject([
    { name: 'a', x: 10, y: 10, width: 40, height: 20 },
    { name: 'b', x: 100, y: 100, width: 40, height: 20 },
  ])
  expect(
    [...app.viewport.querySelectorAll('.named-artboard text')].map((t) => t.textContent),
  ).toEqual(['a', 'b'])
  app.key({ key: 'z', ctrlKey: true })
  expect(artboardsOf(app.project())).toEqual([])
})

it('in Animate mode an artboard goes round the layer where the playhead shows it', () => {
  const app = mountApp(undefined, 'animate')
  const { project } = app.editor.document
  const key = (time: number, value: number) => ({
    id: String(time),
    time,
    value,
    easing: { kind: 'linear' as const },
  })
  app.editor.document.replaceProject(
    {
      ...project,
      duration: 1000,
      tracks: [{ id: 't', nodeId: 'a', property: 'x', keyframes: [key(0, 10), key(1000, 210)] }],
    },
    true,
  )
  app.editor.playback.seek(500)
  app.editor.selection.select(['a'])
  flushSync()
  app.contextMenu('a', 'Make artboards')
  expect(artboardsOf(app.project())).toMatchObject([{ x: 110, y: 10 }])
})

it("an artboard's name on the canvas selects it and drags it; Delete removes it, undo returns it", () => {
  const app = mountApp([board])
  const label = app.viewport.querySelector('.named-artboard text')!
  expect(label.textContent).toBe('Home')
  app.drag(
    [
      [205, 195],
      [215, 205],
      [255, 225],
    ],
    { ctrlKey: false },
    label,
  )
  expect(app.editor.selection.selectedIds).toEqual(['home'])
  expect(artboardsOf(app.project())[0]!.x).toBeGreaterThan(230)
  app.key({ key: 'Delete' })
  expect(app.viewport.querySelector('.named-artboard')).toBeNull()
  app.key({ key: 'z', ctrlKey: true })
  expect(artboardsOf(app.project())).toHaveLength(1)
})

it('a rectangle becomes an artboard without paint, and a plain rectangle again', async () => {
  const app = mountApp()
  app.editor.selection.select(['a'])
  flushSync()
  const box = () => app.view.getByRole('checkbox', { name: 'Artboard' })
  await fireEvent.click(box())
  expect(app.project().nodes.a).toMatchObject({ fill: { kind: 'none' }, stroke: null })
  expect(artboardsOf(app.project())).toHaveLength(1)
  await fireEvent.click(box())
  expect(artboardsOf(app.project())).toEqual([])
  expect(app.project().nodes.a).toMatchObject({ fill: { kind: 'solid' } })
})

it("the agent's addRect makes an artboard", async () => {
  const { project } = mountApp()
  const made = await applySvgOps(project(), [
    { op: 'addRect', id: 'h', name: 'Home', x: 0, y: 0, width: 24, height: 24, artboard: true },
  ])
  if (!('project' in made)) throw new Error(JSON.stringify(made))
  expect(artboardsOf(made.project)).toMatchObject([{ id: 'h', name: 'Home', width: 24 }])
})
