// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The image editor's command search (docs/spec/command-search.md, Acceptance; the adapter is
// src/editor/command-search.ts).
import { fireEvent, waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { EditorContext, Platform } from '@gladoffice/platform'
import { type CommandSearchSource } from '@gladoffice/ui/command-search'
import {
  commandlessControls,
  expectRanksFirst,
  type GuardException,
} from '../../ui/tests/command-guard'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { PACKS } from '../src/packs'
import { libraryPack } from '../src/packs/library'
import { mountEditor as mountTab } from '../src/shell.svelte'
import { mountEditor, stubBrowser } from './harness'

beforeEach(() => {
  stubBrowser()
  Object.assign(HTMLElement.prototype, { showPopover() {}, hidePopover() {}, togglePopover() {} })
})
afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

/** the bare editor with every pack the Image tab has (the library's too), and its adapter */
async function adapter() {
  const mounted = mountEditor({
    packs: [...PACKS, libraryPack(() => {})],
    target: document.body.appendChild(document.createElement('div')),
    openPicture: async () => null,
  })
  const source = await (
    mounted.component as unknown as { search(): Promise<CommandSearchSource> }
  ).search()
  return { ...mounted, source }
}

/** closes what a reveal opened: the open menu, a flyout, the adjustment layer's menu */
async function closeAll(root: HTMLElement) {
  const open = root.querySelector<HTMLElement>('.gladoffice-menubar-button[aria-expanded="true"]')
  if (open) await fireEvent.click(open)
  // a menu button whose click chooses a tool (a rail group, Zoom) does not toggle its menu:
  // Escape closes those (Tool rail; editors.md, View tools)
  for (const opener of root.querySelectorAll<HTMLElement>(
    '[aria-haspopup="menu"][aria-expanded="true"]:not([data-pe-group], [data-view-tool])',
  ))
    await fireEvent.click(opener)
  if (root.querySelector('[data-pe-flyout]'))
    await fireEvent.keyDown(document.body, { key: 'Escape' })
  const zoom = root.querySelector('[data-view-zoom-menu]')
  if (zoom) await fireEvent.keyDown(zoom, { key: 'Escape' })
}

/** the alias file's keys (packages/ui/src/command-search/aliases/image/en.ts), read as text */
const aliases = Object.fromEntries(
  [
    ...readFileSync(
      resolve(process.cwd(), '../ui/src/command-search/aliases/image/en.ts'),
      'utf8',
    ).matchAll(/^\s*'([^']+)':/gm),
  ].map((m) => [m[1]!, '']),
)

/** the commands Run clicks (command-search.md, Run), for the owner's review */
const DIRECT = [
  'image.adjustment.blackAndWhite',
  'image.adjustment.brightnessContrast',
  'image.adjustment.channelMixer',
  'image.adjustment.colorBalance',
  'image.adjustment.curves',
  'image.adjustment.desaturate',
  'image.adjustment.gradientMap',
  'image.adjustment.hslRanges',
  'image.adjustment.hueSaturation',
  'image.adjustment.invertColors',
  'image.adjustment.levels',
  'image.adjustment.photoFilter',
  'image.adjustment.selectiveColor',
  'image.adjustment.temperatureTint',
  'image.adjustment.threshold',
  'image.align.bottom',
  'image.align.hCenter',
  'image.align.left',
  'image.align.right',
  'image.align.top',
  'image.align.vCenter',
  'image.brushSettings',
  'image.colors.reset',
  'image.colors.swap',
  'image.distribute.horizontal',
  'image.distribute.vertical',
  'image.edit.content-aware-fill',
  'image.edit.copy',
  'image.edit.cut',
  'image.edit.paste',
  'image.edit.paste-in-place',
  'image.edit.redo',
  'image.edit.undo',
  'image.filter.addNoise',
  'image.filter.blurBackground',
  'image.filter.colorize',
  'image.filter.comic',
  'image.filter.emboss',
  'image.filter.filmGrain',
  'image.filter.findEdges',
  'image.filter.flare',
  'image.filter.gaussianBlur',
  'image.filter.glitch',
  'image.filter.halation',
  'image.filter.halftone',
  'image.filter.highPass',
  'image.filter.lightLeak',
  'image.filter.liquify',
  'image.filter.looks',
  'image.filter.median',
  'image.filter.motionBlur',
  'image.filter.pencilSketch',
  'image.filter.pixelate',
  'image.filter.rainbow',
  'image.filter.reduceNoise',
  'image.filter.removeScratches',
  'image.filter.replaceSky',
  'image.filter.smartDenoise',
  'image.filter.smoothSkin',
  'image.filter.unsharpMask',
  'image.filter.vignette',
  'image.image.autoColor',
  'image.image.autoEnhance',
  'image.image.autoTone',
  'image.image.blackAndWhite',
  'image.image.brightnessContrast',
  'image.image.canvasSize',
  'image.image.channelMixer',
  'image.image.colorBalance',
  'image.image.curves',
  'image.image.desaturate',
  'image.image.fit-canvas',
  'image.image.flip-horizontal',
  'image.image.flip-vertical',
  'image.image.gradientMap',
  'image.image.hslRanges',
  'image.image.hueSaturation',
  'image.image.imageSize',
  'image.image.invertColors',
  'image.image.levels',
  'image.image.libraryInsert',
  'image.image.photoFilter',
  'image.image.pixel-art',
  'image.image.recognise-text',
  'image.image.remove-background',
  'image.image.reveal-all',
  'image.image.rotate-180',
  'image.image.rotate-angle',
  'image.image.rotate-left',
  'image.image.rotate-right',
  'image.image.selectiveColor',
  'image.image.temperatureTint',
  'image.image.threshold',
  'image.image.upscale',
  'image.layer.rasterize',
  'image.layers.add-picture',
  'image.layers.animation',
  'image.layers.duplicate',
  'image.layers.mask',
  'image.layers.merge-down',
  'image.layers.move-down',
  'image.layers.move-up',
  'image.layers.new',
  'image.layers.style',
  'image.layers.toggle',
  'image.mode.meshWarp',
  'image.select.content-aware-fill',
  'image.select.deselect',
  'image.select.feather',
  'image.select.invert',
  'image.select.reselect',
  'image.select.select-all',
  'image.select.selectSubject',
  'image.tool.blur',
  'image.tool.brush',
  'image.tool.bucket',
  'image.tool.burn',
  'image.tool.contentAwareFill',
  'image.tool.crop',
  'image.tool.dodge',
  'image.tool.eraser',
  'image.tool.gradient',
  'image.tool.hand',
  'image.tool.heal',
  'image.tool.lasso',
  'image.tool.lassoMagnetic',
  'image.tool.lassoPolygon',
  'image.tool.move',
  'image.tool.patch',
  'image.tool.pen',
  'image.tool.pencil',
  'image.tool.picker',
  'image.tool.quickSelect',
  'image.tool.selectColor',
  'image.tool.selectEllipse',
  'image.tool.selectRect',
  'image.tool.shapeArrow',
  'image.tool.shapeEllipse',
  'image.tool.shapeLine',
  'image.tool.shapePolygon',
  'image.tool.shapeRect',
  'image.tool.shapeRounded',
  'image.tool.shapeStar',
  'image.tool.sharpen',
  'image.tool.smudge',
  'image.tool.spotHeal',
  'image.tool.stamp',
  'image.tool.text',
  'image.zoomTool.in',
  'image.zoomTool.out',
  'shortcuts.list',
  'zoom.fit-page',
  'zoom.fit-width',
  'zoom.in',
  'zoom.out',
]

/** buttons that are deliberately no command, each with its reason */
const GUARD_ALLOW: GuardException[] = [
  {
    selector: '.gladoffice-slider-arrow',
    reason: 'the arrow of a slider field, whose value is chosen in place: no command',
  },
  {
    selector: '[data-pe-group][aria-haspopup], [data-view-tool="zoom"]',
    reason: 'a menu button (a rail group of several tools, Zoom): its menu rows are the commands',
  },
  {
    selector: '.pe-eye, .pe-lock, .pe-thumb, .pe-layer-name',
    reason: 'a layer row’s own controls: rows of the Layers list, which have no command each',
  },
  { selector: '[data-pe-history-step]', reason: 'a step of the History list: a row, no command' },
]

describe('command search', () => {
  it('image: every visible button has a command id', async () => {
    // the guard (docs/spec/command-search.md, Acceptance): a button added without an id fails
    const { root } = await adapter()
    await waitFor(() => expect(root.querySelector('[data-command="zoom.in"]')).not.toBeNull(), {
      timeout: 10_000,
    })
    expect(commandlessControls(root, GUARD_ALLOW)).toEqual([])
  }, 60_000)

  it('image: every searchable command can be located in the UI', async () => {
    const { root, source } = await adapter()
    expect(source.editor).toBe('image')
    // the zoom group arrives after the first open
    await waitFor(() => expect(root.querySelector('[data-command="zoom.in"]')).not.toBeNull(), {
      timeout: 10_000,
    })
    const commands = await source.commands()
    // docs/spec/command-search.md, Ranking: a well-known command ranks first for its exact name
    expectRanksFirst(commands, 'Crop', 'image.tool.crop')
    const ids = commands.map((c) => c.id)
    expect(new Set(ids).size, 'ids are unique').toBe(ids.length)
    const places = new Set(commands.map((c) => c.place))
    for (const place of ['menu', 'toolbar', 'shortcut'] as const) expect(places).toContain(place)
    for (const command of commands) {
      expect(command.id, JSON.stringify(command)).toBeTruthy()
      expect(command.name, command.id).toBeTruthy()
      if (command.place !== 'shortcut' && command.place !== 'context')
        expect(command.path.length, command.id).toBeGreaterThan(0)
      // the interface is English: no second, English name
      expect(command.nameEn, command.id).toBeUndefined()
    }
    for (const command of commands.filter((c) => c.place !== 'shortcut' && c.place !== 'context')) {
      const element = await source.reveal(command.id)
      expect(element?.isConnected, command.id).toBe(true)
      expect(element!.matches(`[data-command="${command.id}"]`), command.id).toBe(true)
      await closeAll(root)
    }
    // every alias is a command's
    for (const id of Object.keys(aliases)) expect(ids, id).toContain(id)
  }, 120_000)

  it('image: a control without a findable command fails the search', async () => {
    const { root, source } = await adapter()
    const ids = (await source.commands()).map((c) => c.id)
    const listed = (control: Element) => ids.includes(control.getAttribute('data-command') ?? '')
    // every row of every menu beside File, its submenus' rows included
    for (const menu of ['edit', 'select', 'image', 'filter']) {
      await fireEvent.click(root.querySelector(`[data-pe-${menu}-menu]`)!)
      await waitFor(() =>
        expect(root.querySelector(`[data-pe-menu="${menu}"] [data-command]`)).not.toBeNull(),
      )
      const panel = root.querySelector(`[data-pe-menu="${menu}"]`)!
      for (const sub of panel.querySelectorAll<HTMLElement>(
        '[data-menubar-submenu-row], [aria-haspopup="menu"]',
      )) {
        await fireEvent.pointerEnter(sub)
        await fireEvent.click(sub)
      }
      for (const row of root.querySelectorAll('.gladoffice-menu [role^="menuitem"]'))
        expect(listed(row), row.textContent!).toBe(true)
      await closeAll(root)
    }
    // the rail's tools and colours, the Layers column's buttons, the tools' modes
    for (const control of root.querySelectorAll(
      '.pe-rail [data-command], .pe-colors :is(button, input), .pe-layer-actions > button',
    ))
      expect(listed(control), control.outerHTML).toBe(true)
    // a group's other tools in its flyout
    for (const group of root.querySelectorAll<HTMLElement>('[data-pe-group][aria-haspopup]')) {
      await fireEvent.contextMenu(group)
      await waitFor(() => expect(root.querySelector('[data-pe-flyout-tool]')).not.toBeNull())
      for (const row of root.querySelectorAll('[data-pe-flyout-tool]'))
        expect(listed(row), row.outerHTML).toBe(true)
      await closeAll(root)
    }
  })

  it('image: the commands Run can activate', async () => {
    const { root, source } = await adapter()
    await waitFor(() => expect(root.querySelector('[data-command="zoom.in"]')).not.toBeNull(), {
      timeout: 10_000,
    })
    const direct = (await source.commands()).filter((c) => c.direct)
    expect(direct.map((c) => c.id).sort()).toEqual(DIRECT)
    for (const command of direct) {
      const element = await source.reveal(command.id)
      expect(
        element?.matches('button, [role^="menuitem"], a, input[type="checkbox"]'),
        command.id,
      ).toBe(true)
      await closeAll(root)
    }
  }, 120_000)

  it('image: a menu button is no command; its rows are, and Run chooses one and closes the menu', async () => {
    const { root, source } = await adapter()
    await waitFor(() => expect(root.querySelector('[data-view-tool="zoom"]')).not.toBeNull(), {
      timeout: 10_000,
    })
    const commands = await source.commands()
    const find = (id: string) => commands.find((c) => c.id === id)
    // the rail groups with more tools and Zoom are menu buttons with no command of their own
    for (const opener of root.querySelectorAll(
      '.pe-rail [aria-haspopup="menu"], [data-view-tool="zoom"]',
    )) {
      expect(opener.getAttribute('aria-haspopup'), opener.outerHTML.slice(0, 80)).toBe('menu')
      expect(opener.hasAttribute('data-command')).toBe(false)
    }
    expect(find('image.tool.zoomTool')).toBeUndefined()
    // every tool of a group and Zoom in and out are commands Run chooses
    expect(find('image.tool.selectEllipse')).toMatchObject({
      name: 'Ellipse select',
      path: ['Tools'],
      shortcut: 'M',
      direct: true,
    })
    expect(find('image.zoomTool.out')).toMatchObject({
      name: 'Zoom out',
      path: ['Zoom tool'],
      direct: true,
    })
    const pressed = () =>
      root.querySelector('.pe-rail [aria-pressed="true"]')?.getAttribute('data-pe-tool')
    // Run: the row reveal returns, clicked, chooses the tool and leaves no menu open
    ;((await source.reveal('image.tool.selectEllipse')) as HTMLElement).click()
    await waitFor(() => expect(pressed()).toBe('selectEllipse'))
    expect(root.querySelector('[role="menu"]')).toBeNull()
    expect(root.querySelector('[data-pe-group="marquee"]')!.getAttribute('aria-expanded')).toBe(
      'false',
    )
    // a tool that is not the group's shown one, from another group whose flyout is closed
    ;((await source.reveal('image.tool.lassoPolygon')) as HTMLElement).click()
    await waitFor(() => expect(pressed()).toBe('lassoPolygon'))
    expect(root.querySelector('[role="menu"]')).toBeNull()
    // Zoom out: the Zoom tool in its zoom-out mode, its menu closed
    const zoom = root.querySelector('[data-view-tool="zoom"]')!
    ;((await source.reveal('image.zoomTool.out')) as HTMLElement).click()
    await waitFor(() => expect(zoom.getAttribute('aria-pressed')).toBe('true'))
    expect(zoom.getAttribute('aria-expanded')).toBe('false')
    expect(root.querySelector('[role="menu"]')).toBeNull()
    expect(root.querySelector('[data-view-zoom-mode="out"]')).toBeNull()
  }, 60_000)

  it('image: commands carry their paths, keys and places', async () => {
    const { root, source } = await adapter()
    await waitFor(() => expect(root.querySelector('[data-command="zoom.in"]')).not.toBeNull(), {
      timeout: 10_000,
    })
    const commands = await source.commands()
    const find = (id: string) => commands.find((c) => c.id === id)
    expect(find('image.tool.brush')).toMatchObject({
      name: 'Brush',
      path: ['Tools'],
      shortcut: 'B',
      place: 'toolbar',
    })
    expect(find('image.image.rotate-right')?.path).toEqual(['Image', 'Image rotation'])
    expect(find('image.image.levels')?.path).toEqual(['Image', 'Adjustments'])
    expect(find('image.select.feather')?.path).toEqual(['Select'])
    expect(find('image.adjustment.levels')?.path).toEqual(['Layers', 'New adjustment layer'])
    expect(find('image.layers.new')).toMatchObject({
      path: ['Layers'],
      place: 'toolbar',
      direct: true,
    })
    expect(find('image.colors.foreground')).toMatchObject({ path: ['Tools'] })
    expect(find('image.colors.foreground')?.direct).toBeUndefined()
    expect(find('zoom.out')?.path).toEqual(['View'])
    expect(find('image.layers.new')?.shortcut).toBeTruthy()
    expect(find('image.mode.meshWarp')).toMatchObject({ path: ['Move'], place: 'toolbar' })
    expect(find('image.align.hCenter')).toMatchObject({
      name: 'Align horizontal centers',
      path: ['Move'],
      place: 'toolbar',
    })
    // a key with no control of its own is a shortcut row; a control's key is that control's
    expect(find('image.key.brushSize')).toMatchObject({
      place: 'shortcut',
      shortcut: '[, ]',
      path: [],
    })
    expect(find('image.key.groupLayers')).toMatchObject({ place: 'shortcut' })
    expect(commands.some((c) => c.id === 'image.key.selectAll' || c.id === 'image.key.undo')).toBe(
      false,
    )
    expect(find('image.select.select-all')?.shortcut).toMatch(/A$/)
    expect(find('zoom.fit-page')?.shortcut).toMatch(/0$/)
  })

  it('image: in another language each command has its English name too', async () => {
    const target = document.body.appendChild(document.createElement('div'))
    const { render } = await import('@testing-library/svelte')
    const { PictureDoc } = await import('../src/doc')
    const { default: ImageEditor } = await import('../src/ImageEditor.svelte')
    const { solid } = await import('./harness')
    const { component, container } = render(ImageEditor, {
      props: {
        doc: new PictureDoc(40, 30, solid(40, 30, [255, 255, 255, 255])),
        lang: () => 'de',
        packs: PACKS,
        zoomUpTo: 1,
      },
      target,
    })
    // the German dictionary arrives after the first paint
    await waitFor(() =>
      expect(container.querySelector('.pe-rail')?.getAttribute('aria-label')).not.toBe('Tools'),
    )
    const source = await (
      component as unknown as { search(): Promise<CommandSearchSource> }
    ).search()
    const commands = await source.commands()
    const brush = commands.find((c) => c.id === 'image.tool.brush')!
    expect(brush.nameEn).toBe('Brush')
    expect(brush.name).not.toBe('Brush')
    expect(commands.find((c) => c.id === 'image.image.rotate-right')?.nameEn).toBe(
      'Rotate 90° right',
    )
    expect(commands.find((c) => c.id === 'image.layers.new')?.nameEn).toBe('New layer')
  })

  it('image: Search commands in quick access lists a command and Enter shows it without running it', async () => {
    const container = document.body.appendChild(document.createElement('div'))
    const context = {
      platform: {} as Platform,
      lang: 'en',
      onDirty: vi.fn(),
      onTitle() {},
    } as unknown as EditorContext
    const handle = await mountTab(container, context)
    const button = await waitFor(() => {
      const found = container.querySelector<HTMLButtonElement>('[data-command="quick.search"]')
      expect(found).not.toBeNull()
      return found!
    })
    // the last quick-access button
    expect(
      button.parentElement!.lastElementChild?.matches(
        '[data-command="quick.search"], .gladoffice-quick-access-separator',
      ),
    ).toBe(true)
    await fireEvent.click(button)
    const field = await waitFor(
      () => {
        const found = document.querySelector<HTMLInputElement>(
          '.gladoffice-command-search:not([aria-busy]) .gladoffice-command-search-field',
        )
        expect(found).not.toBeNull()
        return found!
      },
      { timeout: 10_000 },
    )
    await fireEvent.input(field, { target: { value: 'rotate 90 right' } })
    await waitFor(() =>
      expect(document.querySelector('[role="option"]')?.textContent).toMatch(/Rotate 90° right/i),
    )
    await fireEvent.keyDown(field, { key: 'Enter' })
    const row = await waitFor(() => {
      const found = container.querySelector<HTMLElement>(
        '[data-command="image.image.rotate-right"]',
      )
      expect(found).not.toBeNull()
      return found!
    })
    await waitFor(() => expect(document.activeElement).toBe(row))
    // shown, never run: the picture is unchanged
    expect(context.onDirty).not.toHaveBeenCalled()
    handle.dispose()
  })
})
