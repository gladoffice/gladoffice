// SPDX-License-Identifier: Apache-2.0
// SVG Vector's command search adapter (docs/spec/command-search.md, The index and the adapters).
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fireEvent } from '@testing-library/svelte'
import { flushSync, tick } from 'svelte'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  commandlessControls,
  expectRanksFirst,
  type GuardException,
} from '../../../packages/ui/tests/command-guard'
import { bone, makeProject, rect } from './bones/testing'
import { source } from './command-search'
import { loadLazyParts } from './lazy-parts'
import { mountApp, stubCanvasLayout } from './hooks/test/app-testing'

// jsdom's canvas writes no WebP; a browser that does is offered the Animated WebP tab
const webp = vi.hoisted(() => ({ ok: true }))
vi.mock('@gladoffice/artboard/export/video/webp-probe', () => ({
  canEncodeWebpFrames: async () => webp.ok,
}))

/** the alias file's keys (packages/ui/src/command-search/aliases/svg/en.ts), read as text */
const aliasKeys = () =>
  [
    ...readFileSync(
      // vitest runs in apps/svg
      resolve(process.cwd(), '../../packages/ui/src/command-search/aliases/svg/en.ts'),
      'utf8',
    ).matchAll(/^ {2}'([^']+)':/gm),
  ].map((match) => match[1]!)
/** the search's code loads on first use: give it time under a loaded machine */
const LOAD = { timeout: 15_000 }

/** the editor in Animate mode with three rectangles selected, its zoom group loaded */
async function mount() {
  const app = mountApp(
    [rect('a', { x: 10, y: 10 }), rect('b', { x: 100, y: 100 }), rect('c', { x: 200, y: 50 })],
    'animate',
  )
  app.editor.selection.select(['a', 'b', 'c'])
  flushSync()
  const header = app.view.container.querySelector<HTMLElement>('.menu-bar')!
  await vi.waitFor(() => {
    if (!app.view.container.querySelector('[data-command="zoom.in"]')) throw new Error('no zoom')
  }, LOAD)
  return { ...app, header, search: source(app.editor, header) }
}

// Properties' Effects section (Shadow's toggle) is a lazy part
beforeAll(() => loadLazyParts())
beforeEach(stubCanvasLayout)
afterEach(() => {
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

/** buttons that are deliberately no command, each with its reason */
const GUARD_ALLOW: GuardException[] = [
  {
    selector: '[data-view-tool="zoom"]',
    reason: 'a menu button: its menu’s Zoom in and Zoom out are the commands',
  },
  {
    selector: '.layer-name, .layer-toggle',
    reason: 'a layer row’s own controls (name, hide, lock): rows of the Layers list, one per layer',
  },
]

describe('command search', () => {
  it('svg: every visible button has a command id', async () => {
    // the guard (docs/spec/command-search.md, Acceptance): a button added without an id fails,
    // on every tab of the side panel (Properties, Layers, Bones, Swatches)
    const { view, editor } = await mount()
    // a skeleton and a swatch, so the Bones and the Swatches tabs are there to be read
    editor.document.replaceProject(
      {
        ...makeProject({
          bones: [bone('root', null, 0, 0, 0, 40), bone('arm', 'root', 40, 0, 0, 30)],
          nodes: [rect('a', { x: 10, y: 10 }, 'root')],
        }),
        swatches: [{ id: 'brand', color: '#ff0000' }],
      },
      true,
    )
    flushSync()
    expect(commandlessControls(view.container, GUARD_ALLOW), 'the default tab').toEqual([])
    const tabs = [...view.container.querySelectorAll<HTMLElement>('.panel-tabs [role="tab"]')]
    expect(tabs.length).toBe(4)
    for (const tab of tabs) {
      await fireEvent.click(tab)
      flushSync()
      expect(commandlessControls(view.container, GUARD_ALLOW), tab.textContent ?? '').toEqual([])
    }
  })

  it('svg: every searchable command can be located in the UI', async () => {
    const { search, view } = await mount()
    const commands = await search.commands()
    // docs/spec/command-search.md, Ranking: a well-known command ranks first for its exact name
    expectRanksFirst(commands, 'Snap', 'svg.view.snap')
    const ids = commands.map((command) => command.id)
    expect(new Set(ids).size).toBe(ids.length)
    // the menus, the tools, the inspector, the transport, the zoom controls and key-only rows
    for (const id of ['svg.edit.undo', 'svg.edit.union', 'svg.view.snap', 'svg.tool.pen'])
      expect(ids).toContain(id)
    for (const id of ['svg.panel.layers', 'svg.align.left', 'svg.timeline.play', 'zoom.in'])
      expect(ids).toContain(id)
    expect(commands.find((command) => command.id === 'svg.key.nudge')?.place).toBe('shortcut')
    // the File menu's rows are the shared code's, never the adapter's
    expect(ids.filter((id) => id.startsWith('svg.file.'))).toEqual([])
    for (const command of commands) {
      expect(command.id, command.name).toBeTruthy()
      expect(command.name, command.id).toBeTruthy()
      if (command.place !== 'shortcut' && command.place !== 'context')
        expect(command.path.length, command.id).toBeGreaterThan(0)
    }
    for (const command of commands) {
      if (command.place === 'shortcut' || command.place === 'context') continue
      const element = await search.reveal(command.id)
      flushSync()
      expect(element?.isConnected, command.id).toBe(true)
      expect(element!.getAttribute('data-command'), command.id).toBe(command.id)
    }
    // every control of the places the adapter reads carries an id it lists (a new one fails here)
    const root = view.container
    for (const selector of [
      '.toolbar button',
      '.panel-tab',
      '.arrange-buttons > button[data-command]',
      '.transport-buttons > button',
      '.gladoffice-menu [role^="menuitem"]',
    ])
      for (const control of root.querySelectorAll(selector))
        expect(ids, control.outerHTML.slice(0, 80)).toContain(control.getAttribute('data-command'))
    // every alias is a command id (the library button needs the shell's picker, the Swatches
    // tab a document with swatches: neither is in this mount)
    const conditional = ['svg.library', 'svg.panel.swatches']
    expect(aliasKeys().filter((key) => !ids.includes(key) && !conditional.includes(key))).toEqual(
      [],
    )
  })

  it('svg: the commands Run can activate', async () => {
    const { search } = await mount()
    const commands = await search.commands()
    const direct = commands.filter((command) => command.direct)
    // for the owner's review (docs/spec/command-search.md, Run): Edit › Delete, which removes
    // without asking, and the zoom slider and percentage, which pick a value, are left out
    expect(direct.map((command) => command.id).sort()).toEqual([
      'shortcuts.list',
      'svg.align.bottom',
      'svg.align.centerX',
      'svg.align.centerY',
      'svg.align.left',
      'svg.align.right',
      'svg.align.top',
      'svg.distribute.horizontal',
      'svg.distribute.vertical',
      'svg.edit.bringForward',
      'svg.edit.bringToFront',
      'svg.edit.convertToPath',
      'svg.edit.copy',
      'svg.edit.cut',
      'svg.edit.duplicate',
      'svg.edit.exclude',
      'svg.edit.group',
      'svg.edit.intersect',
      'svg.edit.makeClip',
      'svg.edit.makeMask',
      'svg.edit.paste',
      'svg.edit.redo',
      'svg.edit.releaseClip',
      'svg.edit.releaseMask',
      'svg.edit.reversePath',
      'svg.edit.selectAll',
      'svg.edit.sendBackward',
      'svg.edit.sendToBack',
      'svg.edit.simplifyPath',
      'svg.edit.subtract',
      'svg.edit.traceImage',
      'svg.edit.undo',
      'svg.edit.ungroup',
      'svg.edit.union',
      'svg.export',
      // the Export dialog's tabs: Run chooses the tab (command-search.md, Save as and export types)
      'svg.export.animated-svg',
      'svg.export.apng',
      'svg.export.dotlottie',
      'svg.export.frames',
      'svg.export.gif',
      'svg.export.lottie',
      'svg.export.mp4',
      'svg.export.optimized-svg',
      'svg.export.pdf',
      'svg.export.png',
      'svg.export.static-svg',
      'svg.export.webm',
      'svg.export.webp',
      'svg.inspector.toggle',
      'svg.keyframe.fillColor',
      'svg.keyframe.opacity',
      'svg.keyframe.rotation',
      'svg.keyframe.scaleX',
      'svg.keyframe.scaleY',
      'svg.keyframe.x',
      'svg.keyframe.y',
      'svg.mode.animate',
      'svg.mode.code',
      'svg.mode.design',
      'svg.panel.bones',
      'svg.panel.layers',
      'svg.panel.properties',
      'svg.shadow.toggle',
      'svg.stroke.toggle',
      'svg.timeline.autoKey',
      'svg.timeline.curves',
      'svg.timeline.loop',
      'svg.timeline.play',
      'svg.timeline.start',
      'svg.tool.bone',
      'svg.tool.ellipse',
      'svg.tool.hand',
      'svg.tool.line',
      'svg.tool.node',
      'svg.tool.pen',
      'svg.tool.rect',
      'svg.tool.select',
      'svg.tool.text',
      'svg.view.animateMode',
      'svg.view.codeMode',
      'svg.view.designMode',
      'svg.view.motionPaths',
      'svg.view.onionSkin',
      'svg.view.recordScript',
      'svg.view.runScriptPreview',
      'svg.view.showBones',
      'svg.view.snap',
      'svg.zoomTool.in',
      'svg.zoomTool.out',
      'zoom.fit-page',
      'zoom.fit-width',
      'zoom.in',
      'zoom.out',
    ])
    // Run clicks what reveal returns: the control itself
    for (const command of direct) {
      const element = await search.reveal(command.id)
      flushSync()
      expect(
        element?.matches('button, a[href], [role^="menuitem"], [role="tab"]'),
        command.id,
      ).toBe(true)
    }
  })

  it('Zoom is a menu button, no command; Run on Zoom out chooses the Zoom tool zooming out and closes its menu', async () => {
    const { search, editor, view } = await mount()
    const zoom = await vi.waitFor(() => {
      const found = view.container.querySelector('[data-view-tool="zoom"]')
      if (!found) throw new Error('no Zoom')
      return found
    }, LOAD)
    expect(zoom.getAttribute('aria-haspopup')).toBe('menu')
    expect(zoom.hasAttribute('data-command')).toBe(false)
    const commands = await search.commands()
    expect(commands.find((command) => command.id === 'svg.tool.zoom')).toBeUndefined()
    expect(commands.find((command) => command.id === 'svg.key.zoomTool')).toBeUndefined()
    expect(commands.find((command) => command.id === 'svg.zoomTool.out')).toMatchObject({
      name: 'Zoom out',
      path: ['Zoom tool'],
      direct: true,
    })
    // reveal opens the menu as ArrowDown on Zoom does, which moves no selected shape
    const before = editor.document.project
    const row = (await search.reveal('svg.zoomTool.out')) as HTMLElement
    expect(row.closest('[role="menu"]')).not.toBeNull()
    expect(editor.document.project).toBe(before)
    row.click()
    flushSync()
    expect(editor.tool.active).toBe('zoom')
    expect(editor.tool.zoomOut).toBe(true)
    expect(zoom.getAttribute('aria-expanded')).toBe('false')
    expect(view.container.querySelector('[role="menu"]')).toBeNull()
  })

  it('reveal opens the menu that holds a row, and runs nothing', async () => {
    const { search, editor, view } = await mount()
    const before = editor.document.project
    // the popover reads the commands first: reveal goes by where each was found
    await search.commands()
    const row = await search.reveal('svg.edit.delete')
    expect(row?.closest('.gladoffice-menu')).not.toBeNull()
    expect(view.getByRole('button', { name: 'Edit' }).getAttribute('aria-expanded')).toBe('true')
    // a drawn control is shown where it is: the Layers tab, not switched to
    const layers = await search.reveal('svg.panel.layers')
    expect(layers?.getAttribute('role')).toBe('tab')
    expect(layers?.getAttribute('aria-selected')).toBe('false')
    expect(editor.document.project).toBe(before)
    expect(editor.selection.selectedIds).toEqual(['a', 'b', 'c'])
  })

  it('"optimized" finds the Export dialog\'s Optimized SVG tab: showing it opens the dialog on that tab', async () => {
    const { search, editor } = await mount()
    const commands = await search.commands()
    expectRanksFirst(commands, 'optimized', 'svg.export.optimized-svg')
    // a video tab is disabled as the tab is: these rectangles have no animation
    expect(commands.find((command) => command.id === 'svg.export.mp4')?.disabled).toBe(true)
    const tab = await search.reveal('svg.export.optimized-svg')
    expect(tab?.getAttribute('role')).toBe('tab')
    expect(tab?.getAttribute('aria-selected')).toBe('true')
    // open, the tabs are drawn controls: no entry is listed twice
    const open = (await search.commands()).map((command) => command.id)
    expect(open.filter((id) => id === 'svg.export.optimized-svg')).toHaveLength(1)
    expect(editor.view.exportFormat).toBeNull()
  })

  it('a browser that writes no WebP frames has no Animated WebP command', async () => {
    webp.ok = false
    try {
      const { search } = await mount()
      const ids = (await search.commands()).map((command) => command.id)
      expect(ids).toContain('svg.export.apng')
      expect(ids).not.toContain('svg.export.webp')
    } finally {
      webp.ok = true
    }
  })

  it('with the Export dialog open from File › Export…, a search lists each tab once, and the dialog opens on its default tab even when a search left a tab unread', async () => {
    const { search, editor, view } = await mount()
    // a tab no dialog has read yet
    editor.view.exportFormat = 'optimized-svg'
    view.container.querySelector<HTMLButtonElement>('.gladoffice-file-menu-trigger')!.click()
    flushSync()
    view.container.querySelector<HTMLElement>('[data-command="svg.file.export"]')!.click()
    // Animate mode opens on Animated SVG (svg-editor.md, Export)
    const selected = await vi.waitFor(() => {
      const tab = document.querySelector('.export-dialog-tabs [aria-selected="true"]')
      if (!tab) throw new Error('no dialog')
      return tab
    }, LOAD)
    expect(selected.getAttribute('data-command')).toBe('svg.export.animated-svg')
    const ids = (await search.commands()).map((command) => command.id)
    for (const id of ids.filter((id) => id.startsWith('svg.export.')))
      expect(
        ids.filter((other) => other === id),
        id,
      ).toHaveLength(1)
    expect(ids).toContain('svg.export.optimized-svg')
  })

  it('the Align buttons are listed while a selection shows them', async () => {
    const { search, editor } = await mount()
    const align = (await search.commands()).find((command) => command.id === 'svg.align.left')
    expect(align?.path).toEqual(['Inspector', 'Align & distribute'])
    editor.selection.select([])
    flushSync()
    const ids = (await search.commands()).map((command) => command.id)
    expect(ids).not.toContain('svg.align.left')
  })

  it('quick access opens the search, Enter reveals the row and runs nothing', async () => {
    const { editor, view } = await mount()
    const before = editor.document.project
    view.container.querySelector<HTMLButtonElement>('[data-command="quick.search"]')!.click()
    const field = await vi.waitFor(() => {
      const found = document.querySelector<HTMLInputElement>(
        '.gladoffice-command-search:not([aria-busy]) .gladoffice-command-search-field',
      )
      if (!found) throw new Error('no search field')
      return found
    }, LOAD)
    await fireEvent.input(field, { target: { value: 'Ungroup' } })
    await tick()
    const first = await vi.waitFor(() => {
      const option = document.querySelector('.gladoffice-command-search-list [role="option"]')
      if (!option?.textContent?.includes('Ungroup')) throw new Error('no Ungroup row')
      return option
    }, LOAD)
    expect(first.textContent).toContain('Edit')
    await fireEvent.keyDown(field, { key: 'Enter' })
    const row = await vi.waitFor(() => {
      const found = document.querySelector<HTMLElement>('[data-command="svg.edit.ungroup"]')
      if (!found) throw new Error('not revealed')
      return found
    }, LOAD)
    expect(row.isConnected).toBe(true)
    expect(editor.document.project).toBe(before)
  })
})
