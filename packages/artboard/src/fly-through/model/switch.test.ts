// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The 3D model element and the 3D model fly-through without the 3D switch (docs/spec/fly-through.md,
// 3.2): Slides and Website & App insert, turn and replace 3D models and the AI adds them;
// the 3D editor and Edit in 3D editor stay behind FEATURE_3D (docs/spec/scene3d.md).
import { render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { FEATURE_3D } from '@gladoffice/platform/features'
import { artboardTools } from '../../agent/tools'
import { applyDesignOps, designOpCatalogBody, DESIGN_ELEMENT_FIELDS } from '../../agent/design-ops'
import { openCanvasMenu } from '../../components/canvas/contextMenu'
import { overlays } from '../../components/overlays.svelte'
import ElementsPanel from '../../components/panels/ElementsPanel.svelte'
import { linkHost } from '../../media/link-host'
import { createModel3d } from '../../model3d/camera'
import { model3dHost, offersModel3d, pickFromLibrary } from '../../model3d/host'
import Model3dControls from '../../model3d/Model3dControls.svelte'
import { editor } from '../../store/editorStore.svelte'
import type { ArtboardDocument } from '../../types'
import { createDocument, createPage } from '../../utils/factory'
import { loadFlyThroughKind } from '../load'
import { FLY_THROUGH_KIND_NAMES } from '../names'
import { CUBE_SRC } from './test-glb'

vi.mock('../../components/config', () => ({ getEditorConfig: () => ({ saveExport: vi.fn() }) }))
vi.mock('@gladoffice/scene3d/library', () => ({
  pickModel: async () => ({ name: 'Car.glb', bytes: new Uint8Array([1]) }),
}))

const model = () => ({
  ...createModel3d({
    src: 'data:model/gltf-binary;base64,Z2xURg==',
    bounds: { center: [0, 0, 0], radius: 1 },
  }),
  id: 'm',
})

function open(kind: ArtboardDocument['kind']) {
  const doc = createDocument({ width: 1600, height: 900 })
  doc.kind = kind
  doc.pages = [createPage(), createPage()]
  doc.pages[0]!.elements = [model()]
  editor.loadDoc(doc)
}

const menu = (with3d?: boolean) => {
  openCanvasMenu(10, 10, 'm', with3d === undefined ? {} : { with3d })
  return overlays.menu!.items.flatMap((item) =>
    typeof item === 'object' && 'label' in item ? [item.label] : [],
  )
}

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
})
afterEach(() => {
  linkHost.openLinked = undefined
  model3dHost.pickLibraryModel = undefined
  overlays.menu = null
  document.body.replaceChildren()
})

it('the 3D model element and the 3D model fly-through are offered in Slides with FEATURE_3D off', async () => {
  expect(FEATURE_3D).toBe(false)
  linkHost.openLinked = vi.fn()
  for (const kind of ['deck', 'site', 'app'] as const) {
    open(kind)
    expect(offersModel3d(editor.doc)).toBe(true)
    const panel = render(ElementsPanel)
    // the insert section is loaded with import(): slow on a loaded machine
    await vi.waitFor(
      () => expect(panel.container.querySelector('[data-insert-model3d]')).not.toBeNull(),
      { timeout: 15_000 },
    )
    panel.unmount()
    // Turn and Replace model on the element
    expect(menu()).toContain('Turn')
    const bar = render(Model3dControls, { el: model() })
    flushSync()
    expect(bar.container.querySelector('[data-model3d-turn]')).not.toBeNull()
    expect(bar.container.querySelector('[data-model3d-replace]')).not.toBeNull()
    bar.unmount()
  }
  // Design keeps Insert › 3D model behind the switch
  open('design')
  expect(offersModel3d(editor.doc)).toBe(false)
  expect(offersModel3d(editor.doc, true)).toBe(true)
  // the AI adds 3D models
  expect(designOpCatalogBody().ops.map((o) => o.op)).toContain('addModel3d')
  const apply = artboardTools().common.find((c) => c.tool.name === 'design_apply')!.tool
  // design_apply names its ops in its description by guide topic (no op enum)
  expect(apply.description).toContain('addModel3d')
  expect(DESIGN_ELEMENT_FIELDS.join('\n')).toContain('addModel3d')
  open('deck')
  const out = applyDesignOps(editor.doc, [{ op: 'addModel3d', page: 1, src: CUBE_SRC }])
  expect('failure' in out).toBe(false)
  // the model library's browser picks a model
  await expect(pickFromLibrary({ lang: 'en' })).resolves.toMatchObject({ name: 'Car.glb' })
  // the 3D model fly-through kind
  expect(FLY_THROUGH_KIND_NAMES.model).toBe('3D model|fly-through kind')
  const kind = await loadFlyThroughKind('model')
  expect(kind.planes).toBeTypeOf('function')
})

it('the 3D editor and Edit in 3D editor stay behind FEATURE_3D', () => {
  open('deck')
  linkHost.openLinked = vi.fn()
  expect(menu()).not.toContain('Edit in 3D editor')
  expect(menu(false)).not.toContain('Edit in 3D editor')
  expect(menu(true)).toContain('Edit in 3D editor')
  const off = render(Model3dControls, { el: model() })
  flushSync()
  expect(off.container.querySelector('[data-model3d-edit]')).toBeNull()
  off.unmount()
  const on = render(Model3dControls, { el: model(), with3d: true })
  flushSync()
  expect(on.container.querySelector('[data-model3d-edit]')).not.toBeNull()
})
