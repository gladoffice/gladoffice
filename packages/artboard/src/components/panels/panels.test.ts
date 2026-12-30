// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Design editor panels the parity audit found without a test: Text, Layers and the
// status bar, driven through the mounted editor.
import type { Platform } from '@gladoffice/platform'
import { flushSync, tick } from 'svelte'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { readGlad } from '../../export/glad-package'
import { mountEditor, type ArtboardEditorContext } from '../../mount'
import { editor } from '../../store/editorStore.svelte'
import type { TextElement } from '../../types'
import { createDocument, createImage, createShape, createText } from '../../utils/factory'
import { insertElements } from '../actions'
import { ui } from '../uiState.svelte'
import { openCanvasMenu } from '../canvas/contextMenu'
import { loadLazyParts } from '../lazy-parts'

// the dialogs and panels load when first shown; the app's idle preload fetches them early
beforeAll(() => loadLazyParts(), 120_000)

// jsdom cannot decode images; an upload becomes this data URL.
vi.mock('../../export/images', async (original) => ({
  ...(await original<object>()),
  importImageFile: async () => ({ src: 'data:image/png;base64,iVBORw0KGgo=', aspect: 1.5 }),
}))

// a long action's paint before its work (docs/spec/editors.md, Design, Exports): each wait
// for a painted frame is a step, and the frame comes in a later task
const painted = vi.hoisted(() => ({ steps: [] as string[] }))
vi.mock('@gladoffice/platform/yield-to-main', async (original) => ({
  ...(await original<object>()),
  nextPaint: () => {
    painted.steps.push('paint')
    return new Promise<void>((resolve) => setTimeout(resolve, 0))
  },
}))

// jsdom draws no pictures: a page picture export records the fonts it was given, and what
// the Export button showed when the page was drawn.
const rasterized = vi.hoisted(() => ({ on: false, fonts: [] as unknown[], shown: [] as string[] }))
vi.mock('../../export/rasterize', async (original) => {
  const real = await original<typeof import('../../export/rasterize')>()
  return {
    ...real,
    rasterizePage: (...args: Parameters<typeof real.rasterizePage>) => {
      if (!rasterized.on) return real.rasterizePage(...args)
      const button = document.querySelector('dialog button[aria-busy]')
      rasterized.shown.push(
        `${button?.textContent?.trim()} busy=${button?.getAttribute('aria-busy')}`,
      )
      painted.steps.push('draw')
      rasterized.fonts.push(args[3]?.fonts)
      return Promise.resolve(new Blob(['png'], { type: 'image/png' }))
    },
  }
})

// Design → Word: the converter is the real one elsewhere; here, what was asked of it and when
const word = vi.hoisted(() => ({ steps: [] as string[] }))
vi.mock('../../export/docx', () => ({
  exportDocx: async () => {
    word.steps.push('docx')
    return new Blob(['docx'])
  },
}))
vi.mock('../../fonts/loader', async (original) => {
  const real = await original<typeof import('../../fonts/loader')>()
  return {
    ...real,
    ensureDocumentFonts: (doc: Parameters<typeof real.ensureDocumentFonts>[0]) => {
      word.steps.push('fonts')
      return real.ensureDocumentFonts(doc)
    },
  }
})

beforeAll(() => {
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: Object.assign(new Set<FontFace>(), { ready: Promise.resolve() }),
  })
  globalThis.IntersectionObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never
  Element.prototype.scrollIntoView = () => {}
  Element.prototype.scrollTo = () => {}
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  })) as never
})

let dispose: (() => void) | undefined
afterEach(() => {
  rasterized.on = false
  rasterized.fonts.length = 0
  rasterized.shown.length = 0
  painted.steps.length = 0
  exportFile = undefined
  stored.clear()
  dispose?.()
  dispose = undefined
  document.body.replaceChildren()
})

const stored = new Map<string, unknown>()

let exportFile: ReturnType<typeof vi.fn> | undefined

async function open(overrides: Partial<ArtboardEditorContext> = {}) {
  const host = document.body.appendChild(document.createElement('div'))
  const context = {
    ...(exportFile ? { exportFile } : {}),
    platform: {
      settings: {
        get: async (key: string, fallback: unknown) =>
          stored.has(key) ? stored.get(key) : fallback,
        set: async (key: string, value: unknown) => void stored.set(key, value),
      },
    },
    lang: 'en',
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    request: vi.fn(),
    ...overrides,
  } as unknown as ArtboardEditorContext & { platform: Platform }
  const handle = await mountEditor(host, context)
  dispose = () => handle.dispose()
  flushSync()
  const button = (name: string | RegExp) =>
    [...document.body.querySelectorAll<HTMLButtonElement>('button')].find((b) => {
      const label = b.getAttribute('aria-label') ?? b.title ?? ''
      const text = b.textContent?.trim() ?? ''
      return typeof name === 'string'
        ? label === name || text === name
        : name.test(label) || name.test(text)
    })
  return { host, button, handle }
}

const elements = () => editor.doc.pages[editor.pageIndex]!.elements

describe('design panels', () => {
  it('the Text panel adds a heading, ready to type', async () => {
    const { button } = await open()
    button('Text')!.click()
    flushSync()
    button(/^Add a heading/)!.click()
    flushSync()
    const added = elements().at(-1)!
    expect(added.type).toBe('text')
    expect(editor.selection).toEqual([added.id])
  })

  it('a new text takes a colour that reads on a dark page', async () => {
    const { button } = await open()
    if (!button(/^Add a heading/)) button('Text')!.click()
    flushSync()
    const added = () => {
      button(/^Add a heading/)!.click()
      flushSync()
      editor.stopTextEdit()
      return elements().at(-1) as TextElement
    }
    expect(added().color).toBe('#1f232d')
    editor.setPageBackground('#2a1c1c')
    expect(added().color).toBe('#ffffff')
    // the site's own text colour, so the text follows a switch of light and dark
    const roles = {
      ground: '#2a1c1c',
      text: '#f5e9dc',
      primary: '#d98e4a',
      surface: '#3a2828',
      muted: '#b9a79a',
      accent: '#d98e4a',
      accent2: '#b0603a',
      line: '#5a4444',
    }
    editor.loadDoc({
      ...editor.doc,
      colorScheme: { light: roles, dark: roles },
    })
    flushSync()
    expect(added().color).toBe('#f5e9dc')
  })

  it("the Text panel's sizes in a video are 96, 144 and 192 px at a 1080 px short side", async () => {
    const { button } = await open({
      blank: { width: 1080, height: 1920, kind: 'video' },
    } as Partial<ArtboardEditorContext>)
    // the Text panel (a test before may have left it open)
    if (!button(/^Add a heading/)) button('Text')!.click()
    flushSync()
    const sizeOf = (name: RegExp) => {
      button(name)!.click()
      flushSync()
      editor.stopTextEdit()
      const added = elements().at(-1)!
      return added.type === 'text' ? added.fontSize : 0
    }
    expect([
      sizeOf(/^Add a little body text/),
      sizeOf(/^Add a subheading/),
      sizeOf(/^Add a heading/),
    ]).toEqual([96, 144, 192])
  })

  it("a video heading or subheading preset's box is at least 0.8 of the frame width (1080×1920 and 1920×1080)", async () => {
    for (const [width, height] of [
      [1080, 1920],
      [1920, 1080],
    ] as const) {
      dispose?.()
      document.body.replaceChildren()
      const { button } = await open({
        blank: { width, height, kind: 'video' },
      } as Partial<ArtboardEditorContext>)
      if (!button(/^Add a heading/)) button('Text')!.click()
      flushSync()
      const boxes = [/^Add a heading/, /^Add a subheading/, /^Playfair Display \+ Inter/].flatMap(
        (name) => {
          const before = elements().length
          button(name)!.click()
          flushSync()
          editor.stopTextEdit()
          return elements().slice(before)
        },
      )
      expect(boxes).toHaveLength(4)
      for (const box of boxes) {
        expect(box.width).toBeGreaterThanOrEqual(0.8 * width)
        expect(box.x).toBeGreaterThanOrEqual(0)
        expect(box.x + box.width).toBeLessThanOrEqual(width)
      }
    }
  })

  it('the Layers panel lists elements and hides and locks them', async () => {
    const { button, host } = await open()
    editor.addElements([
      createText({ id: 'one', text: 'One' }),
      createText({ id: 'two', text: 'Two' }),
    ])
    // a row's buttons act on that row (with nothing else selected)
    editor.clearSelection()
    button('Layers')!.click()
    flushSync()
    expect(host.textContent).toContain('One')
    expect(host.textContent).toContain('Two')
    button('Hide')!.click()
    flushSync()
    expect(elements().filter((el) => el.hidden)).toHaveLength(1)
    button('Lock')!.click()
    flushSync()
    expect(elements().filter((el) => el.locked)).toHaveLength(1)
  })

  it('the status bar shows the page and zooms', async () => {
    const { button, host } = await open()
    expect(host.textContent).toContain('Page 1 / 1')
    const before = editor.zoom
    button('Zoom in')!.click()
    flushSync()
    expect(editor.zoom).toBeCloseTo(Math.min(5, before * 1.2))
    button('Zoom out')!.click()
    flushSync()
    expect(editor.zoom).toBeCloseTo(before)
  })

  it('preview preset tooltips and pages follow a live language switch', async () => {
    const { host, handle } = await open({
      lang: 'fr',
      blank: { width: 1440, height: 900, kind: 'site' },
    })
    editor.loadDoc({ ...createDocument({ width: 1440, height: 900 }), kind: 'site' })
    flushSync()
    await vi.waitFor(() =>
      expect(host.querySelector('[data-width="tablet"]')?.getAttribute('title')).toBe(
        'Tablette : 768 × 1024 px',
      ),
    )
    expect(host.textContent).toContain('Page 1 / 1')
    await handle.setLang('de')
    await vi.waitFor(() => {
      expect(host.textContent).toContain('Seite 1 / 1')
      expect(host.querySelector('[data-width="tablet"]')!.getAttribute('title')).toBe(
        'Tablet: 768 × 1024 px',
      )
    })
  })

  it('website template categories follow the interface language', async () => {
    const { host, button } = await open({
      lang: 'fr',
      templates: {
        index: [
          ...Array.from({ length: 1000 }, (_, i) => ({ id: `site-${i}`, category: 'website' })),
          { id: 'app', category: 'mobile-app' },
        ],
        categoryLabel: (id) => (id === 'website' ? 'Website' : 'Mobile App'),
        loadCategory: async () => [],
        load: async () => {
          throw new Error('No template selected')
        },
      },
    })
    editor.loadDoc({ ...createDocument({ width: 1440, height: 900 }), kind: 'site' })
    flushSync()
    button('Modèles')!.click()
    flushSync()
    await tick()
    // the template library over the editor (docs/spec/editors/design.md)
    await vi.waitFor(() => {
      const library = host.querySelector('[data-template-library]')
      expect(library?.textContent).toContain('Site web')
      expect(library?.textContent).toContain('Appli mobile')
    })
  })

  it('editor dialogs are named modal dialogs that take focus and give it back', async () => {
    const { button } = await open()
    const opener = button('Resize')!
    opener.focus()
    opener.click()
    flushSync()
    await tick()
    const dialog = document.body.querySelector<HTMLDialogElement>('dialog')!
    expect(dialog.open).toBe(true)
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    const name = document.getElementById(dialog.getAttribute('aria-labelledby')!)
    expect(name?.textContent).toBe('Resize design')
    expect(dialog.contains(document.activeElement)).toBe(true)
    // browsers turn Escape in a modal dialog into its cancel event
    dialog.dispatchEvent(new Event('cancel', { cancelable: true }))
    flushSync()
    await tick()
    expect(document.body.querySelector('dialog')).toBeNull()
    expect(document.activeElement).toBe(opener)
  })

  it('the image toolbar flips the selected image', async () => {
    const { button } = await open()
    editor.addElements([createImage({ id: 'pic', src: 'data:image/png;base64,iVBORw0KGgo=' })])
    editor.select(['pic'])
    flushSync()
    button('Flip horizontally')!.click()
    flushSync()
    expect(elements().find((el) => el.id === 'pic')).toMatchObject({ flipH: true })
  })

  it('text effects turn a shadow and a highlight on', async () => {
    const { button } = await open()
    editor.addElements([createText({ id: 'title', text: 'Title' })])
    editor.select(['title'])
    flushSync()
    button(/^Effects/)!.click()
    flushSync()
    const toggle = (name: string) =>
      document.body.querySelector<HTMLElement>(`[role="switch"][aria-label="${name}"]`)!
    toggle('Shadow').click()
    flushSync()
    toggle('Highlight').click()
    flushSync()
    const title = elements().find((el) => el.id === 'title') as {
      shadow?: unknown
      backgroundColor?: string
    }
    expect(title.shadow).toBeTruthy()
    expect(title.backgroundColor).toBeTruthy()
  })

  it('the colour picker sets the page background from a hex value', async () => {
    const { button } = await open()
    editor.clearSelection()
    flushSync()
    button('Page background color')!.click()
    flushSync()
    const hex = [...document.body.querySelectorAll<HTMLInputElement>('input')].find((input) =>
      input.value.startsWith('#'),
    )!
    hex.value = '#ff0066'
    hex.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    expect(editor.page.background).toBe('#ff0066')
  })

  it('the font picker searches the self-hosted families and applies one', async () => {
    const { button } = await open()
    editor.addElements([createText({ id: 'title', text: 'Title' })])
    editor.select(['title'])
    flushSync()
    button('Font family')!.click()
    flushSync()
    const search = document.body.querySelector<HTMLInputElement>('input[placeholder^="Search"]')!
    // the virtual list's box is as tall as all matching rows
    const listHeight = () =>
      Number.parseFloat(
        document.getElementById(search.getAttribute('aria-controls')!)!.style.height,
      )
    const all = listHeight()
    search.value = 'noto serif'
    search.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    expect(listHeight()).toBeLessThan(all)
    expect(listHeight()).toBeGreaterThan(0)
    const first = [...document.body.querySelectorAll<HTMLElement>('[role="option"]')].find((o) =>
      /noto serif/i.test(o.textContent ?? ''),
    )!
    first.click()
    flushSync()
    const family = (elements().find((el) => el.id === 'title') as { fontFamily?: string })
      .fontFamily
    expect(family?.toLowerCase()).toContain('noto serif')
  })

  it('uploads are kept by the host between sessions and insert on click', async () => {
    const { button, host } = await open()
    button('Uploads')!.click()
    flushSync()
    const input = host.querySelector<HTMLInputElement>('[aria-label="Uploads"] input[type="file"]')!
    Object.defineProperty(input, 'files', {
      configurable: true,
      value: [new File([new Uint8Array([1])], 'photo.png', { type: 'image/png' })],
    })
    // Svelte delegates change events to the root, so the event must bubble
    input.dispatchEvent(new Event('change', { bubbles: true }))
    await vi.waitFor(() => expect((stored.get('artboard.uploads') as unknown[])?.length).toBe(1))
    dispose?.()
    document.body.replaceChildren()
    // a new session reads the library back
    const next = await open()
    // the panel choice outlives the session; open it only if it is closed
    if (!next.host.querySelector('[aria-label="Uploads"]')) next.button('Uploads')!.click()
    flushSync()
    await vi.waitFor(() =>
      expect(
        next.host.querySelector('[aria-label="Uploads"] [role="button"][draggable="true"]'),
      ).not.toBeNull(),
    )
    next.host
      .querySelector<HTMLElement>('[aria-label="Uploads"] [role="button"][draggable="true"]')!
      .click()
    flushSync()
    expect(elements().at(-1)).toMatchObject({
      type: 'image',
      src: 'data:image/png;base64,iVBORw0KGgo=',
    })
  })

  it('the canvas menu acts on the element under the pointer, and crops an image', async () => {
    await open()
    editor.addElements([
      createText({ id: 'back', text: 'Back' }),
      createImage({ id: 'front', src: 'data:image/png;base64,iVBORw0KGgo=' }),
    ])
    editor.clearSelection()
    openCanvasMenu(10, 10, 'back')
    flushSync()
    const item = (name: string) =>
      [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((el) =>
        el.textContent?.trim().startsWith(name),
      )!
    item('Bring to front').click()
    flushSync()
    expect(elements().at(-1)!.id).toBe('back')
    openCanvasMenu(10, 10, 'front')
    flushSync()
    item('Crop image').click()
    flushSync()
    expect(editor.croppingId).toBe('front')
  })

  it('the shape menu follows PowerPoint, and set as default shape styles the shapes inserted after it', async () => {
    await open()
    editor.addElements([
      createShape({ id: 'red', fill: '#ff0000', stroke: '#00ff00', strokeWidth: 4 }),
    ])
    openCanvasMenu(10, 10, 'red')
    flushSync()
    const labels = () =>
      [...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')].map(
        (el) => el.textContent?.trim() ?? '',
      )
    const at = (name: string) => labels().findIndex((l) => l.startsWith(name))
    expect(at('Change shape')).toBeLessThan(at('Edit points'))
    expect(at('Edit points')).toBeLessThan(at('Bring to front'))
    expect(at('Bring to front')).toBeLessThan(at('Save as image…'))
    expect(at('Save as image…')).toBeLessThan(at('Set as default shape'))
    expect(at('Set as default shape')).toBeLessThan(at('Size and position…'))
    expect(at('Size and position…')).toBeLessThan(at('Format…'))
    expect(at('Format…')).toBeLessThan(at('Flip horizontally'))
    expect(at('Flip horizontally')).toBeLessThan(at('New comment'))
    expect(at('Delete')).toBe(labels().length - 1)
    ;[...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')]
      .find((el) => el.textContent?.trim().startsWith('Set as default shape'))!
      .click()
    flushSync()
    insertElements([createShape({ id: 'next' })])
    expect(elements().find((e) => e.id === 'next')).toMatchObject({
      fill: '#ff0000',
      stroke: '#00ff00',
      strokeWidth: 4,
    })
    // Edit Points from the menu
    openCanvasMenu(10, 10, 'red')
    flushSync()
    ;[...document.body.querySelectorAll<HTMLElement>('[role="menuitem"]')]
      .find((el) => el.textContent?.trim().startsWith('Edit points'))!
      .click()
    flushSync()
    expect(editor.pointsId).toBe('red')
    expect(document.body.querySelectorAll('[data-edit-points] [data-point]').length).toBe(4)
    editor.stopEditPoints()
  })

  it('exports go to the host to save, and a closed save dialog keeps the export open', async () => {
    exportFile = vi.fn(async () => false)
    const { button } = await open()
    ui.dialog = 'export'
    flushSync()
    const dialog = () => document.body.querySelector('dialog')
    ;[...dialog()!.querySelectorAll<HTMLButtonElement>('button')]
      .find((b) => b.title === 'Export as Project file')!
      .click()
    flushSync()
    const exportButton = () =>
      [...dialog()!.querySelectorAll<HTMLButtonElement>('button')].find(
        (b) => b.textContent?.trim() === 'Export',
      )!
    exportButton().click()
    await vi.waitFor(() => expect(exportFile).toHaveBeenCalledTimes(1))
    const [file] = exportFile.mock.calls[0]! as [
      { name: string; mimeType: string; bytes: Uint8Array },
    ]
    expect(file.name).toMatch(/\.glad$/)
    expect((await readGlad(file.bytes)).pages.length).toBeGreaterThan(0)
    // the user closed the save dialog: nothing was exported, the dialog stays
    await tick()
    expect(ui.dialog).toBe('export')
    exportFile.mockResolvedValue(true)
    exportButton().click()
    await vi.waitFor(() => expect(ui.dialog).toBeNull())
    void button
  })

  it('Export › Project file of a deck with macros says they are not saved', async () => {
    await open()
    ui.dialog = 'export'
    flushSync()
    const dialog = () => document.body.querySelector('dialog')!
    const note = () => dialog().querySelector('[data-export-macros]')?.textContent?.trim()
    ;[...dialog().querySelectorAll<HTMLButtonElement>('button')]
      .find((b) => b.title === 'Export as Project file')!
      .click()
    flushSync()
    // a deck without macros says nothing
    expect(note()).toBeUndefined()
    // a deck opened from a .pptm with a VBA project (docs/spec/conversions.md, 11)
    ui.macros = true
    flushSync()
    expect(note()).toBe('Macros are not saved in this format.')
    ui.macros = false
  })

  it('a failed export shows its error in the dialog', async () => {
    exportFile = vi.fn(async () => {
      throw new Error('The disk is full.')
    })
    await open()
    ui.dialog = 'export'
    flushSync()
    const dialog = () => document.body.querySelector('dialog')!
    const pick = (title: string) =>
      [...dialog().querySelectorAll<HTMLButtonElement>('button')]
        .find((b) => b.title === title)!
        .click()
    pick('Export as Project file')
    flushSync()
    ;[...dialog().querySelectorAll<HTMLButtonElement>('button')]
      .find((b) => b.textContent?.trim() === 'Export')!
      .click()
    const alert = () => dialog().querySelector('[role="alert"]')
    await vi.waitFor(() =>
      expect(alert()?.textContent).toContain('Export failed: The disk is full.'),
    )
    // the dialog stays for another try; another format starts afresh
    expect(ui.dialog).toBe('export')
    pick('Export as PNG')
    flushSync()
    expect(alert()).toBeNull()
  })

  it.each(['site', 'app', 'design', 'deck'] as const)(
    'the HTML format choice uses kind defaults and exports the remembered choice: %s',
    async (kind) => {
      exportFile = vi.fn(async () => false)
      await open({ blank: { width: 800, height: 600, kind } })
      editor.loadDoc({ ...createDocument({ width: 800, height: 600 }), kind })
      editor.addElements([createText({ text: 'A complete exported page', fontFamily: 'Arial' })])
      ui.dialog = 'export'
      flushSync()
      const dialog = () => document.body.querySelector('dialog')!
      const pick = (label: string) =>
        [...dialog().querySelectorAll<HTMLButtonElement>('button')].find(
          (b) => b.title === label || b.textContent?.trim() === label,
        )!
      pick('Export as HTML').click()
      flushSync()
      const folder = kind === 'site' || kind === 'app'
      await vi.waitFor(() =>
        expect(
          pick(folder ? 'Website folder (.zip)' : 'Single HTML file').getAttribute('aria-pressed'),
        ).toBe('true'),
      )
      pick('Export').click()
      // the first export loads the HTML exporter on demand: seconds on a busy machine
      await vi.waitFor(() => expect(exportFile).toHaveBeenCalledTimes(1), { timeout: 15_000 })
      expect(exportFile.mock.calls[0]![0]).toMatchObject({
        name: expect.stringMatching(folder ? /\.zip$/ : /\.html$/),
        mimeType: folder ? 'application/zip' : 'text/html',
      })
      const first = exportFile.mock.calls[0]![0] as { bytes: Uint8Array }
      const html = folder
        ? new TextDecoder().decode(
            (await import('fflate')).unzipSync(first.bytes)[
              kind === 'app' ? 'screen-1-page-1.html' : 'index.html'
            ]!,
          )
        : new TextDecoder().decode(first.bytes)
      expect(html).toContain('A complete exported page')
      await tick()
      pick(folder ? 'Single HTML file' : 'Website folder (.zip)').click()
      flushSync()
      await vi.waitFor(() =>
        expect(stored.get('gladoffice-html-format')).toBe(folder ? 'single' : 'folder'),
      )
      dispose?.()
      dispose = undefined
      document.body.replaceChildren()
      await open({ blank: { width: 800, height: 600, kind } })
      ui.dialog = 'export'
      flushSync()
      pick('Export as HTML').click()
      flushSync()
      await vi.waitFor(() =>
        expect(
          pick(folder ? 'Single HTML file' : 'Website folder (.zip)').getAttribute('aria-pressed'),
        ).toBe('true'),
      )
      pick('Export').click()
      await vi.waitFor(() => expect(exportFile).toHaveBeenCalledTimes(2))
      expect(exportFile.mock.calls[1]![0]).toMatchObject({
        name: expect.stringMatching(folder ? /\.html$/ : /\.zip$/),
        mimeType: folder ? 'text/html' : 'application/zip',
      })
    },
  )

  it('the pages of one picture export share their fonts', async () => {
    exportFile = vi.fn(async () => true)
    rasterized.on = true
    await open()
    editor.addPage()
    editor.addPage()
    ui.dialog = 'export'
    flushSync()
    const dialog = () => document.body.querySelector('dialog')!
    const buttons = () => [...dialog().querySelectorAll<HTMLButtonElement>('button')]
    buttons()
      .find((b) => b.title === 'Export as PNG')!
      .click()
    flushSync()
    buttons()
      .find((b) => b.textContent?.trim() === 'All (3)')!
      .click()
    flushSync()
    buttons()
      .find((b) => b.textContent?.trim() === 'Export')!
      .click()
    // every page in one ZIP (docs/spec/conversions.md, All pages as one ZIP)
    await vi.waitFor(() => expect(exportFile).toHaveBeenCalledTimes(1), { timeout: 3000 })
    expect((exportFile.mock.calls[0]![0] as { name: string }).name).toMatch(/-png\.zip$/)
    expect(rasterized.fonts).toHaveLength(3)
    expect(rasterized.fonts[0]).toBeTypeOf('function')
    expect(new Set(rasterized.fonts).size).toBe(1)
  })

  it('Export design paints Exporting… before the page is drawn', async () => {
    exportFile = vi.fn(async () => true)
    rasterized.on = true
    await open()
    ui.dialog = 'export'
    flushSync()
    const dialog = () => document.body.querySelector('dialog')!
    const buttons = () => [...dialog().querySelectorAll<HTMLButtonElement>('button')]
    buttons()
      .find((b) => b.title === 'Export as PNG')!
      .click()
    flushSync()
    painted.steps.length = 0
    buttons()
      .find((b) => b.textContent?.trim() === 'Export')!
      .click()
    await vi.waitFor(() => expect(exportFile).toHaveBeenCalledTimes(1), { timeout: 3000 })
    expect(painted.steps).toEqual(['paint', 'draw'])
    expect(rasterized.shown).toEqual(['Exporting… busy=true'])
    // and the button is free again once the file is out
    expect(ui.dialog).toBeNull()
  })

  it("Export design paints each page's progress before that page is drawn", async () => {
    exportFile = vi.fn(async () => true)
    rasterized.on = true
    await open()
    editor.addPage()
    editor.addPage()
    ui.dialog = 'export'
    flushSync()
    const dialog = () => document.body.querySelector('dialog')!
    const buttons = () => [...dialog().querySelectorAll<HTMLButtonElement>('button')]
    buttons()
      .find((b) => b.title === 'Export as PNG')!
      .click()
    flushSync()
    buttons()
      .find((b) => b.textContent?.trim() === 'All (3)')!
      .click()
    flushSync()
    painted.steps.length = 0
    buttons()
      .find((b) => b.textContent?.trim() === 'Export')!
      .click()
    await vi.waitFor(() => expect(exportFile).toHaveBeenCalledTimes(1), { timeout: 3000 })
    expect(painted.steps).toEqual(['paint', 'paint', 'draw', 'paint', 'draw', 'paint', 'draw'])
    expect(rasterized.shown).toEqual([
      'Exporting page 1/3… busy=true',
      'Exporting page 2/3… busy=true',
      'Exporting page 3/3… busy=true',
    ])
  })

  it('Design exports Word from the Export dialog after loading its fonts', async () => {
    exportFile = vi.fn(async () => true)
    await open()
    word.steps.length = 0
    ui.dialog = 'export'
    flushSync()
    // the Export dialog is a native modal <dialog> (docs/spec/quality.md, Modal dialogs)
    const dialog = () => document.body.querySelector('dialog')!
    const buttons = () => [...dialog().querySelectorAll<HTMLButtonElement>('button')]
    buttons()
      .find((b) => b.title === 'Export as Word')!
      .click()
    flushSync()
    buttons()
      .find((b) => b.textContent?.trim() === 'Export')!
      .click()
    await vi.waitFor(() => expect(exportFile).toHaveBeenCalledTimes(1), { timeout: 3000 })
    expect((exportFile.mock.calls[0]![0] as { name: string }).name).toMatch(/\.docx$/)
    expect(word.steps).toEqual(['fonts', 'docx'])
  })
})
