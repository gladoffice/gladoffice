// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Command search in the artboard editors (docs/spec/command-search.md, Acceptance): for
// Design, Slides, Website & App and Video, with nothing selected and with a text, a shape, an
// image or three shapes selected, every command of the adapter (command-search.ts) has an id,
// a name and a place, and showing it gives back the control that carries its id. Every
// control drawn in the bars and the side panels has an id the search lists, so a control
// added without one fails here. The aliases name only real ids.
import { flushSync } from 'svelte'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { editor } from '../store/editorStore.svelte'
import { createImage, createShape, createText } from '../utils/factory'
import type { ArtboardDocument, CanvasElement } from '../types'
import { source } from './command-search'
import { loadLazyParts } from './lazy-parts'
import { TABS } from './panels/tabs'
import { closeEditor, cmd, openEditor, stubBrowser } from './test-editor'
import { ui } from './uiState.svelte'

// the panels load when first shown; the app preloads them when idle
beforeAll(() => loadLazyParts(), 120_000)
beforeAll(stubBrowser)
afterEach(() => {
  ui.dialog = null
  closeEditor()
})

const settle = async () => {
  for (let i = 0; i < 3; i++) {
    flushSync()
    await new Promise((done) => setTimeout(done))
  }
  flushSync()
}

/** a press outside, which closes an open popover (Popover.svelte) and nothing else */
const pressOutside = () =>
  document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))

/** every id listed in any mode and state, for the aliases */
const listed = new Set<string>()

/** the bars' controls that are not commands of their own: a row or tile of a list */
const NOT_SEARCHED = [
  '.gladoffice-file-menu',
  '.gladoffice-quick-access',
  // the save state is quick access's Save
  '.save-state',
  // a slide's, page's or scene's own buttons and the section heads of the strip
  '.pages-bar .page-actions',
  '.pages-bar .section-head',
  // a scene block and its transition, rows of the timeline's lanes and clips
  '[data-scene-strip] .scene',
  '[data-video-timeline] [data-clip]',
  '[data-video-timeline] [data-audio-lane] [data-clip-popover]',
  '[data-video-timeline] .tracks',
  // the speaker notes' text: content, not a command
  '[data-speaker-notes]',
].join(', ')

/** in a side panel, the controls that are rows or tiles of a list, not commands */
const PANEL_ITEMS = [
  'panel.content.Close panel',
  'panel.templates.apply',
  'panel.templates.Size',
  'panel.templates.Retry',
  'panel.text.font-combination',
  'panel.uploads.insert',
  'panel.uploads.Remove upload',
  'panel.uploads.Upload images, video or audio',
  'panel.uploads.Import HyperFrames composition',
  'panel.icons.insert',
  'panel.icons.Show more icons',
  'panel.layers.Show',
  'panel.layers.Hide',
  'panel.layers.Lock',
  'panel.layers.Unlock',
  'panel.design.Remove shades',
]

/** the bars as the search reads them */
const BARS =
  '.gladoffice-file-row, .context-toolbar, .panel-rail > .rail, .pages-bar, [data-video-timeline] [data-transport], .notes-pane, .status-bar'

async function open(kind: ArtboardDocument['kind'], elements: CanvasElement[], select: string[]) {
  await openEditor(elements, {
    kind,
    width: kind === 'design' ? 1080 : 1920,
    height: 1080,
    context: { openLibrary: vi.fn() } as never,
  })
  editor.select(select)
  await settle()
  // a video's timeline loads when the video opens
  if (kind === 'video')
    await vi.waitFor(
      () => expect(document.querySelector('[data-video-timeline]')).not.toBeNull(),
      { timeout: 30_000 },
    )
  const bar = document.querySelector<HTMLElement>('.gladoffice-file-row')!
  return source({ bar: () => bar, libraries: true })
}

/** every command can be shown where it lives; returns the ids */
async function locate(kind: ArtboardDocument['kind'], elements: CanvasElement[], select: string[]) {
  const search = await open(kind, elements, select)

  // every control drawn in the bars carries a command id
  const untagged = [
    ...document.querySelectorAll<HTMLElement>(
      `:is(${BARS}) :is(button, input:not([type="file"]), select, textarea, [role="slider"])`,
    ),
  ].filter((element) => !element.closest(NOT_SEARCHED) && !element.closest('[data-command]'))
  expect(
    untagged.map((element) => element.outerHTML.slice(0, 120)),
    'controls without a data-command',
  ).toEqual([])

  const commands = await search.commands()
  const ids = commands.map((command) => command.id)
  if (process.env.CS_DUMP)
    (await import('node:fs')).appendFileSync(
      process.env.CS_DUMP,
      `== ${kind} ${select.join(',')}\n` +
        commands.map((c) => `${c.place}\t${c.id}\t${c.name}\t${c.path.join(' > ')}\t${c.shortcut ?? ''}\t${c.direct ? 'run' : ''}`).join('\n') +
        '\n',
    )
  expect(new Set(ids).size, 'ids are unique').toBe(ids.length)
  for (const command of commands) {
    listed.add(command.id)
    expect(command.id, JSON.stringify(command)).toBeTruthy()
    expect(command.name.trim(), command.id).not.toBe('')
    if (command.place === 'shortcut' || command.place === 'context') continue
    expect(command.path.length, command.id).toBeGreaterThan(0)
    expect(command.path.every((part) => part.trim()), command.id).toBe(true)
  }

  // the bars' commands are all listed
  for (const element of document.querySelectorAll<HTMLElement>(`:is(${BARS}) [data-command]`))
    if (
      !element.closest(NOT_SEARCHED) &&
      !element.matches('input[type="file"]') &&
      !element.querySelector('[data-command]')
    )
      expect(ids, element.outerHTML.slice(0, 120)).toContain(element.dataset.command)

  // each side panel's commands, listed while it is closed, are the ones it draws when opened
  const active = editor.activePanel
  editor.activePanel = null
  await settle()
  const closed = await search.commands()
  for (const tab of TABS) {
    if (!ids.includes(`panel.tab.${tab.id}`)) continue
    const listed = closed
      .filter((command) => command.place === 'panel' && command.path[0] === tab.label)
      .map((command) => command.id)
    editor.activePanel = tab.id
    await settle()
    // a panel loads when first shown (lazy-parts.ts)
    if (listed.length)
      await vi.waitFor(
        () => expect(document.querySelector(
            '[data-side-panel] [data-command]:not([data-command="panel.content.Close panel"])',
          )).not.toBeNull(),
        { timeout: 20_000 },
      )
    await settle()
    const drawn = new Set(
      [...document.querySelectorAll<HTMLElement>('[data-side-panel] [data-command]')]
        .map((element) => element.dataset.command!)
        .filter((id) => !PANEL_ITEMS.includes(id)),
    )
    expect([...drawn].sort(), `${tab.id} panel`).toEqual(listed.sort())
    editor.activePanel = null
    await settle()
  }
  editor.activePanel = active
  await settle()
  await search.commands()

  // showing each one gives back its control, connected and carrying its id
  for (const command of commands) {
    if (command.place === 'shortcut' || command.place === 'context') continue
    const element = await search.reveal(command.id)
    expect(element?.isConnected, `${command.id} is shown`).toBe(true)
    expect(element!.getAttribute('data-command'), command.id).toBe(command.id)
    pressOutside()
    ui.dialog = null
    await settle()
    // nothing ran: the selection is as it was
    expect(editor.selection, command.id).toEqual(select)
  }
  return commands
}

const text = () => createText({ id: 'text', text: 'Hello', x: 40, y: 40, width: 300, height: 60 })
const shape = (id = 'shape', x = 400) =>
  createShape({ id, shapeId: 'rect', x, y: 300, width: 100, height: 100 })
const image = () =>
  createImage({ id: 'image', src: 'data:image/png;base64,iVBORw0KGgo=', width: 200, height: 200 })

/** the states each mode is searched in */
const STATES: [string, () => CanvasElement[], string[]][] = [
  ['nothing selected', () => [], []],
  ['a text', () => [text()], ['text']],
  ['a shape', () => [shape()], ['shape']],
  ['an image', () => [image()], ['image']],
  ['three shapes', () => [shape('a', 0), shape('b', 200), shape('c', 400)], ['a', 'b', 'c']],
]

describe.each([
  ['Design', 'design'],
  ['Slides', 'deck'],
  ['Website & App', 'site'],
  ['Video', 'video'],
] as const)('%s', (mode, kind) => {
  it(`${mode}: every searchable command can be located in the UI`, async () => {
    const found: Record<string, number> = {}
    for (const [state, elements, select] of STATES) {
      const commands = await locate(kind, elements(), select)
      found[state] = commands.length
      closeEditor()
    }
    for (const count of Object.values(found)) expect(count).toBeGreaterThan(40)
  }, 300_000)
})

describe('the commands differ by mode', () => {
  it('Slides lists the show menu, Video the timeline, Website the preview widths', async () => {
    const ids = async (kind: ArtboardDocument['kind']) =>
      (await (await open(kind, [], [])).commands()).map((command) => command.id)
    const deck = await ids('deck')
    expect(deck).toContain('toolbar.top.From beginning')
    expect(deck).toContain('panel.elements.Slide Zoom')
    expect(deck).not.toContain('timeline.play')
    const video = await ids('video')
    expect(video).toContain('timeline.play')
    expect(video).not.toContain('toolbar.top.From beginning')
    const site = await ids('site')
    expect(site).toContain('panel.elements.form.text')
    expect(site.some((id) => id.startsWith('responsive.width.'))).toBe(true)
    expect(deck.some((id) => id.startsWith('responsive.width.'))).toBe(false)
  })

})

describe('the search button and Ctrl/⌘K', () => {
  it('Ctrl/⌘K opens the command search, as the button does (it was the Commands palette)', async () => {
    await open('design', [], [])
    const button = cmd('quick.search')!
    expect(button.getAttribute('aria-expanded')).toBe('false')
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }),
    )
    await vi.waitFor(() => expect(button.getAttribute('aria-expanded')).toBe('true'), {
      timeout: 20_000,
    })
    expect(document.querySelector('.gladoffice-command-search')).not.toBeNull()
  })

  it('lists a command and Enter shows it without running it', async () => {
    await open('design', [], [])
    const pages = editor.doc.pages.length
    cmd('quick.search')!.click()
    const field = await vi.waitFor(() => {
      const input = document.querySelector<HTMLInputElement>('.gladoffice-command-search input')
      if (!input) throw new Error('no search field')
      return input
    })
    field.value = 'add page'
    field.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await vi.waitFor(() =>
      expect(cmd('toolbar.page.Add page')!.classList).toContain('gladoffice-command-search-pulse'),
    )
    expect(document.activeElement).toBe(cmd('toolbar.page.Add page'))
    expect(editor.doc.pages.length).toBe(pages)
  })
})

describe('the aliases', () => {
  // the alias file is read as text: it is the shared search's, loaded by it (aliases.ts)
  const file = readFileSync(
    resolve(process.cwd(), '../ui/src/command-search/aliases/artboard/en.ts'),
    'utf8',
  )
  const keys = [...file.matchAll(/^\s*'([^']+)':/gm)].map((match) => match[1]!)

  it('every alias names a command the search lists (run after the modes)', () => {
    expect(keys.length).toBeGreaterThan(0)
    for (const key of keys) expect(listed, key).toContain(key)
  })
})
