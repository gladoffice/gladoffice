// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Insert › 3D model › From the model library (docs/spec/scene3d-embed.md, Insert and
// properties): the host's picker, against a fake host.
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { editor } from '../store/editorStore.svelte'
import { createDocument } from '../utils/factory'
import { createModel3d } from './camera'
import { model3dHost } from './host'
import InsertModel3d from './InsertModel3d.svelte'

const read = vi.hoisted(() => ({ files: [] as File[] }))
vi.mock('./insert', () => ({
  model3dFromFile: async (file: File) => {
    read.files.push(file)
    return createModel3d({
      src: 'data:model/gltf-binary;base64,Z2xURg==',
      bounds: { center: [0, 0, 0], radius: 1 },
      name: file.name.replace(/\.[^.]+$/, ''),
    })
  },
}))

let app: ReturnType<typeof mount> | undefined
function show() {
  const target = document.createElement('div')
  document.body.append(target)
  app = mount(InsertModel3d, { target })
  flushSync()
  return target
}

beforeEach(() => {
  read.files = []
  editor.loadDoc(createDocument({ width: 1000, height: 800 }))
})
afterEach(() => {
  if (app) void unmount(app)
  app = undefined
  model3dHost.pickLibraryModel = undefined
  document.body.replaceChildren()
})

it('From the model library shows only with the host picker and inserts the model it picks', async () => {
  expect(show().querySelector('[data-insert-model3d-library]')).toBeNull()
  void unmount(app!)

  const pick = vi.fn(async () => ({ name: 'Chair.glb', bytes: new Uint8Array([1, 2, 3]) }))
  model3dHost.pickLibraryModel = pick
  const button = show().querySelector<HTMLButtonElement>('[data-insert-model3d-library]')!
  expect(button.textContent).toContain('From the model library')
  button.click()
  await vi.waitFor(() => expect(editor.page.elements).toHaveLength(1))
  expect(pick).toHaveBeenCalledTimes(1)
  expect(read.files[0]!.name).toBe('Chair.glb')
  expect([...new Uint8Array(await read.files[0]!.arrayBuffer())]).toEqual([1, 2, 3])
  expect(editor.page.elements[0]).toMatchObject({ type: 'model3d', name: 'Chair' })
})

it('closing the model library inserts nothing', async () => {
  const pick = vi.fn(async () => null)
  model3dHost.pickLibraryModel = pick
  show().querySelector<HTMLButtonElement>('[data-insert-model3d-library]')!.click()
  await vi.waitFor(() => expect(pick).toHaveBeenCalledTimes(1))
  await new Promise((r) => setTimeout(r, 0))
  expect(editor.page.elements).toHaveLength(0)
  expect(read.files).toHaveLength(0)
})
