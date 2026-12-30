// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The 3D model toolbar's View menu, On the web and Replace model (docs/spec/scene3d-embed.md,
// Insert and properties), with the 3D switch on and core's file reader stood in for.
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Model3dElement } from '../types'
import { editor, findElement } from '../store/editorStore.svelte'
import { createDocument } from '../utils/factory'
import { createModel3d, fitCamera } from './camera'
import { renderPoster } from './poster'
import { replacedModel } from './insert'
import Model3dControls from './Model3dControls.svelte'
import { clearToast, lastToast } from '../../dev/src/toasts'

vi.mock('@gladoffice/platform/features', () => ({ FEATURE_3D: true }))
vi.mock('../components/config', () => ({ getEditorConfig: () => ({ saveExport: vi.fn() }) }))
const NEW_BOUNDS: Model3dElement['bounds'] = { center: [1, 2, 3], radius: 5 }
vi.mock('@gladoffice/scene3d-core/embed/file', () => ({
  readModelFile: vi.fn(async (file: File) => {
    if (file.name.startsWith('bad')) throw new Error('unreadable')
    return { glb: new Uint8Array([103, 108, 84, 70]), bounds: NEW_BOUNDS }
  }),
}))
// this browser cannot draw a poster (no WebGL here)
const { noWebGl } = vi.hoisted(() => ({
  noWebGl: async (): Promise<never> => {
    throw new Error('no WebGL')
  },
}))
vi.mock('./poster', () => ({ renderPoster: vi.fn(noWebGl) }))

const OLD = 'data:model/gltf-binary;base64,AAAA'
const model = (): Model3dElement => ({
  ...createModel3d({ src: OLD, bounds: { center: [0, 0, 0], radius: 1 }, width: 400, height: 300 }),
  id: 'm',
  poster: 'data:image/png;base64,OLD',
  posterOf: 'old-view',
  matrix: [1, 0, 0, 1, 0, 0],
})
const current = () => findElement(editor.page, 'm') as Model3dElement

beforeEach(() => {
  const doc = createDocument({ width: 1000, height: 800 })
  doc.pages[0]!.elements = [model()]
  editor.loadDoc(doc)
})
afterEach(() => {
  clearToast()
  vi.mocked(renderPoster).mockReset()
  vi.mocked(renderPoster).mockImplementation(noWebGl)
  document.body.replaceChildren()
})

/** the toolbar for the model as it now stands */
const controls = () => render(Model3dControls, { el: current(), with3d: true })
const $ = <T extends Element = HTMLElement>(sel: string) => document.querySelector<T>(sel)!
// One command can sit on several elements (the toolbar button, its menu's options, the hidden file
// input): a hook that is not a command tells them apart.
const replaceButton = '[data-command="model3d.Replace model"][data-model3d-replace]'
const fileInput = 'input[data-command="model3d.Replace model"]'
const web = '[data-command="model3d.On the web|3D model"][data-model3d-web]'
const interactive = '[data-command="model3d.On the web|3D model"][data-model3d-interactive]'
const autoRotate = '[data-command="model3d.On the web|3D model"][data-model3d-autorotate]'
const views = '[data-command="model3d.View|3D model"][data-model3d-views]'
const viewOption = (view: string) =>
  `[data-command="model3d.View|3D model"][data-model3d-view="${view}"]`

describe('Replace model', () => {
  it('replacedModel frames the new model and drops the poster, its view and the matrix', async () => {
    const file = new File([new Uint8Array([1])], 'chair.obj')
    const next = await replacedModel(model(), file)
    expect(next.src).toBe('data:model/gltf-binary;base64,Z2xURg==')
    expect(next.bounds).toEqual(NEW_BOUNDS)
    expect(next.camera).toEqual(fitCamera(NEW_BOUNDS, 400 / 300))
    expect(next).not.toHaveProperty('poster')
    expect(next).not.toHaveProperty('posterOf')
    expect(next).not.toHaveProperty('matrix')
    // a browser that can draw it gets the new poster
    vi.mocked(renderPoster).mockResolvedValueOnce({
      poster: 'data:image/png;base64,NEW',
      posterOf: 'v',
    })
    expect(await replacedModel(model(), file)).toMatchObject({
      poster: 'data:image/png;base64,NEW',
      posterOf: 'v',
    })
  })

  it('the Replace model button swaps the model in one undo step', async () => {
    controls()
    const input = $<HTMLInputElement>(fileInput)
    const picked = vi.spyOn(input, 'click').mockImplementation(() => {})
    await fireEvent.click($(replaceButton))
    expect(picked).toHaveBeenCalledOnce()
    const depth = editor.past.length
    const file = new File([new Uint8Array([1])], 'chair.glb')
    Object.defineProperty(input, 'files', { value: [file], configurable: true })
    await fireEvent.change(input)
    await vi.waitFor(() => expect(current().src).not.toBe(OLD))
    expect(current()).toMatchObject({ id: 'm', bounds: NEW_BOUNDS, width: 400, height: 300 })
    expect(current()).not.toHaveProperty('poster')
    expect(current()).not.toHaveProperty('posterOf')
    expect(current()).not.toHaveProperty('matrix')
    expect(editor.past.length).toBe(depth + 1)
    editor.undo()
    expect(current()).toMatchObject({
      src: OLD,
      poster: 'data:image/png;base64,OLD',
      matrix: [1, 0, 0, 1, 0, 0],
    })
  })

  it('a new model goes into the model it was chosen for, also when another one is selected by then', async () => {
    const other = { ...model(), id: 'other' }
    editor.addElements([other])
    const bar = controls()
    const input = $<HTMLInputElement>(fileInput)
    Object.defineProperty(input, 'files', {
      value: [new File([new Uint8Array([1])], 'chair.glb')],
      configurable: true,
    })
    await fireEvent.change(input)
    await bar.rerender({ el: other, with3d: true })
    const sources = () => editor.page.elements.map((e) => (e as Model3dElement).src)
    await vi.waitFor(() => expect(sources()).not.toEqual([OLD, OLD]))
    expect(sources()[1]).toBe(OLD)
  })

  it('a file core cannot read leaves the model and says so', async () => {
    controls()
    const input = $<HTMLInputElement>(fileInput)
    const before = editor.doc
    Object.defineProperty(input, 'files', {
      value: [new File(['x'], 'bad.stl')],
      configurable: true,
    })
    await fireEvent.change(input)
    await vi.waitFor(() => expect(lastToast()?.text).toBe('Could not import bad.stl'))
    expect(editor.doc).toBe(before)
  })
})

describe('On the web', () => {
  it('Interactive and Turn by itself write the model; Interactive off drops Turn by itself', async () => {
    let r = controls()
    await fireEvent.click($(web))
    flushSync()
    expect(document.querySelector(autoRotate)).toBeNull()
    const depth = editor.past.length
    await fireEvent.click($(interactive))
    expect(current().interactive).toBe(true)
    expect(editor.past.length).toBe(depth + 1)
    r.unmount()
    r = controls()
    await fireEvent.click($(web))
    flushSync()
    await fireEvent.click($(autoRotate))
    expect(current().autoRotate).toBe(true)
    r.unmount()
    controls()
    await fireEvent.click($(web))
    flushSync()
    // off: both go, in one step
    await fireEvent.click($(interactive))
    expect(current()).not.toHaveProperty('interactive')
    expect(current()).not.toHaveProperty('autoRotate')
    editor.undo()
    expect(current()).toMatchObject({ interactive: true, autoRotate: true })
  })

  it('Turn by itself off keeps Interactive', async () => {
    editor.updateElements(['m'], { interactive: true, autoRotate: true })
    controls()
    await fireEvent.click($(web))
    flushSync()
    await fireEvent.click($(autoRotate))
    expect(current().interactive).toBe(true)
    expect(current()).not.toHaveProperty('autoRotate')
  })
})

describe('View', () => {
  it.each(['front', 'left', 'top', 'threeQuarter'] as const)(
    'the %s view frames the model from that side',
    async (view) => {
      controls()
      await fireEvent.click($(views))
      flushSync()
      await fireEvent.click($(viewOption(view)))
      const want = fitCamera(current().bounds, 400 / 300, view)
      await vi.waitFor(() => expect(current().camera).toEqual(want))
    },
  )

  it('Reset view goes back to three-quarter', async () => {
    editor.updateElements(['m'], { camera: fitCamera(current().bounds, 400 / 300, 'top') })
    controls()
    await fireEvent.click($(views))
    flushSync()
    await fireEvent.click($(viewOption('reset')))
    const want = fitCamera(current().bounds, 400 / 300, 'threeQuarter')
    await vi.waitFor(() => expect(current().camera).toEqual(want))
  })
})
