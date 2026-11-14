// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The 3D switch (docs/spec/scene3d.md, Feature switch): with it off, a 3D model already on
// the page can still be turned, but nothing offers to replace it or edit it in the 3D editor.
import { render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { FEATURE_3D } from '@gladoffice/platform/features'
import { openCanvasMenu } from '../components/canvas/contextMenu'
import { overlays } from '../components/overlays.svelte'
import { linkHost } from '../media/link-host'
import { editor } from '../store/editorStore.svelte'
import { createDocument } from '../utils/factory'
import { createModel3d } from './camera'
import { model3dHost, pickFromLibrary } from './host'
import Model3dControls from './Model3dControls.svelte'

vi.mock('../components/config', () => ({ getEditorConfig: () => ({ saveExport: vi.fn() }) }))

const model = () => ({
  ...createModel3d({
    src: 'data:model/gltf-binary;base64,Z2xURg==',
    bounds: { center: [0, 0, 0], radius: 1 },
  }),
  id: 'm',
})

beforeEach(() => {
  const doc = createDocument({ width: 1000, height: 800 })
  doc.pages[0]!.elements = [model()]
  editor.loadDoc(doc)
  linkHost.openLinked = vi.fn()
})
afterEach(() => {
  linkHost.openLinked = undefined
  model3dHost.pickLibraryModel = undefined
  overlays.menu = null
  document.body.replaceChildren()
})

const labels = (with3d?: boolean) => {
  openCanvasMenu(10, 10, 'm', with3d === undefined ? {} : { with3d })
  return overlays.menu!.items.flatMap((item) =>
    typeof item === 'object' && 'label' in item ? [item.label] : [],
  )
}

it('the switch is off by default in unit tests', () => {
  expect(FEATURE_3D).toBe(false)
})

it("the 3D model's menu excludes Edit in 3D editor when off and includes it when on", () => {
  expect(labels()).not.toContain('Edit in 3D editor')
  expect(labels(false)).not.toContain('Edit in 3D editor')
  expect(labels(false)).toContain('Turn')
  expect(labels(true)).toContain('Edit in 3D editor')
})

it("the 3D model's toolbar hides Replace model and Edit in 3D editor when off and shows them when on", () => {
  const off = render(Model3dControls, { el: model() })
  flushSync()
  expect(off.container.querySelector('[data-model3d-turn]')).not.toBeNull()
  expect(off.container.querySelector('[data-model3d-replace]')).toBeNull()
  expect(off.container.querySelector('[data-model3d-edit]')).toBeNull()
  off.unmount()
  const on = render(Model3dControls, { el: model(), with3d: true })
  flushSync()
  expect(on.container.querySelector('[data-model3d-replace]')).not.toBeNull()
  expect(on.container.querySelector('[data-model3d-edit]')).not.toBeNull()
})

it('the model library picks nothing when off', async () => {
  await expect(
    pickFromLibrary({ lang: 'en', target: document.body, accent: '#000' } as Parameters<
      typeof pickFromLibrary
    >[0]),
  ).resolves.toBeNull()
})
