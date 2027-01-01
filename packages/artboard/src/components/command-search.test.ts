// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Command search in the artboard editors (docs/spec/command-search.md, Acceptance): for
// Design, Slides, Website & App and Video, with nothing selected and with a text, a shape, an
// image or three shapes selected, every command of the adapter (command-search.ts) has an id,
// a name and a place, and showing it gives back the control that carries its id. Every
// control drawn in the bars has an id the search lists, so a control added without one fails
// here. The aliases name only real ids.
import { flushSync } from 'svelte'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { editor } from '../store/editorStore.svelte'
import { createImage, createShape, createText } from '../utils/factory'
import type { ArtboardDocument, CanvasElement } from '../types'
import {
  commandlessControls,
  expectRanksFirst,
  type GuardException,
} from '../../../ui/tests/command-guard'
import { commandSelector, isShown } from '@gladoffice/ui/command-search'
import { source } from './command-search'
import { lazyPart } from '@gladoffice/ui/svelte/lazy-part'
import { lazyParts, loadLazyParts } from './lazy-parts'
import { PANEL_COMMANDS } from './panels/commands'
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

/** side panel commands that a state the list does not follow may leave undrawn */
const STATEFUL = new Set(PANEL_COMMANDS.filter((c) => c.stateful).map((c) => c.id))

/** whether a side panel command's control is drawn now, its panel shown and its parts in */
async function drawnInPanel(id: string): Promise<boolean> {
  editor.activePanel = PANEL_COMMANDS.find((command) => command.id === id)!.panel
  await settle()
  const root = document.querySelector('.gladoffice-artboard')!
  // reveal's own wait for the panel, which a mode without that panel never draws
  const body = await vi
    .waitFor(() => expect(root.querySelector('.panel-region .body > *')).not.toBeNull(), {
      timeout: 10_000,
    })
    .then(
      () => true,
      () => false,
    )
  return body && [...root.querySelectorAll(commandSelector(id))].some(isShown)
}

/** every id listed in any mode and state, for the aliases */
const listed = new Set<string>()

/**
 * The controls that are not commands of their own, each with its reason: a row or tile of a
 * list, content. The guard "every visible button has a command id" leaves them out.
 */
const NOT_COMMANDS: GuardException[] = [
  { selector: '.save-state', reason: 'the save state is quick access’s Save' },
  { selector: '.connect-site', reason: 'File › Connect a website… again, whose row is listed' },
  {
    selector: '[data-page-thumb], .pages-bar .page-actions, .pages-bar .section-head',
    reason: 'a page’s or slide’s own thumbnail and buttons: a row of the page strip’s list',
  },
  {
    selector: '[data-scene-strip] .scene, [data-scene-strip] [data-scene]',
    reason: 'a scene block and its transition: a row of the scene list',
  },
  {
    selector:
      '[data-video-timeline] [data-clip], [data-video-timeline] [data-audio-lane] [data-clip-popover], [data-video-timeline] .tracks',
    reason: 'a clip or a lane of the timeline: rows of its lists',
  },
  { selector: '[data-speaker-notes]', reason: 'the speaker notes’ text: content, not a command' },
  {
    selector: '.status-bar .gladoffice-toolbar-more',
    reason: 'the status bar’s More (…): it holds the folded views, which the search opens',
  },
]

/** the bars' controls that are not commands of their own: a row or tile of a list */
const NOT_SEARCHED = [
  '.gladoffice-file-menu',
  '.gladoffice-quick-access',
  ...NOT_COMMANDS.map((exception) => exception.selector),
].join(', ')

/** the bars as the search reads them */
const BARS =
  '.gladoffice-file-row, .context-toolbar, .panel-rail > .rail, .pages-bar, [data-video-timeline] [data-transport], .notes-pane, .status-bar'

async function open(kind: ArtboardDocument['kind'], elements: CanvasElement[], select: string[]) {
  await openEditor(elements, {
    kind,
    width: kind === 'design' ? 1080 : 1920,
    height: 1080,
    // the host writes PowerPoint: the Export dialog has a PowerPoint tile
    context: { openLibrary: vi.fn(), toPptx: vi.fn() } as never,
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
  return source({ bar: () => bar, toPptx: () => true })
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

  // docs/spec/command-search.md, Ranking: a well-known command ranks first for its exact name

  expectRanksFirst(commands, 'Export', 'toolbar.top.Export')
  const ids = commands.map((command) => command.id)
  expect(new Set(ids).size, 'ids are unique').toBe(ids.length)
  // the File menu's rows are listed by the shared search, and may have aliases
  for (const row of document.querySelectorAll<HTMLElement>(
    '.gladoffice-file-menu-panel > [data-command]',
  ))
    listed.add(row.dataset.command!)
  for (const command of commands) {
    listed.add(command.id)
    expect(command.id, JSON.stringify(command)).toBeTruthy()
    expect(command.name.trim(), command.id).not.toBe('')
    if (command.place === 'shortcut' || command.place === 'context') continue
    expect(command.path.length, command.id).toBeGreaterThan(0)
    expect(
      command.path.every((part) => part.trim()),
      command.id,
    ).toBe(true)
  }

  // the bars' commands are all listed
  for (const element of document.querySelectorAll<HTMLElement>(`:is(${BARS}) [data-command]`))
    if (
      !element.closest(NOT_SEARCHED) &&
      !element.matches('input[type="file"]') &&
      !element.querySelector('[data-command]')
    )
      expect(ids, element.outerHTML.slice(0, 120)).toContain(element.dataset.command)

  // showing each one gives back its control, connected and carrying its id (a closed side
  // panel's opens its panel; one its list marks stateful may not be drawn now)
  const panel = editor.activePanel
  // one of a side panel's families (its shapes, pen colours, an effect's starts) is enough: they
  // are shown the same way, and each stateful one not drawn now waits for its control
  const families = new Set<string>()
  for (const command of commands) {
    if (command.place === 'shortcut' || command.place === 'context') continue
    const family =
      /^(panel\..+\.(?:shape|wordart|color|colour|policy|trigger|sequence|scheme|item|param))\./.exec(
        command.id,
      )?.[1]
    if (family) {
      if (families.has(family)) continue
      families.add(family)
    }
    // asked of reveal, an undrawn one costs its 1.5 s wait: some twenty per state and mode
    // (Design, nothing selected) made the suite idle for many minutes and pass its limits
    if (STATEFUL.has(command.id) && !(await drawnInPanel(command.id))) continue
    const element = await search.reveal(command.id)
    expect(element?.isConnected, `${command.id} is shown`).toBe(true)
    expect(element!.getAttribute('data-command'), command.id).toBe(command.id)
    pressOutside()
    ui.dialog = null
    await settle()
    // nothing ran: the selection is as it was
    expect(editor.selection, command.id).toEqual(select)
  }
  editor.activePanel = panel
  await settle()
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

/** buttons that are deliberately no command, each with its reason */
const GUARD_ALLOW: GuardException[] = NOT_COMMANDS

describe.each([
  ['Design', 'design'],
  ['Slides', 'deck'],
  ['Website & App', 'site'],
  ['Video', 'video'],
] as const)('%s', (mode, kind) => {
  it(`${mode}: every visible button has a command id`, async () => {
    // the guard (docs/spec/command-search.md, Acceptance): a button added without an id fails
    for (const [state, elements, select] of STATES) {
      await open(kind, elements(), select)
      const root = document.querySelector('.gladoffice-artboard')!
      expect(commandlessControls(root, GUARD_ALLOW), `${mode}, ${state}`).toEqual([])
      closeEditor()
    }
  }, 300_000)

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
  'panel.status.Pages',
  'panel.tab.animate',
  'panel.tab.comments',
  'panel.tab.draw',
  'panel.tab.elements',
  'panel.tab.layers',
  'panel.tab.templates',
  'panel.tab.text',
  'panel.tab.uploads',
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
    'panel.status.Present',
    'toolbar.page.Add page',
    'toolbar.page.Duplicate page',
    'toolbar.top.Present',
    'toolbar.top.Resize design',
  ],
  deck: [
    'notes.toggle',
    'pages.Add page',
    'panel.status.Outline view',
    'panel.status.Present',
    'panel.status.Reading View',
    'panel.status.Slide Master',
    'panel.status.Slide Sorter',
    'panel.status.fly-through',
    'toolbar.page.Add page',
    'toolbar.page.Duplicate page',
    'toolbar.top.Present',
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
    // the pages bar's Standard pages toggles, drawn for a website only
    'pages.standard.article',
    'pages.standard.lists',
    'panel.status.Present',
    'panel.status.fly-through',
    'toolbar.page.Add page',
    'toolbar.page.Duplicate page',
    'toolbar.top.Present',
    'zoom.fit-viewport',
  ],
  video: [
    'panel.status.Play full screen',
    // a video may have a fly-through behind its scenes (video.md, The fly-through)
    'panel.status.fly-through',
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

/**
 * The Export dialog's formats as entries "Export as <format>": Run is the tile's click, which
 * chooses the format. By document kind: video, GIF and HyperFrames where it plays as video,
 * PowerPoint and handouts for a deck, PowerPoint and Word for a design (the test host writes
 * PowerPoint), Remotion for a video document or a deck and Astro and Hugo for a website or app.
 */
const exportIds = (...formats: string[]) =>
  formats.map((format) => (format === 'docx' ? 'dialog.export.docx' : `export.${format}`))
const COMMON_EXPORTS = ['png', 'jpeg', 'pdf', 'html', 'svg', 'gladoffice']
const MOVING_EXPORTS = [...COMMON_EXPORTS, 'video', 'gif', 'hyperframes']
const EXPORTS: Record<'design' | 'deck' | 'site' | 'video', string[]> = {
  design: exportIds(...MOVING_EXPORTS, 'pptx', 'docx'),
  deck: exportIds('pptx', 'handouts', ...MOVING_EXPORTS, 'remotion'),
  site: exportIds(...COMMON_EXPORTS, 'astro', 'hugo'),
  video: exportIds(...MOVING_EXPORTS, 'remotion'),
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
    expect(direct.map((command) => command.id).sort()).toEqual(
      [...RUN_ALL, ...RUN[kind], ...EXPORTS[kind]].sort(),
    )
    for (const command of direct) {
      const element = await search.reveal(command.id)
      expect(
        element?.matches('button, a[href], [role^="menuitem"], input[type="checkbox"]'),
        command.id,
      ).toBe(true)
      pressOutside()
      // an Export entry opens the Export dialog
      ui.dialog = null
      await settle()
    }
  }, 120_000)
})

describe('Save as and export types', () => {
  it('the artboard lists the Export dialog’s formats and showing one opens the dialog on it', async () => {
    const search = await open('design', [], [])
    const commands = await search.commands()
    const pdf = commands.find((command) => command.id === 'export.pdf')!
    expect(pdf).toMatchObject({
      name: 'Export as PDF',
      path: ['File', 'Export design'],
      place: 'panel',
      direct: true,
    })
    expect(commands.find((command) => command.id === 'dialog.export.docx')?.name).toBe(
      'Export as Word',
    )
    expect(ui.dialog).toBeNull()
    // showing PDF opens the dialog with PDF the chosen format, as a click on its tile does
    const tile = await search.reveal('export.pdf')
    expect(ui.dialog).toBe('export')
    expect(tile?.getAttribute('data-export-format')).toBe('pdf')
    await vi.waitFor(() => expect(tile!.classList.contains('selected')).toBe(true))
    expect(ui.exportFormat).toBeNull()
    // another format, with the dialog open
    const gif = await search.reveal('export.gif')
    await vi.waitFor(() => expect(gif!.classList.contains('selected')).toBe(true))
    expect(tile!.classList.contains('selected')).toBe(false)
    // while it is open the tiles are read as drawn controls: no entry twice
    const ids = (await search.commands()).map((command) => command.id)
    expect(new Set(ids).size).toBe(ids.length)
    ui.dialog = null
    await settle()
    closeEditor()
    const site = await (await open('site', [], [])).commands()
    expect(site.find((command) => command.id === 'export.html')).toBeDefined()
    expect(site.find((command) => command.id === 'export.astro')?.name).toBe(
      'Export as Astro project (.zip)',
    )
    expect(site.find((command) => command.id === 'export.video')).toBeUndefined()
  }, 120_000)

  it('Connect a website… is one entry, the File menu’s, though the top bar has its button too', async () => {
    const search = await open('site', [], [])
    const named = [...document.querySelectorAll<HTMLElement>('[data-command]')]
      .map((control) => control.dataset.command!)
      .filter((id) => /connect ?(a web)?site/i.test(id))
    expect(named.sort()).toEqual(['file.connectSite', 'toolbar.top.Connect a website…'])
    // the File menu's rows are the shared search's to list
    expect((await search.commands()).filter((command) => named.includes(command.id))).toEqual([])
  })

  it('the File menu’s rows carry their command ids, so the search finds them', async () => {
    await open('deck', [], [])
    const rows = [
      ...document.querySelectorAll<HTMLElement>(
        '.gladoffice-file-menu-panel > [role="menuitem"], .gladoffice-file-menu-panel > button',
      ),
    ]
    expect(rows.length).toBeGreaterThan(5)
    expect(
      rows.filter((row) => !row.dataset.command).map((row) => row.textContent?.trim()),
      'File menu rows without a data-command',
    ).toEqual([])
    expect(rows.map((row) => row.dataset.command)).toEqual(
      expect.arrayContaining([
        'file.export',
        'file.print',
        'file.resize',
        'file.saveAsTemplate',
        'file-menu.saveAs',
      ]),
    )
  })
})

describe('the commands differ by mode', () => {
  it('Slides lists the show menu, Video the timeline, Website the preview widths', async () => {
    const ids = async (kind: ArtboardDocument['kind']) =>
      (await (await open(kind, [], [])).commands()).map((command) => command.id)
    const deck = await ids('deck')
    // the slide list's PageUp and PageDown: no control, so the keys are the commands
    expect(deck).toContain('shortcut.Previous page')
    expect(deck).toContain('shortcut.Next page')
    expect(deck).toContain('toolbar.top.Slide show options')
    expect(deck).toContain('panel.status.Slide Sorter')
    expect(deck).not.toContain('timeline.play')
    // a design's page strip has no such keys
    expect(await ids('design')).not.toContain('shortcut.Next page')
    const video = await ids('video')
    expect(video).toContain('timeline.play')
    expect(video).not.toContain('toolbar.top.Slide show options')
    const site = await ids('site')
    expect(site).toContain('responsive.page-layout.Make page responsive')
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
      const input = document.querySelector<HTMLInputElement>(
        '.gladoffice-command-search:not([aria-busy]) input',
      )
      if (!input) throw new Error('no search field')
      return input
    })
    field.value = 'add page'
    field.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await vi.waitFor(() =>
      expect(cmd('toolbar.page.Add page')!.hasAttribute('data-spotlight')).toBe(true),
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

it('Insert light field is a command-search row in the Elements panel', async () => {
  const search = await open('deck', [], [])
  editor.activePanel = 'elements'
  await settle()
  const id = 'panel.elements.Insert light field'
  expect(await search.commands()).toContainEqual(
    expect.objectContaining({ id, name: 'Insert light field' }),
  )
  expect((await search.reveal(id))?.hasAttribute('data-insert-lightfield')).toBe(true)
})

it("a closed side panel's controls are listed from its list and showing one opens its panel", async () => {
  const search = await open('deck', [], [])
  editor.activePanel = null
  await settle()
  const commands = await search.commands()
  // nothing was drawn to read them
  expect(document.querySelector('[data-side-panel]')).toBeNull()
  for (const [id, panel] of [
    ['panel.draw.Eraser', 'Draw'],
    ['panel.animate.Rehearse timings', 'Animate'],
    ['panel.icons.Icon set', 'Elements'],
    ['panel.elements.Slide Zoom', 'Elements'],
  ])
    expect(commands, id).toContainEqual(
      expect.objectContaining({ id, place: 'panel', path: [panel] }),
    )
  // another kind's controls and library items are not listed
  expect(commands.map((command) => command.id)).not.toContain('panel.elements.form.text')
  const eraser = await search.reveal('panel.draw.Eraser')
  expect(editor.activePanel).toBe('draw')
  expect(eraser?.closest('[data-side-panel]')).not.toBeNull()
})

it('a panel that loads slowly while another is open is waited for', async () => {
  const search = await open('deck', [], [])
  editor.activePanel = 'draw'
  await settle()
  await search.commands()
  const { elements } = lazyParts
  lazyParts.elements = lazyPart(async () => {
    // longer than a control of a loaded panel is waited for
    await new Promise((done) => setTimeout(done, 2_000))
    return import('./panels/ElementsPanel.svelte')
  })
  try {
    const control = await search.reveal('panel.icons.Icon set')
    expect(control?.closest('[data-side-panel]')).toBeTruthy()
  } finally {
    lazyParts.elements = elements
  }
})

it("pen widths are named by their thickness, and a row's Delete is listed without Run", async () => {
  const search = await open('deck', [], [])
  editor.activePanel = null
  await settle()
  const closed = await search.commands()
  expect(closed.find((command) => command.id === 'panel.comments.Delete comment')).toMatchObject({
    place: 'panel',
  })
  expect(closed.find((command) => command.id === 'panel.draw.width.4')?.name).toBe('Thickness 4 px')
  // drawn: a pen taken up shows its widths by the same name
  editor.activePanel = 'draw'
  await settle()
  cmd('panel.draw.pen.0')!.click()
  await settle()
  const drawn = await search.commands()
  expect(drawn.find((command) => command.id === 'panel.draw.width.4')).toMatchObject({
    name: 'Thickness 4 px',
    direct: true,
  })
  ui.putToolsDown()
})

it('the side panels’ galleries, design items, colours and motion controls are commands, listed closed and read drawn', async () => {
  const search = await open('deck', [text()], [])
  // the host offers design services: the Design tab shows
  const designTab = vi.spyOn(editor, 'hasDesignPanel', 'get').mockReturnValue(true)
  editor.activePanel = null
  await settle()
  const closed = await search.commands()
  designTab.mockRestore()
  for (const [id, name, panel] of [
    ['panel.elements.shape.rect', 'Rectangle', 'Elements'],
    ['panel.text.wordart.2', 'WordArt 3', 'Text'],
    ['panel.design.item.fonts', 'Font pairing', 'Design'],
    ['panel.design.scheme.dark', 'Dark', 'Design'],
    ['panel.design.colour.accent', 'Accent color', 'Design'],
    ['panel.draw.color.Blue', 'Blue', 'Draw'],
    ['panel.animate.policy.always', 'Always animate', 'Animate'],
    ['panel.animate.sequence.paragraph', 'By paragraph', 'Animate'],
  ])
    expect(closed, id).toContainEqual(expect.objectContaining({ id, name, path: [panel] }))
  // a key's context is no part of its English name
  expect(
    closed.find((command) => command.id === 'panel.design.scheme.dark')?.nameEn,
  ).toBeUndefined()
  const rect = await search.reveal('panel.elements.shape.rect')
  expect(editor.activePanel).toBe('elements')
  expect(rect?.getAttribute('data-shape')).toBe('rect')
  // nothing ran: no shape was added
  expect(editor.page.elements).toHaveLength(1)

  // with something selected, the starts a deck offers (not a website's On hover)
  editor.select(['text'])
  await settle()
  const starts = (await search.commands())
    .map((command) => command.id)
    .filter((id) => id.startsWith('panel.animate.trigger.'))
  expect(starts.sort()).toEqual([
    'panel.animate.trigger.auto',
    'panel.animate.trigger.click',
    'panel.animate.trigger.loop',
  ])
  // a print-first template's document offers none (Animate shows "Show effects anyway")
  const printed = source({
    bar: () => document.querySelector<HTMLElement>('.gladoffice-file-row')!,
    toPptx: () => true,
    templateCategory: () => 'menu',
  })
  expect(
    (await printed.commands()).filter((command) => command.id.startsWith('panel.animate.trigger.')),
  ).toEqual([])

  // drawn: the selected text's effect, with its starts and parameters
  editor.activePanel = 'animate'
  await settle()
  const add = await vi.waitFor(() => {
    const entry = document.querySelector<HTMLElement>('[data-pick-effect="rise"]')
    expect(entry).not.toBeNull()
    return entry!
  })
  add.click()
  await settle()
  const drawn = await vi.waitFor(async () => {
    const commands = await search.commands()
    expect(
      commands.find((command) => command.id === 'panel.animate.effect.param.distance'),
    ).toMatchObject({
      name: 'Distance',
    })
    return commands
  })
  // a start is a value chosen in place: shown, never run
  const click = drawn.find((command) => command.id === 'panel.animate.trigger.click')
  expect(click).toMatchObject({ name: 'On click' })
  expect(click?.direct).toBeUndefined()
  expect(drawn.find((command) => command.id === 'panel.animate.effect.Search')).toBeUndefined()
})
