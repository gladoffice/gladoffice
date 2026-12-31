// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Design panel (docs/spec/editors.md, Design panel), through the mounted editor with
// stand-ins for stylepick's engine and picker data.
import { flushSync, tick } from 'svelte'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { mountEditor, type ArtboardEditorContext } from '../../mount'
import { editor } from '../../store/editorStore.svelte'
import { fakeDesignService } from '../../restyle/test-engine'
import { testPickerService } from '../../stylepicker/test-picker'
import { createText } from '../../utils/factory'
import { DESIGN_ITEMS, type Template, type TextElement } from '../../types'
import { loadLazyParts } from '../lazy-parts'
import { ui } from '../uiState.svelte'
import { pickColour, wellColour } from '../../../tests/color'

// the dialogs and panels load when first shown; the app's idle preload fetches them early
beforeAll(() => loadLazyParts())

beforeAll(() => {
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
  dispose?.()
  dispose = undefined
  document.body.replaceChildren()
})

/** fonts and measuring stay out of jsdom */
const quiet = { loadFonts: async () => {}, measurer: async () => undefined }

async function open(context: Partial<ArtboardEditorContext> = {}) {
  const host = document.body.appendChild(document.createElement('div'))
  const handle = await mountEditor(host, {
    lang: 'en',
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    exportFile: vi.fn(),
    ...context,
  } as unknown as ArtboardEditorContext)
  dispose = () => handle.dispose()
  if (editor.designService) editor.setDesignService(editor.designService, quiet)
  flushSync()
  const button = (name: string, root: ParentNode = document.body) =>
    [...root.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) =>
        b.getAttribute('aria-label') === name || b.title === name || b.textContent?.trim() === name,
    )
  /** the Design panel, open */
  const panel = async () => {
    editor.activePanel = 'design'
    await settle()
    return host.querySelector<HTMLElement>('[data-design-panel]')!
  }
  return { host, button, panel }
}

const settle = async () => {
  for (let i = 0; i < 5; i++) {
    await tick()
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
  flushSync()
}

const both = () => ({ design: fakeDesignService(), stylePicker: testPickerService() })

/** the open item's option buttons */
const optionButtons = (item: HTMLElement) => [
  ...item.querySelectorAll<HTMLButtonElement>('[data-design-option]'),
]

/** a page with ink text on white, in the stand-in scheme's light colours */
function inkOnWhite() {
  editor.doc.pages[0]!.background = '#ffffff'
  editor.addElements([
    createText({
      id: 'ink',
      text: 'Hello',
      color: '#111111',
      x: 40,
      y: 40,
      width: 200,
      height: 40,
    }),
  ])
}
const inkColour = () => (editor.doc.pages[0]!.elements[0] as TextElement).color

describe('Design panel', () => {
  it('the Design panel is hidden without a design service or picker data', async () => {
    const { button } = await open({ design: fakeDesignService() })
    expect(button('Templates')).toBeTruthy()
    expect(button('Design')).toBeUndefined()
    dispose!()
    const again = await open({ stylePicker: testPickerService() })
    expect(again.button('Design')).toBeUndefined()
    dispose!()
    const withBoth = await open(both())
    expect(withBoth.button('Design')).toBeTruthy()
    expect(withBoth.button('Style')).toBeUndefined()
  })

  it('the Design panel lists the eight items with their current options', async () => {
    const { panel } = await open(both())
    const view = await panel()
    const items = [...view.querySelectorAll<HTMLElement>('[data-design-item]')]
    expect(items.map((i) => i.dataset.designItem)).toEqual([
      ...DESIGN_ITEMS,
      // Import DESIGN.md… sits under the item list when the host can import one
      // (docs/spec/stylepick.md 8.1, Importing a DESIGN.md as a theme)
      'designmd',
      'scheme',
      'shades',
      'layout',
    ])
    // nothing chosen: the template's own
    expect(items[1]!.querySelector('[data-option]')!.textContent).toBe('As designed')
    await editor.applyDesign({ fonts: 'fonts-b' })
    await settle()
    expect(items[1]!.querySelector('[data-option]')!.textContent).toBe('fonts B')
    expect(items[0]!.querySelector('[data-option]')!.textContent).toBe('As designed')
    // no style, picker, favourites or picture toggle
    expect(view.querySelector('[data-change-style], [data-favourite-style]')).toBeNull()
    expect(view.textContent).not.toMatch(/Also change pictures/)
  })

  it('an option applies just its item in one undo step', async () => {
    const { host, panel } = await open(both())
    editor.addElements([createText({ id: 'title', text: 'Hello', fontFamily: 'Orig' })])
    await panel()
    const fonts = host.querySelector<HTMLElement>('[data-design-item="fonts"]')!
    fonts.querySelector('button')!.click()
    await settle()
    const before = editor.doc
    const history = editor.past.length
    optionButtons(fonts)[2]!.click()
    await settle()
    expect(editor.doc.design?.items).toEqual({ fonts: 'fonts-c' })
    expect(editor.doc.pages[0]!.elements[0]).toMatchObject({ fontFamily: 'fonts-c' })
    expect(editor.past.length).toBe(history + 1)
    // the chosen one is marked and stays where it was
    expect(optionButtons(fonts)[2]!.getAttribute('aria-pressed')).toBe('true')
    // a second item keeps the first
    const colour = host.querySelector<HTMLElement>('[data-design-item="colour"]')!
    colour.querySelector('button')!.click()
    await settle()
    optionButtons(colour)[0]!.click()
    await settle()
    expect(editor.doc.design?.items).toEqual({ fonts: 'fonts-c', colour: 'colour-a' })
    editor.undo()
    editor.undo()
    expect(editor.doc).toBe(before)
  })

  it('options come current first and show more on demand', async () => {
    const { host, panel } = await open(both())
    await editor.applyDesign({ lines: 'lines-e' })
    await panel()
    const lines = host.querySelector<HTMLElement>('[data-design-item="lines"]')!
    lines.querySelector('button')!.click()
    await settle()
    const first = optionButtons(lines)
    expect(first).toHaveLength(24)
    expect(first[0]!.dataset.designOption).toBe('lines-e')
    expect(first[0]!.getAttribute('aria-pressed')).toBe('true')
    lines.querySelector<HTMLButtonElement>('[data-show-more]')!.click()
    await settle()
    expect(optionButtons(lines)).toHaveLength(30)
    expect(lines.querySelector('[data-show-more]')).toBeNull()
  })

  it('change layout opens the template library', async () => {
    const { host, panel } = await open(both())
    await panel()
    host.querySelector<HTMLButtonElement>('[data-change-layout]')!.click()
    flushSync()
    expect(ui.templateLibrary).toEqual({})
    ui.templateLibrary = null
  })
})

describe("Back to the template's design", () => {
  const poster = () =>
    ({
      id: 't1',
      name: 'Poster',
      category: 'poster',
      width: 800,
      height: 1000,
      tags: [],
      palette: [],
      pages: [
        {
          id: 'p',
          background: '#fdf6e3',
          elements: [
            createText({ id: 'x', role: 'title', text: 'Sample', fontFamily: 'Template Serif' }),
          ],
        },
      ],
    }) as unknown as Template

  it("back to the template's design re-applies the source template keeping content in one undo step", async () => {
    // opening loads the template at once; going back waits until released
    let release = () => {}
    let hold = Promise.resolve()
    const load = vi.fn(async () => (await hold, poster()))
    const { panel } = await open({
      template: 't1',
      templates: { index: [], loadCategory: async () => [], load },
      ...both(),
    })
    expect(editor.doc.template).toBe('t1')
    // the user's own words, then a font pairing
    const id = editor.doc.pages[0]!.elements[0]!.id
    editor.updateElements([id], { text: 'Jazz night' } as Partial<TextElement>)
    await editor.applyDesign({ fonts: 'fonts-b' })
    const view = await panel()
    const changed = editor.doc
    const history = editor.past.length
    const back = view.querySelector<HTMLButtonElement>('[data-back-to-template]')!
    expect(back.getAttribute('aria-disabled')).toBeNull()
    expect(back.getAttribute('aria-busy')).toBeNull()
    hold = new Promise<void>((resolve) => (release = resolve))
    const calls = load.mock.calls.length
    back.click()
    // busy while the template loads: the shared busy cursor (docs/spec/shell.md)
    await vi.waitFor(() => expect(load.mock.calls.length).toBeGreaterThan(calls))
    await settle()
    expect(back.getAttribute('aria-busy')).toBe('true')
    expect(back.getAttribute('aria-disabled')).toBe('true')
    release()
    await vi.waitFor(() => expect(editor.doc.design).toBeUndefined())
    await settle()
    expect(back.getAttribute('aria-busy')).toBeNull()
    // the content stays; the look is the template's again
    const text = editor.doc.pages[0]!.elements.find((el) => el.type === 'text') as TextElement
    expect(text).toMatchObject({ text: 'Jazz night', fontFamily: 'Template Serif' })
    expect(editor.doc.pages[0]!.background).toBe('#fdf6e3')
    expect(editor.doc.template).toBe('t1')
    expect(load).toHaveBeenLastCalledWith('t1', 'en')
    expect(editor.past.length).toBe(history + 1)
    editor.undo()
    expect(editor.doc).toBe(changed)
  })

  it("back to the template's design is disabled without a source template", async () => {
    const { panel } = await open({ blank: { width: 500, height: 500 }, ...both() })
    editor.addElements([createText({ id: 'one', text: 'One' })])
    await editor.applyDesign({ fonts: 'fonts-a' })
    const view = await panel()
    const history = editor.past.length
    const back = view.querySelector<HTMLButtonElement>('[data-back-to-template]')!
    expect(back.getAttribute('aria-disabled')).toBe('true')
    expect(back.title).toMatch(/not made from a template/)
    back.click()
    await settle()
    expect(editor.doc.design?.items).toEqual({ fonts: 'fonts-a' })
    expect(editor.past.length).toBe(history)
  })

  it('previewing dark shows the dark colours without changing the document', async () => {
    const { host, panel } = await open(both())
    inkOnWhite()
    await panel()
    await settle()
    const before = editor.doc
    const history = editor.past.length
    const dark = host.querySelector<HTMLButtonElement>('[data-scheme="dark"]')!
    expect(dark.getAttribute('aria-pressed')).toBe('false')
    dark.click()
    await settle()
    expect(editor.schemePreview).toBe('dark')
    expect(dark.getAttribute('aria-pressed')).toBe('true')
    expect((editor.displayPage.elements[0] as TextElement).color).toBe('#eeeeee')
    expect(editor.displayPage.background).toBe('#101418')
    expect(editor.doc).toBe(before)
    expect(editor.past.length).toBe(history)
    // the swatches show the previewed set
    expect(wellColour(host.querySelector('[data-scheme-role="text"]')!)).toBe('#eeeeee')
    host.querySelector<HTMLButtonElement>('[data-scheme="light"]')!.click()
    await settle()
    expect(editor.schemePreview).toBeNull()
  })

  it('a swatch edited while previewing dark changes only the dark set in one undo step', async () => {
    const { host, panel } = await open(both())
    inkOnWhite()
    await panel()
    await settle()
    host.querySelector<HTMLButtonElement>('[data-scheme="dark"]')!.click()
    await settle()
    const history = editor.past.length
    await pickColour(host.querySelector('[data-scheme-role="text"]')!, 'Yellow')
    await settle()
    expect(editor.doc.colorScheme?.dark.text).toBe('#ffff00')
    expect(editor.doc.colorScheme?.light.text).toBe('#111111')
    expect(inkColour()).toBe('#111111')
    expect((editor.displayPage.elements[0] as TextElement).color).toBe('#ffff00')
    expect(editor.past.length).toBe(history + 1)
    editor.undo()
    expect(editor.doc.colorScheme).toBeUndefined()
  })

  it('use these colors rewrites the document in one undo step', async () => {
    const { host, panel } = await open(both())
    inkOnWhite()
    await panel()
    await settle()
    expect(host.querySelector('[data-use-scheme]')).toBeNull()
    host.querySelector<HTMLButtonElement>('[data-scheme="dark"]')!.click()
    await settle()
    const history = editor.past.length
    host.querySelector<HTMLButtonElement>('[data-use-scheme]')!.click()
    await settle()
    expect(inkColour()).toBe('#eeeeee')
    expect(editor.doc.pages[0]!.background).toBe('#101418')
    expect(editor.doc.colorScheme?.shown).toBe('dark')
    expect(editor.schemePreview).toBeNull()
    expect(editor.past.length).toBe(history + 1)
    editor.undo()
    expect(inkColour()).toBe('#111111')
  })
})

describe('Import DESIGN.md in the Design panel', () => {
  it("the import's result line joins its parts the way the language does", async () => {
    // "colors, fonts" in English; Chinese and Arabic separate a list with their own marks
    const md = [
      '# Acme — design system',
      '```css',
      ":root { --color-text: #10203A; --font-heading: 'inter'; }",
      '```',
    ].join('\n')
    const line = async (lang: string) => {
      const { panel } = await open({ ...both(), lang })
      const view = await panel()
      const input = view.querySelector<HTMLInputElement>('[data-designmd-file]')!
      Object.defineProperty(input, 'files', {
        value: [new File([md], 'DESIGN.md', { type: 'text/markdown' })],
      })
      input.dispatchEvent(new Event('change', { bubbles: true }))
      await settle()
      const text = view.querySelector('[data-designmd-result]')?.textContent
      dispose!()
      dispose = undefined
      return text
    }
    expect(await line('en')).toBe('Applied Acme: colors, fonts')
    expect(await line('zh')).toBe('已应用Acme：颜色、字体')
    expect(await line('ar')).toBe('تم تطبيق Acme: الألوان والخطوط')
  })
})

describe('A brand kit in the Design panel', () => {
  it("Use a logo gives the design the logo's colours", async () => {
    const { panel } = await open(both())
    editor.setDesignService(fakeDesignService(), {
      loadFonts: async () => {},
      measurer: async () => undefined,
      pixels: async () => ({ w: 1, h: 1, data: new Uint8Array([200, 30, 40, 255]) }),
    })
    editor.addElements([createText({ id: 'b', role: 'brand', text: 'Old Name' })])
    const view = await panel()
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (
      this: HTMLInputElement,
    ) {
      Object.defineProperty(this, 'files', {
        value: [new File(['x'], 'logo.png', { type: 'image/png' })],
      })
      this.onchange?.(new Event('change'))
    })
    view.querySelector<HTMLButtonElement>('[data-use-logo]')!.click()
    click.mockRestore()
    await vi.waitFor(() =>
      expect(view.querySelector('[data-designmd-result]')?.textContent).toBe(
        'The design has the logo’s colors. Logos placed: 1.',
      ),
    )
    expect(editor.doc.pages[0]!.elements[0]).toMatchObject({ type: 'image', role: 'logo' })
    flushSync()
    expect(view.querySelector('[data-design-item="colour"] [data-option]')!.textContent).toBe(
      'From the logo',
    )
  })
})
