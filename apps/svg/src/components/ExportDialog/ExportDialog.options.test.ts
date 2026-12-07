// SPDX-License-Identifier: Apache-2.0
// The Export dialog's own options and actions, each checked by what reaches the saved file,
// the clipboard or the host (docs/spec/svg-editor.md, Export; docs/testing/coverage/svg.json).
import { fireEvent, render } from '@testing-library/svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { readSvgFile } from '../../io/svg-file'
import { createDefaultProject } from '../../model/factories'
import type { Project } from '../../model/types'
import { Editor, editorContext } from '../../store/editor.svelte'
import ExportDialog from './ExportDialog.svelte'

/** The raster step without a canvas: what the dialog asked for. */
const png = vi.hoisted(() => ({ calls: [] as Record<string, unknown>[] }))
vi.mock('../../io/png-export', async (actual) => ({
  ...(await actual<typeof import('../../io/png-export')>()),
  exportPng: async (_project: Project, options: Record<string, unknown>) => {
    png.calls.push(options)
    return new Uint8Array([0x89, 0x50, 0x4e, 0x47])
  },
}))

afterEach(() => {
  png.calls = []
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

function animated(): Project {
  const project = { ...createDefaultProject(), name: 'Logo', background: '#abcdef' }
  return {
    ...project,
    tracks: [
      {
        id: 'fade',
        nodeId: project.rootIds[0]!,
        property: 'opacity',
        keyframes: [
          { id: 'a', time: 0, value: 1, easing: { kind: 'linear' } },
          { id: 'b', time: 1000, value: 0, easing: { kind: 'linear' } },
        ],
      },
    ],
  }
}

function open(project = animated(), currentTime = 0) {
  const exportFile = vi.fn(async (_file: { name: string; bytes: Uint8Array }) => true)
  const onClose = vi.fn()
  const editor = new Editor({
    host: {
      request: () => undefined,
      pickFile: async () => null,
      exportFile,
      documentName: () => 'Logo',
    },
  })
  const view = render(ExportDialog, {
    props: { project, currentTime, onClose },
    context: editorContext(editor),
  })
  const tab = (label: string) =>
    [...view.container.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(
      (button) => button.textContent === label,
    )!
  const button = (label: string) =>
    [...view.container.querySelectorAll<HTMLButtonElement>('button')].find(
      (element) => element.textContent?.trim() === label,
    )!
  const status = () => view.container.querySelector('.export-dialog-status')!.textContent
  const saved = async () => {
    await vi.waitFor(() => expect(exportFile).toHaveBeenCalled(), { timeout: 20_000 })
    const file = exportFile.mock.calls.at(-1)![0]
    exportFile.mockClear()
    return { name: file.name, text: new TextDecoder().decode(file.bytes) }
  }
  return { ...view, exportFile, onClose, tab, button, status, saved }
}

describe('Export dialog options', { timeout: 30_000 }, () => {
  it('Copy to clipboard puts the SVG markup on the clipboard', async () => {
    const writeText = vi.fn(async () => undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    const dialog = open()
    await fireEvent.click(dialog.tab('Static SVG'))
    await fireEvent.click(dialog.button('Copy to clipboard'))
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledOnce())
    const [markup] = writeText.mock.calls[0] as unknown as [string]
    expect(markup).toMatch(/^<svg[\s>]/)
    await vi.waitFor(() => expect(dialog.status()).toBe('Copied to clipboard.'))
    // the copy is the file Download saves, and it opens as the same drawing
    await fireEvent.click(dialog.button('Download'))
    expect((await dialog.saved()).text).toBe(markup)
    expect(readSvgFile(markup, 'Logo.svg').project.rootIds).toHaveLength(animated().rootIds.length)
    // a refused clipboard says so
    writeText.mockRejectedValueOnce(new Error('denied'))
    await fireEvent.click(dialog.button('Copy to clipboard'))
    await vi.waitFor(() => expect(dialog.status()).toBe('Unable to copy.'))
  })

  it('Static SVG saves the frame at the playhead without animation, and it reopens', async () => {
    // halfway through the fade the first layer is at half opacity
    const dialog = open(animated(), 500)
    await fireEvent.click(dialog.tab('Static SVG'))
    await fireEvent.click(dialog.button('Download'))
    const file = await dialog.saved()
    expect(file.name).toBe('Logo.svg')
    expect(file.text).toMatch(/^<svg[\s>]/)
    expect(file.text).not.toMatch(/@keyframes|<animate/)
    const reopened = readSvgFile(file.text, file.name).project
    expect(reopened.rootIds).toHaveLength(animated().rootIds.length)
    expect(reopened.tracks).toEqual([])
    expect(reopened.nodes[reopened.rootIds[0]!]!.opacity).toBeCloseTo(0.5, 6)
  })

  it('a typed file name is the saved name, with the extension added', async () => {
    const dialog = open()
    await fireEvent.click(dialog.tab('Static SVG'))
    const name = dialog.container.querySelector<HTMLInputElement>('.export-filename-field input')!
    await fireEvent.input(name, { target: { value: 'Poster' } })
    await fireEvent.click(dialog.button('Download'))
    expect((await dialog.saved()).name).toBe('Poster.svg')
  })

  it('Loop animation off writes an animation that plays once', async () => {
    const dialog = open()
    await fireEvent.click(dialog.tab('Animated SVG'))
    await fireEvent.click(dialog.button('Download'))
    expect((await dialog.saved()).text).toContain('animation-iteration-count:infinite')
    const loop = dialog.container.querySelector<HTMLInputElement>('.export-loop-option input')!
    await fireEvent.click(loop)
    await fireEvent.click(dialog.button('Download'))
    const once = (await dialog.saved()).text
    expect(once).toContain('animation-iteration-count:1')
    expect(once).not.toContain('animation-iteration-count:infinite')
  })

  it('PNG takes the chosen scale and the project, transparent or a custom background', async () => {
    const dialog = open()
    await fireEvent.click(dialog.tab('PNG'))
    const scale = (label: string) =>
      [...dialog.container.querySelectorAll<HTMLButtonElement>('[role="radio"]')].find(
        (radio) => radio.textContent === label,
      )!
    await fireEvent.click(scale('2×'))
    await fireEvent.click(dialog.button('Download'))
    const first = await dialog.saved()
    expect(first.name).toBe('Logo.png')
    expect(png.calls.at(-1)).toMatchObject({ scale: 2, background: '#abcdef' })

    // the shared Select: its trigger opens the list, a row picks
    const background = dialog.container.querySelector<HTMLElement>(
      '.export-video-background [role="combobox"]',
    )!
    const choose = async (value: string) => {
      await fireEvent.click(background)
      await fireEvent.click(
        dialog.container.querySelector(`[role="option"][data-value="${value}"]`)!,
      )
    }
    await choose('transparent')
    await fireEvent.click(dialog.button('Download'))
    await dialog.saved()
    expect(png.calls.at(-1)).toMatchObject({ background: null })

    await choose('custom')
    // the shared colour field (docs/spec/shell.md, Colours are the shared picker)
    const colour = dialog.getByLabelText('Custom background color')
    expect(colour.tagName).toBe('BUTTON')
    await fireEvent.click(colour)
    // the palette loads on first open
    const swatch = await vi.waitFor(() => {
      const cell = colour
        .closest('.menu-select')!
        .querySelector('.gcp-standard-row [aria-label="Dark Blue"]')
      expect(cell).not.toBeNull()
      return cell!
    })
    await fireEvent.click(swatch)
    await fireEvent.click(dialog.button('Download'))
    await dialog.saved()
    expect(png.calls.at(-1)).toMatchObject({ background: '#002060' })
  })

  it('Close, Escape and a press on the backdrop close the dialog', async () => {
    const dialog = open()
    await fireEvent.click(dialog.getByRole('button', { name: 'Close export dialog' }))
    expect(dialog.onClose).toHaveBeenCalledTimes(1)
    await fireEvent.keyDown(window, { key: 'Escape' })
    expect(dialog.onClose).toHaveBeenCalledTimes(2)
    const backdrop = dialog.container.querySelector<HTMLElement>('.export-dialog-backdrop')!
    await fireEvent.mouseDown(backdrop)
    expect(dialog.onClose).toHaveBeenCalledTimes(3)
    // a press inside the dialog keeps it
    await fireEvent.mouseDown(dialog.container.querySelector('.export-dialog')!)
    expect(dialog.onClose).toHaveBeenCalledTimes(3)
  })
})
