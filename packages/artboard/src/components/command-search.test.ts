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
    await vi.waitFor(() => expect(document.querySelector('[data-video-timeline]')).not.toBeNull(), {
      timeout: 30_000,
    })
  // a website's preview widths, and with nothing selected Make page responsive, load when
  // first shown
  if (kind === 'site')
    await vi.waitFor(
      () =>
        expect(
          document.querySelectorAll(
            '[data-width-switch], [data-command="responsive.page-layout.Make page responsive"]',
          ).length,
        ).toBe(select.length ? 1 : 2),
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
        () =>
          expect(
            document.querySelector(
              '[data-side-panel] [data-command]:not([data-command="panel.content.Close panel"])',
            ),
          ).not.toBeNull(),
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

/**
 * The commands Run may click (docs/spec/command-search.md, Run), for the owner's review: with
 * nothing selected and the side panel closed, in each mode. Not Run: value pickers (colours,
 * fonts, fields, sliders), popover and menu buttons, and Delete page, Delete scene, Delete,
 * Erase all ink and Remove auto layout, which do not ask first.
 */
const RUN_ALL = [
  'panel.animate.Auto-animate all pages',
  'panel.animate.Auto-animate this page',
  'panel.draw.Eraser',
  'panel.elements.chart.area',
  'panel.elements.chart.bar',
  'panel.elements.chart.column',
  'panel.elements.chart.combo',
  'panel.elements.chart.doughnut',
  'panel.elements.chart.line',
  'panel.elements.chart.pie',
  'panel.elements.chart.radar',
  'panel.elements.chart.scatter',
  'panel.elements.Embed',
  'panel.elements.Equation',
  'panel.elements.Image library',
  'panel.elements.Insert table',
  'panel.elements.media.video',
  'panel.elements.More rows and columns…',
  'panel.elements.smartart.basic-cycle',
  'panel.elements.smartart.basic-matrix',
  'panel.elements.smartart.basic-process',
  'panel.elements.smartart.basic-pyramid',
  'panel.elements.smartart.basic-venn',
  'panel.elements.smartart.org-chart',
  'panel.elements.smartart.vertical-list',
  'panel.elements.SVG vector asset library',
  'panel.icons.Add a QR code',
  'panel.status.Pages',
  'panel.tab.animate',
  'panel.tab.comments',
  'panel.tab.draw',
  'panel.tab.elements',
  'panel.tab.layers',
  'panel.tab.templates',
  'panel.tab.text',
  'panel.tab.uploads',
  'panel.templates.Open template library',
  'panel.text.preset.body',
  'panel.text.preset.heading',
  'panel.text.preset.subheading',
  'panel.uploads.Upload',
  'shortcuts.list',
  'toolbar.top.Export',
  'zoom.fit-page',
  'zoom.fit-width',
  'zoom.in',
  'zoom.out',
]
const RUN: Record<'design' | 'deck' | 'site' | 'video', string[]> = {
  design: [
    'pages.Add page',
    'panel.elements.Add background music',
    'panel.elements.media.audio',
    'panel.elements.Sound effects library',
    'panel.status.Present',
    'panel.text.header-footer',
    'panel.text.Slide number',
    'toolbar.page.Add page',
    'toolbar.page.Duplicate page',
    'toolbar.top.Present',
    'toolbar.top.Resize design',
  ],
  deck: [
    'notes.toggle',
    'pages.Add page',
    'panel.elements.Add background music',
    'panel.elements.Calculated result',
    'panel.elements.media.audio',
    'panel.elements.Number input',
    'panel.elements.Section Zoom',
    'panel.elements.Slide Zoom',
    'panel.elements.Sound effects library',
    'panel.elements.Summary Zoom',
    'panel.status.Outline view',
    'panel.status.Present',
    'panel.status.Reading View',
    'panel.status.Slide Master',
    'panel.status.Slide Sorter',
    'panel.text.header-footer',
    'panel.text.Slide number',
    'toolbar.page.Add page',
    'toolbar.page.Duplicate page',
    'toolbar.top.Custom slide show…',
    'toolbar.top.From beginning',
    'toolbar.top.From current slide',
    'toolbar.top.Present',
    'toolbar.top.Presenter view',
    'toolbar.top.Resize design',
  ],
  site: [
    'responsive.page-layout.Make page responsive',
    'responsive.width.Desktop',
    'responsive.width.Fit to screen',
    'responsive.width.Laptop',
    'responsive.width.Phone',
    'responsive.width.Tablet',
    'pages.Add page',
    'panel.elements.Add background music',
    'panel.elements.Calculated result',
    'panel.elements.form.button',
    'panel.elements.form.checkbox',
    'panel.elements.form.email',
    'panel.elements.form.number',
    'panel.elements.form.radio',
    'panel.elements.form.select',
    'panel.elements.form.text',
    'panel.elements.form.textarea',
    'panel.elements.media.audio',
    'panel.elements.Sound effects library',
    'panel.status.Present',
    'panel.text.header-footer',
    'panel.text.Slide number',
    'toolbar.page.Add page',
    'toolbar.page.Duplicate page',
    'toolbar.top.Present',
  ],
  video: [
    'panel.status.Play full screen',
    'scene.add',
    'timeline.add-caption',
    'timeline.back-to-start',
    'timeline.fit',
    'timeline.fold',
    'timeline.play',
    'timeline.snap',
    'timeline.zoom-in',
    'timeline.zoom-out',
    'toolbar.page.Add scene',
    'toolbar.page.Duplicate scene',
    'toolbar.top.Play full screen',
    'toolbar.top.Resize video',
  ],
}

describe.each([
  ['Design', 'design'],
  ['Slides', 'deck'],
  ['Website & App', 'site'],
  ['Video', 'video'],
] as const)('%s Run', (mode, kind) => {
  it(`${mode}: the commands Run can activate`, async () => {
    const search = await open(kind, [], [])
    editor.activePanel = null
    await settle()
    const direct = (await search.commands()).filter((command) => command.direct)
    expect(direct.map((command) => command.id).sort()).toEqual([...RUN_ALL, ...RUN[kind]].sort())
    for (const command of direct) {
      const element = await search.reveal(command.id)
      expect(
        element?.matches('button, a[href], [role^="menuitem"], input[type="checkbox"]'),
        command.id,
      ).toBe(true)
      pressOutside()
      await settle()
    }
  }, 120_000)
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
