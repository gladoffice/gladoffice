// SPDX-License-Identifier: Apache-2.0
// The Export dialog's Area choice (docs/spec/svg-editor.md, Export of a part, Artboards).
import { fireEvent, render } from '@testing-library/svelte'
import { strFromU8, unzipSync } from 'fflate'
import { PDFDocument } from 'pdf-lib'
import { expect, it, vi } from 'vitest'
import { bone, makeProject, rect } from '../../bones/testing'
import { createGroup, createRect, createText } from '../../model/factories'
import { ARTBOARD_ATTR, type Project } from '../../model/types'
import { Editor, editorContext } from '../../store/editor.svelte'
import ExportDialog from './ExportDialog.svelte'

const pngs = vi.hoisted(() => [] as { project: Project; background: unknown }[])
// jsdom draws no PNG
vi.mock('../../io/png-export', async (actual) => ({
  ...(await actual<typeof import('../../io/png-export')>()),
  exportPng: async (project: Project, { background }: { background: unknown }) => {
    pngs.push({ project, background })
    return new Uint8Array([0x89])
  },
}))
vi.mock('@gladoffice/artboard/export/video/webp-probe', () => ({
  canEncodeWebpFrames: async () => true,
}))

/** outlines that arrive late, and narrower than the estimate */
vi.mock('../../io/svg-text-export', async (actual) => ({
  ...(await actual<typeof import('../../io/svg-text-export')>()),
  prepareSvgText: async () => {
    await new Promise((resolve) => setTimeout(resolve, 20))
    return { outlines: new Map([['t', 'M0 0 L20 0 L20 -20 Z']]), missing: [] }
  },
}))

const WAIT = { timeout: 20_000 }
const board = (id: string, name: string, x: number) =>
  createRect({
    id,
    name,
    width: 60,
    height: 60,
    transform: { x, y: 0 },
    fill: { kind: 'none' },
    attrs: { [ARTBOARD_ATTR]: '' },
  })
const twoRects = () => [rect('a', { x: 10, y: 10 }), rect('b', { x: 110, y: 10 })]
const boarded = () =>
  makeProject({ bones: [], nodes: [...twoRects(), board('h', 'Home', 0), board('c', 'Bell', 100)] })

function open(project: Project, selected: string[] = []) {
  const files: { name: string; bytes: Uint8Array; mimeType: string }[] = []
  const editor = new Editor({
    host: {
      request: () => undefined,
      pickFile: async () => null,
      exportFile: async (file) => files.push(file) > 0,
      documentName: () => 'Logo',
    },
  })
  editor.document.replaceProject(project, true)
  editor.selection.select(selected)
  editor.view.exportFormat = 'static-svg'
  const view = render(ExportDialog, {
    props: { project, currentTime: 0, onClose: () => undefined },
    context: editorContext(editor),
  })
  const areas = () =>
    [...view.container.querySelectorAll<HTMLInputElement>('[name$="-area"]')].map((r) => r.value)
  const choose = (value: string) =>
    fireEvent.click(view.container.querySelector(`[name$="-area"][value="${value}"]`)!)
  const tab = (name: string) => fireEvent.click(view.getByRole('tab', { name }))
  const filename = () =>
    view.container.querySelector<HTMLInputElement>('.export-filename-field input')!.value
  const download = async () => {
    const before = files.length
    await fireEvent.click(view.getByRole('button', { name: 'Download' }))
    await vi.waitFor(() => expect(files.length).toBe(before + 1), WAIT)
    return files.at(-1)!
  }
  return { ...view, files, areas, choose, tab, filename, download }
}

it('the area is asked only when something is selected, and only for a still format', async () => {
  const none = open(makeProject({ bones: [], nodes: twoRects() }))
  expect(none.areas()).toEqual([])
  none.unmount()
  const dialog = open(makeProject({ bones: [], nodes: twoRects() }), ['b'])
  expect(dialog.areas()).toEqual(['drawing', 'selection'])
  for (const name of ['PNG', 'PDF', 'Optimized SVG']) {
    await dialog.tab(name)
    expect(dialog.areas(), name).toHaveLength(2)
  }
  await dialog.tab('Lottie')
  expect(dialog.areas()).toEqual([])
})

it('the selection is written cropped, in every still format', { timeout: 60_000 }, async () => {
  const dialog = open(makeProject({ bones: [], nodes: twoRects() }), ['b'])
  await dialog.choose('selection')
  expect(dialog.filename()).toBe('b.svg')
  const svg = await dialog.download()
  expect(svg.name).toBe('b.svg')
  expect(strFromU8(svg.bytes)).toMatch(/viewBox="0 0 40 20"/)
  expect(strFromU8(svg.bytes).match(/<rect/g)).toHaveLength(1)
  await dialog.tab('Optimized SVG')
  expect(strFromU8((await dialog.download()).bytes)).toMatch(/viewBox="0 0 40 20"/)
  await dialog.tab('PDF')
  const page = (await PDFDocument.load((await dialog.download()).bytes)).getPage(0)
  expect(page.getSize()).toEqual({ width: 30, height: 15 })
  await dialog.tab('PNG')
  await dialog.download()
  expect(pngs.at(-1)!.project).toMatchObject({ width: 40, height: 20 })
  expect(pngs.at(-1)!.project.nodes.a).toBeUndefined()
  // a format that moves still writes the whole drawing
  await dialog.tab('Lottie')
  expect(JSON.parse(strFromU8((await dialog.download()).bytes))).toMatchObject({ w: 800 })
})

it('a selection that draws nothing says so and saves nothing', async () => {
  const hidden = { ...rect('b', { x: 0, y: 0 }), visible: false }
  const dialog = open(makeProject({ bones: [], nodes: [hidden] }), ['b'])
  await dialog.choose('selection')
  expect(dialog.container.textContent).toContain('The selected layers draw nothing.')
  expect((dialog.getByRole('button', { name: 'Download' }) as HTMLButtonElement).disabled).toBe(
    true,
  )
})

it('a selection whose glyphs turn out to be cut away is not saved as the whole drawing', async () => {
  // by the estimate the text reaches into the clip; by its outline it does not
  const text = createText({ id: 't', text: 'Hello', fontSize: 40, transform: { x: 0, y: 50 } })
  const clip = { ...rect('k', { x: 60, y: 0 }), height: 100 }
  const group = { ...createGroup({ id: 'g', children: ['t', 'k'] }), clip: true as const }
  const project = makeProject({ bones: [], nodes: [text, clip, group, ...twoRects()] })
  const dialog = open({ ...project, rootIds: ['g', 'a', 'b'] }, ['t'])
  await dialog.choose('selection')
  await fireEvent.click(dialog.getByRole('button', { name: 'Download' }))
  await vi.waitFor(
    () => expect(dialog.container.textContent).toContain('The selected layers draw nothing.'),
    WAIT,
  )
  expect(dialog.files).toEqual([])
})

it('all artboards go into a ZIP, each under its own name', { timeout: 30_000 }, async () => {
  const dialog = open(boarded())
  expect(dialog.areas()).toEqual(['drawing', 'artboards'])
  await dialog.choose('artboards')
  expect(dialog.filename()).toBe('Logo.zip')
  const zip = await dialog.download()
  expect(zip).toMatchObject({ name: 'Logo.zip', mimeType: 'application/zip' })
  const files = unzipSync(zip.bytes)
  expect(Object.keys(files)).toEqual(['Home.svg', 'Bell.svg'])
  for (const bytes of Object.values(files)) {
    expect(strFromU8(bytes)).toMatch(/viewBox="0 0 60 60"/)
    expect(strFromU8(bytes)).toMatch(/<rect/)
  }
  await dialog.tab('PNG')
  expect(dialog.filename()).toBe('Logo.zip')
  expect(Object.keys(unzipSync((await dialog.download()).bytes))).toEqual(['Home.png', 'Bell.png'])
})

it('a name the user typed stays when the area changes', async () => {
  const dialog = open(makeProject({ bones: [bone('r', null, 0, 0)], nodes: twoRects() }), ['b'])
  await fireEvent.input(dialog.container.querySelector('.export-filename-field input')!, {
    target: { value: 'mine.svg' },
  })
  await dialog.choose('selection')
  expect(dialog.filename()).toBe('mine.svg')
})
