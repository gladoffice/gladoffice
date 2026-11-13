// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-model3d.md, Editor: Insert › 3D model, the Picture tab's 3D model group,
// and Edit in 3D editor. jsdom has no WebGL: the file reader and the drawing are injected.
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount, type ComponentProps } from 'svelte'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
import { fitCamera, posterKeyOf } from '@gladoffice/scene3d-core/embed'
import type { DocModel3d } from '@gladoffice/docs-core/model3d/picture'
import { computeFormatState } from '../src/renderer/components/ribbon-format-state'
import { setMeasurementUnit } from '../src/renderer/units'
import type { PictureTabProps } from '../src/renderer/picture-tab-actions'
import Insert from '../src/web-svelte/Insert.svelte'
import PictureTab from '../src/web-svelte/PictureTab.svelte'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'

const PNG = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  ),
  (c) => c.charCodeAt(0),
)

/** a GLB holding only its JSON: one mesh whose box is -s..s */
function glb(s = 1): Uint8Array {
  const json = JSON.stringify({
    asset: { version: '2.0' },
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [{ componentType: 5126, count: 3, type: 'VEC3', min: [-s, -s, -s], max: [s, s, s] }],
  })
  const text = new TextEncoder().encode(json.padEnd(Math.ceil(json.length / 4) * 4, ' '))
  const out = new Uint8Array(20 + text.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, 0x46546c67, true)
  view.setUint32(4, 2, true)
  view.setUint32(8, out.length, true)
  view.setUint32(12, text.length, true)
  view.setUint32(16, 0x4e4f534a, true)
  out.set(text, 20)
  return out
}
const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes))

vi.mock('../src/web-svelte/model3d-pick', () => ({
  pickModelFile: vi.fn(async () => new File([new Uint8Array([1])], 'teapot.glb')),
}))
vi.mock('@gladoffice/scene3d-core/embed/file', () => ({
  readModelFile: vi.fn(async () => ({ glb: glb(), bounds: { center: [0, 0, 0], radius: 1.7 } })),
}))
vi.mock('../src/renderer/model3d-draw', () => ({ drawModel3d: vi.fn(async () => PNG) }))

// jsdom lays nothing out: ProseMirror's scroll into view measures an empty range
const emptyRects = () => Object.assign([], { item: () => null }) as unknown as DOMRectList
Range.prototype.getClientRects ??= emptyRects
Range.prototype.getBoundingClientRect ??= () => new DOMRect()

const disposers: (() => void | Promise<void>)[] = []
afterEach(async () => {
  for (const dispose of disposers.splice(0)) await dispose()
  document.body.replaceChildren()
  setMeasurementUnit(null)
})

function makeEditor(content: unknown) {
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    content: content as never,
  })
  disposers.push(() => editor.destroy())
  return editor
}

function pictureDoc(model3d: DocModel3d | null) {
  return {
    type: 'doc',
    content: [
      {
        type: 'docProtected',
        attrs: {
          blockType: 'image',
          docxIndex: null,
          label: 'teapot',
          imageDataUrl: `data:image/png;base64,${b64(PNG)}`,
          imageWidthPx: 320,
          imageHeightPx: 240,
          model3d,
        },
      },
      { type: 'docParagraph' },
    ],
  }
}

function model(): DocModel3d {
  const bounds = { center: [0, 0, 0] as [number, number, number], radius: Math.sqrt(3) }
  const camera = fitCamera(bounds, 4 / 3)
  return {
    src: `data:model/gltf-binary;base64,${b64(glb())}`,
    bounds,
    camera,
    posterOf: posterKeyOf(camera, 4 / 3),
  }
}

const buttonOf = (root: HTMLElement, text: string) =>
  [...root.querySelectorAll<HTMLButtonElement>('button')].find(
    (b) => (b.getAttribute('aria-label') ?? b.textContent?.trim()) === text,
  )
const t = (key: StringKey) => translate('en', key)

function insertProps(editor: Editor, with3d?: boolean): ComponentProps<typeof Insert> {
  return createComponentProps({
    editor,
    lang: 'en',
    hasDoc: true,
    dropdown: null,
    setDropdown: vi.fn(),
    header: null,
    footer: null,
    onHeader: vi.fn(),
    onFooter: vi.fn(),
    onPageNumFormat: vi.fn(),
    onInsertField: vi.fn(),
    onHfEdit: vi.fn(),
    canComment: true,
    onNewComment: vi.fn(),
    isProtected: false,
    commentsAllowed: false,
    onTableInserted: vi.fn(),
    pickImage: vi.fn(async () => null),
    onError: vi.fn(),
    ...(with3d === undefined ? {} : { with3d }),
  })
}

function showInsert(props: ComponentProps<typeof Insert>) {
  const target = document.body.appendChild(document.createElement('div'))
  const component = mount(Insert, { target, props })
  disposers.unshift(() => unmount(component))
  flushSync()
  return target
}

it('Insert excludes 3D model when the 3D switch is off and includes it when on', () => {
  const editor = makeEditor('<p>Alpha</p>')
  expect(buttonOf(showInsert(insertProps(editor)), t('ribbon3dModel'))).toBeUndefined()
  document.body.replaceChildren()
  expect(buttonOf(showInsert(insertProps(editor, false)), t('ribbon3dModel'))).toBeUndefined()
  document.body.replaceChildren()
  expect(buttonOf(showInsert(insertProps(editor, true)), t('ribbon3dModel'))).toBeDefined()
})

it('Insert offers 3D model and inserts a 3D picture from a file', async () => {
  const editor = makeEditor('<p>Alpha</p>')
  const props = insertProps(editor, true)
  const target = showInsert(props)
  const button = buttonOf(target, t('ribbon3dModel'))!
  expect(button.dataset.tip).toBe(t('ribbon3dModelTip'))
  button.click()
  await tick()
  await vi.waitFor(() => {
    let found: DocModel3d | null = null
    editor.state.doc.forEach((node) => {
      found ??= (node.attrs.model3d as DocModel3d | null) ?? null
    })
    expect(found).not.toBeNull()
  })
  let attrs: Record<string, unknown> = {}
  editor.state.doc.forEach((node) => {
    if (node.attrs.model3d) attrs = node.attrs
  })
  expect(attrs).toMatchObject({ blockType: 'image', label: 'teapot', imageWidthPx: 480 })
  expect(attrs.imageHeightPx).toBe(360)
  expect((attrs.model3d as DocModel3d).posterOf).toBe(
    posterKeyOf((attrs.model3d as DocModel3d).camera, 480 / 360),
  )
  expect(props.onError).not.toHaveBeenCalled()
})

function pictureTab(model3d: DocModel3d | null, linked = false, with3d = true) {
  setMeasurementUnit('in')
  const editor = makeEditor(pictureDoc(model3d))
  editor.commands.setNodeSelection(0)
  const onModel3d = vi.fn()
  const props = createComponentProps<PictureTabProps & { lang: 'en' }>({
    mainEditor: editor,
    formatState: computeFormatState(editor),
    canEdit: true,
    documentKey: 'first',
    sectionContentWidthPx: 624,
    onOpenPictureDialog: vi.fn(),
    onReplacePicture: vi.fn(),
    onModel3d,
    canEditModel3dInTab: linked,
    with3d,
    lang: 'en',
  })
  const target = document.body.appendChild(document.createElement('div'))
  const component = flushSync(() => mount(PictureTab, { target, props }))
  disposers.unshift(() => unmount(component))
  return { target, onModel3d }
}

it('Picture Format shows the 3D model group only for a 3D picture', async () => {
  const plain = pictureTab(null)
  expect(plain.target.querySelector('[data-testid="docs-picture-3d"]')).toBeNull()
  expect(buttonOf(plain.target, t('ribbonCrop'))?.disabled).toBe(false)
  document.body.replaceChildren()

  const three = pictureTab(model(), true)
  // the group loads with the first 3D picture selected (docs-model3d.md, Laziness and budgets)
  await vi.waitFor(() =>
    expect(three.target.querySelector('[data-testid="docs-picture-3d"]')).not.toBeNull(),
  )
  // picture edits would not outlast the next poster
  for (const key of ['ribbonCrop', 'ribbonRemoveBg', 'ribbonReplacePicture'] as const)
    expect(buttonOf(three.target, t(key))?.disabled).toBe(true)
  for (const [key, command] of [
    ['ribbon3dTurn', 'turn'],
    ['ribbon3dResetView', 'reset'],
    ['ribbon3dFront', 'front'],
    ['ribbon3dLeft', 'left'],
    ['ribbon3dTop', 'top'],
    ['ribbon3dThreeQuarter', 'threeQuarter'],
    ['ribbon3dReplace', 'replace'],
    ['ribbon3dEdit', 'edit'],
  ] as const) {
    buttonOf(three.target, t(key))!.click()
    expect(three.onModel3d).toHaveBeenLastCalledWith(command)
  }
  document.body.replaceChildren()
  // without linked tabs there is no Edit in 3D editor
  const unlinked = pictureTab(model())
  await vi.waitFor(() => expect(buttonOf(unlinked.target, t('ribbon3dTurn'))).toBeDefined())
  expect(buttonOf(unlinked.target, t('ribbon3dEdit'))).toBeUndefined()
})

it('Edit in 3D editor opens the GLB in a linked tab and its Save replaces the model', async () => {
  const { openLinkedModel3d } = await import('../src/web-svelte/model3d-actions')
  const doc = pictureDoc(model())
  doc.content.unshift({ type: 'docParagraph', content: [{ type: 'text', text: 'Hi' }] } as never)
  const editor = makeEditor(doc)
  const at = editor.state.doc.child(0).nodeSize
  const opened: Parameters<NonNullable<Parameters<typeof openLinkedModel3d>[0]>>[] = []
  openLinkedModel3d(
    (...args) => void opened.push(args),
    editor,
    at,
    () => true,
  )
  expect(opened).toHaveLength(1)
  const [file, link] = opened[0]!
  expect(file).toMatchObject({ name: 'teapot.glb', mimeType: 'model/gltf-binary' })
  // text typed before the picture: the link follows it
  editor.view.dispatch(editor.state.tr.insertText('Well, ', 1))
  const bigger = glb(2)
  expect(await link.save({ ...file, bytes: bigger })).toBe('saved')
  let saved: DocModel3d | null = null
  editor.state.doc.forEach((node) => {
    saved ??= (node.attrs.model3d as DocModel3d | null) ?? null
  })
  expect(saved!.src).toBe(`data:model/gltf-binary;base64,${b64(bigger)}`)
  expect(saved!.bounds.radius).toBeCloseTo(2 * Math.sqrt(3))
  expect(saved!.posterOf).toBeUndefined()
  // the picture deleted: its Save has nowhere to go
  editor.commands.setContent('<p>gone</p>')
  expect(await link.save({ ...file, bytes: bigger })).toBe('gone')
})

it('with the 3D switch off a 3D picture still turns, without Replace model or Edit in 3D editor', async () => {
  const off = pictureTab(model(), true, false)
  await vi.waitFor(() => expect(buttonOf(off.target, t('ribbon3dTurn'))).toBeDefined())
  expect(buttonOf(off.target, t('ribbon3dResetView'))).toBeDefined()
  expect(buttonOf(off.target, t('ribbon3dReplace'))).toBeUndefined()
  expect(buttonOf(off.target, t('ribbon3dEdit'))).toBeUndefined()
})
