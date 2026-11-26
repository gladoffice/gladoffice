// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The top bar's show and File menu commands (docs/spec/editors.md): Slide Show › From
// beginning and From current slide, Resize video, and File › Save as template.
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import type { ArtboardDocument } from '../../types'
import { createDocument, createShape } from '../../utils/factory'
import { myTemplates } from '../panels/myTemplates.svelte'
import { ui } from '../uiState.svelte'
import TopBar from './TopBar.svelte'
import { lastToast } from '../../../dev/src/toasts'

const stored = vi.hoisted(() => new Map<string, unknown>())
const saveExport = vi.hoisted(() => vi.fn(async (_blob: Blob, _name: string) => true))
// the host: file commands, its export path and a settings store for My templates
vi.mock('../config', async (original) => ({
  ...(await original<object>()),
  getEditorConfig: () => ({
    request: () => {},
    saveExport,
    storage: {
      get: async <T>(key: string, fallback: T) =>
        stored.has(key) ? (stored.get(key) as T) : fallback,
      set: async <T>(key: string, value: T) => void stored.set(key, value),
    },
  }),
}))

let bar: ReturnType<typeof render> | undefined
afterEach(() => {
  ui.presenting = false
  ui.dialog = null
  bar?.unmount()
  bar = undefined
  document.body.replaceChildren()
})

function open(kind: ArtboardDocument['kind'], pages = 1) {
  const doc = { ...createDocument({ width: 1280, height: 720 }), kind }
  editor.loadDoc(doc)
  for (let i = 1; i < pages; i++) editor.addPage()
  bar = render(TopBar)
  flushSync()
}
/** the one control with this coverage id (docs/testing/coverage.md) */
const command = (id: string) => {
  const found = [...document.querySelectorAll<HTMLButtonElement>('[data-command]')].filter(
    (e) => e.getAttribute('data-command') === `toolbar.top.${id}`,
  )
  if (found.length !== 1) throw new Error(`${found.length} controls toolbar.top.${id}`)
  return found[0]!
}
/** a File menu item: the menu is the shared one in @gladoffice/ui, with no coverage ids */
const fileItem = (text: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(
    (b) => b.textContent?.trim() === text,
  )!
const press = async (b: HTMLElement) => {
  await fireEvent.click(b)
  flushSync()
}
const showMenu = () => press(command('Slide show options'))

describe('Slide show', () => {
  it('From beginning presents from the first slide', async () => {
    open('deck', 3)
    editor.setPageIndex(2)
    await showMenu()
    await press(command('From beginning'))
    expect(ui.presenting).toBe(true)
    expect(editor.pageIndex).toBe(0)
  })

  it('From current slide presents from the slide on screen', async () => {
    open('deck', 3)
    editor.setPageIndex(1)
    await showMenu()
    await press(command('From current slide'))
    expect(ui.presenting).toBe(true)
    expect(editor.pageIndex).toBe(1)
  })
})

describe('File menu', () => {
  const fileMenu = () =>
    press(document.querySelector<HTMLElement>('.gladoffice-file-menu-trigger')!)

  it('Resize video opens the resize dialog from the bar and from File', async () => {
    open('video')
    const resize = command('Resize video')
    await press(resize)
    expect(ui.dialog).toBe('resize')
    ui.dialog = null
    await fileMenu()
    await press(fileItem('Resize video'))
    expect(ui.dialog).toBe('resize')
  })

  it('Save as template keeps the deck in My templates, writes its file and says so', async () => {
    open('deck')
    editor.addElements([createShape({ fill: '#123456' })])
    await fileMenu()
    await press(fileItem('Save as template'))
    await vi.waitFor(() => expect(lastToast()?.text).toMatch(/^Saved as a template: /))
    const saved = myTemplates.list[0]!
    expect(lastToast()?.text).toBe(`Saved as a template: ${saved.name}`)
    expect(JSON.stringify(saved)).toContain('#123456')
    expect(stored.size).toBe(1)
    // and the template file (design-slides-more.md, My templates)
    await vi.waitFor(() => expect(saveExport).toHaveBeenCalledTimes(1))
    expect(saveExport.mock.calls[0]![1]).toBe(`${saved.name} template.glad`)
  })
})
