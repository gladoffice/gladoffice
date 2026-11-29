// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { fireEvent, render, waitFor, within } from '@testing-library/svelte'
import { fromBase64 } from '@gladoffice/platform/base64'
import { flushSync } from 'svelte'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { layerAssetIds, layerPreset } from '../../../fly-through/layers/presets'
import { loadFlyThroughKind } from '../../../fly-through/load'
import { editor } from '../../../store/editorStore.svelte'
import type { FlyThrough } from '../../../types-fly-through'
import { createDocument, createPage } from '../../../utils/factory'
import { closeEditor, cmd, openEditor, stubBrowser } from '../../test-editor'
import { ui } from '../../uiState.svelte'
import { flyThroughView } from '../state.svelte'
import Panel from './Panel.svelte'

beforeAll(async () => {
  stubBrowser()
  await Promise.all([
    import('../index'),
    import('../../canvas/FlyThroughBackdrop.svelte'),
    loadFlyThroughKind('strip'),
  ])
}, 120_000)
afterEach(() => {
  ui.flyThrough = false
  flyThroughView.reset()
  closeEditor()
})

const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><path d="M0 0h1v1z"/></svg>'
const layer = { asset: 'hills', name: 'Hills', depth: 0.3 }

function deck(flyThrough: FlyThrough) {
  const doc = createDocument({ width: 1920, height: 1080 })
  doc.kind = 'deck'
  doc.pages.push(createPage())
  doc.flyThrough = flyThrough
  return doc
}

function layers() {
  return editor.documentNow.flyThrough?.layers
}

function undo() {
  editor.undo()
  flushSync()
}

it('the panel adds, reorders, removes and sets the depth of a layer, one undo step each', async () => {
  editor.loadDoc(deck({ kind: 'canvas', layers: [layer], assets: { hills: svg } }))
  const { container, getByRole } = render(Panel, { props: { target: {} } })
  const row = (i: number) =>
    container.querySelector<HTMLElement>(`[data-fly-through-layer="${i}"]`)!

  await fireEvent.click(getByRole('button', { name: '+ Add layer' }))
  await fireEvent.click(getByRole('button', { name: 'Gradient' }))
  const [first, second] = [...container.querySelectorAll('input[type="color"]')]
  await fireEvent.input(first!, { target: { value: '#112233' } })
  await fireEvent.input(second!, { target: { value: '#445566' } })
  await fireEvent.click(getByRole('button', { name: 'Gradient' }))
  expect(row(1).querySelector<HTMLElement>('.thumbnail')?.style.background).toContain(
    'linear-gradient',
  )
  const gradient = { colors: ['#112233', '#445566'], depth: 0 }
  expect(layers()).toEqual([layer, gradient])
  expect(editor.past).toHaveLength(1)

  row(1).focus()
  await fireEvent.keyDown(row(1), { key: 'ArrowUp', altKey: true })
  expect(document.activeElement).toBe(row(0))
  expect(layers()).toEqual([gradient, layer])
  expect(editor.past).toHaveLength(2)

  const transfer = new Map<string, string>()
  const dataTransfer = {
    setData: transfer.set.bind(transfer),
    getData: transfer.get.bind(transfer),
  }
  await fireEvent.dragStart(row(0), { dataTransfer })
  await fireEvent.dragOver(row(1), { dataTransfer })
  await fireEvent.drop(row(1), { dataTransfer })
  expect(layers()).toEqual([layer, gradient])
  expect(editor.past).toHaveLength(3)

  const depth = getByRole('slider', { name: 'Depth of Hills' })
  await fireEvent.change(depth, { target: { value: '1.25' } })
  expect(layers()?.[0]?.depth).toBe(1.25)
  expect(editor.past).toHaveLength(4)

  await fireEvent.click(within(row(0)).getByRole('button', { name: 'Remove layer' }))
  expect(layers()).toEqual([gradient])
  expect(editor.documentNow.flyThrough?.assets).toBeUndefined()
  expect(editor.past).toHaveLength(5)

  undo()
  expect(layers()?.[0]?.depth).toBe(1.25)
  undo()
  expect(layers()).toEqual([layer, gradient])
  undo()
  expect(layers()).toEqual([gradient, layer])
  undo()
  expect(layers()).toEqual([layer, gradient])
  undo()
  expect(layers()).toEqual([layer])
})

it('dragging a depth slider previews without an undo step and writes on release', async () => {
  await openEditor([], { kind: 'deck' })
  const sky = { colors: ['#112233', '#445566'], depth: 0.3 }
  editor.loadDoc(deck({ kind: 'strip', theme: 'meadow', hero: null, layers: [sky] }))
  flushSync()
  cmd('panel.status.fly-through')!.click()
  flushSync()
  expect(ui.flyThrough).toBe(true)
  const group = () => document.querySelector('.artboard-page-shell [data-back-layer="0"]')
  const slider = await vi.waitFor(
    () => {
      const input = document.querySelector<HTMLInputElement>('[data-layer-depth]')
      expect(input).not.toBeNull()
      expect(group()).not.toBeNull()
      return input!
    },
    { timeout: 15_000 },
  )
  const rest = group()!.getAttribute('transform')
  await fireEvent.input(slider, { target: { value: '0.75' } })
  expect(flyThroughView.layerPreview).toEqual({ index: 0, depth: 0.75 })
  expect(layers()).toEqual([sky])
  expect(editor.past).toHaveLength(0)
  await vi.waitFor(() => expect(group()?.getAttribute('transform')).toBe('matrix(1 0 0 1 -720 0)'))
  await fireEvent.input(slider, { target: { value: '0.5' } })
  await vi.waitFor(() => expect(group()?.getAttribute('transform')).toBe('matrix(1 0 0 1 -480 0)'))
  await fireEvent.change(slider)
  expect(flyThroughView.layerPreview).toBeNull()
  expect(layers()?.[0]?.depth).toBe(0.5)
  expect(editor.past).toHaveLength(1)
  await waitFor(() => expect(group()?.getAttribute('transform')).toBe(rest))
  undo()
  expect(layers()).toEqual([sky])
}, 30_000)

it('a preset fills the layers', async () => {
  const preset = layerPreset('snow-mountains')!
  const assets = Object.fromEntries(layerAssetIds(preset.layers).map((id) => [id, svg]))
  editor.loadDoc(deck({ kind: 'canvas', layers: [{ colors: ['#112233'] }], assets }))
  const { getByRole } = render(Panel, { props: { target: {} } })
  const select = getByRole('combobox', { name: 'Presets' }) as HTMLSelectElement
  await fireEvent.change(select, { target: { value: preset.id } })
  await waitFor(() => expect(layers()).toEqual(preset.layers))
  expect(select.value).toBe('')
  expect(editor.past).toHaveLength(1)
  undo()
  expect(layers()).toEqual([{ colors: ['#112233'] }])
})

it('a picture file is embedded as a background layer in one undo step', async () => {
  editor.loadDoc(deck({ kind: 'canvas' }))
  const { container, getByRole } = render(Panel, { props: { target: {} } })
  const png =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/LioAAAAASUVORK5CYII='
  const file = new File([fromBase64(png)], 'hill.png', { type: 'image/png' })
  const input = container.querySelector<HTMLInputElement>('input[type="file"]')!
  await fireEvent.click(getByRole('button', { name: '+ Add layer' }))
  await fireEvent.click(getByRole('button', { name: 'Picture from a file…' }))
  await fireEvent.change(input, { target: { files: [file] } })
  await waitFor(() =>
    expect(layers()).toEqual([
      { src: `data:image/png;base64,${png}`, depth: 0.3, name: file.name },
    ]),
  )
  expect(container.querySelector('img.thumbnail')?.getAttribute('src')).toBe(
    `data:image/png;base64,${png}`,
  )
  expect(editor.past).toHaveLength(1)
})

it('the panel offers a road only sky layers and a 3D object only standing ones', async () => {
  const sky = { colors: ['#03050f', '#1a2150'], depth: 0 }
  editor.loadDoc(
    deck({ kind: 'road', theme: 'neon', layers: [sky, layer], assets: { hills: svg } }),
  )
  const { container, getByRole, queryByRole } = render(Panel, { props: { target: {} } })
  // both rows, so the one the road does not draw can be removed; no depth: a sky layer stands
  expect(container.querySelectorAll('[data-fly-through-layer]')).toHaveLength(2)
  expect(container.querySelector('[data-layer-depth]')).toBeNull()
  // no preset is all sky (the Moon's horizon and ground are not)
  expect(container.querySelector('[data-layer-preset]')).toBeNull()
  await fireEvent.click(getByRole('button', { name: '+ Add layer' }))
  expect(queryByRole('button', { name: 'Theme pieces' })).toBeNull()
  expect(getByRole('button', { name: 'Gradient' })).toBeTruthy()
  // a 3D object: standing layers, no depth either; the Moon's layers all stand
  editor.loadDoc(
    deck({
      kind: 'model',
      src: 'data:model/gltf-binary;base64,Z2xURgIAAAA=',
      bounds: { center: [0, 0, 0], radius: 1 },
      layers: [sky, layer],
      assets: { hills: svg },
    }),
  )
  flushSync()
  expect(container.querySelector('[data-layer-depth]')).toBeNull()
  const presets = container.querySelector<HTMLSelectElement>('[data-layer-preset]')!
  expect([...presets.options].map((option) => [option.value, option.textContent])).toEqual([
    ['', 'Presets'],
    ['lunar', 'Lunar surface'],
  ])
})
