// SPDX-License-Identifier: Apache-2.0
// the page setup dialogs load on first open; the app preloads them while idle, as this does
import './helpers/lazy-parts'
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount, type Component, type ComponentProps } from 'svelte'
import { Editor, type JSONContent } from '@tiptap/core'
import { NodeSelection } from '@tiptap/pm/state'
import { shapeWrapOf } from '@gladoffice/docs-core/editor/floating-z-order'
import { CellSelection } from '@tiptap/pm/tables'
import { LANGS } from '@gladoffice/i18n'
import type { SectionSettings } from '@gladoffice/docx-engine'
import { editorExtensions, textboxSubExtensions } from '@gladoffice/docs-core/editor/extensions'
import { setActiveSubEditor } from '@gladoffice/docs-core/editor/active-editor'
import { translate } from '@gladoffice/docs-core/i18n/locale'
import {
  THEME_PRESETS,
  THEME_FONT_PRESETS,
  THEME_COLOR_PRESETS,
} from '../src/renderer/design-ribbon-model'
import {
  MARGIN_PRESETS,
  PAPER_SIZES,
  LAST_CUSTOM_MARGINS_KEY,
} from '../src/renderer/layout-ribbon-model'
import { setMeasurementUnit } from '../src/renderer/units'
import Design from '../src/web-svelte/Design.svelte'
import Layout from '../src/web-svelte/Layout.svelte'
import Palette from '../src/web-svelte/RibbonColorPalette.svelte'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'
import { pickMoreColor } from './helpers/more-colors'
import { pickOption } from './helpers/select'
vi.mock('react', () => {
  throw new Error('Svelte Design and Layout must not load React')
})
const disposers: (() => void | Promise<void>)[] = []
afterEach(async () => {
  setActiveSubEditor(null)
  for (const dispose of disposers.splice(0).reverse()) await dispose()
  setMeasurementUnit(null)
  localStorage.removeItem(LAST_CUSTOM_MARGINS_KEY)
  vi.restoreAllMocks()
  document.body.replaceChildren()
})
const section: SectionSettings = {
  pageWidth: 12240,
  pageHeight: 15840,
  orientation: 'portrait',
  marginTop: 1440,
  marginRight: 1440,
  marginBottom: 1440,
  marginLeft: 1440,
  pageBorder: false,
  columns: 1,
}
function makeEditor(content?: JSONContent, sub = false) {
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: sub ? textboxSubExtensions : editorExtensions,
    editorProps: { handleScrollToSelection: () => true },
    content: content ?? {
      type: 'doc',
      content: ['First', 'Second'].map((text) => ({
        type: 'docParagraph',
        content: [{ type: 'text', text }],
      })),
    },
  })
  editor.commands.setTextSelection(2)
  disposers.push(() => {
    if (!editor.isDestroyed) editor.destroy()
  })
  return editor
}
function render<P extends object>(component: Component<P>, initial: NoInfer<P>) {
  const target = document.body.appendChild(document.createElement('div'))
  const props = createComponentProps(initial)
  const instance = flushSync(() => mount(component, { target, props }))
  disposers.push(() => unmount(instance))
  return { target, props }
}
function base(editor = makeEditor()) {
  return {
    editor,
    hasDoc: true,
    dropdown: null as string | null,
    setDropdown: vi.fn(),
    lang: 'en' as const,
    section: { ...section },
    onSection: vi.fn(),
  }
}
function design(editor?: Editor) {
  const view = render(Design, {
    ...base(editor),
    pageColor: null,
    onPageColor: vi.fn(),
    watermark: null,
    onWatermark: vi.fn(),
    themeFonts: null,
    onThemeFonts: vi.fn(),
    onThemeColors: vi.fn(),
    onTheme: vi.fn(),
  } as ComponentProps<typeof Design>)
  flushSync(() => {
    view.props.setDropdown = (update: (previous: string | null) => string | null) => {
      view.props.dropdown = update(view.props.dropdown)
    }
  })
  return view
}
function layout(editor?: Editor) {
  const view = render(Layout, {
    ...base(editor),
    activeSection: null,
    onInsertSectionBreak: vi.fn(),
    onPaperSizeAll: vi.fn(),
    mirrorMargins: false,
    onMirrorMargins: vi.fn(),
  } as ComponentProps<typeof Layout>)
  flushSync(() => {
    view.props.setDropdown = (update: (previous: string | null) => string | null) => {
      view.props.dropdown = update(view.props.dropdown)
    }
  })
  return view
}
function click(element: HTMLElement) {
  flushSync(() => element.click())
}
function menu(target: HTMLElement, name: string) {
  click(target.querySelector(`[data-page-menu="${name}"]`)!)
}
function choices(target: HTMLElement) {
  return [...target.querySelectorAll<HTMLButtonElement>('.layout-menu > button')]
}
function choose(target: HTMLElement, text: string) {
  click(choices(target).find((button) => button.textContent?.trim() === text)!)
}
function input(target: HTMLElement, label: string) {
  return target.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!
}
function type(field: HTMLInputElement, text: string) {
  flushSync(() => {
    field.focus()
    field.value = text
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
function blur(field: HTMLInputElement) {
  flushSync(() => field.blur())
}
function key(target: EventTarget, value: string) {
  flushSync(() =>
    target.dispatchEvent(
      new KeyboardEvent('keydown', { key: value, bubbles: true, cancelable: true }),
    ),
  )
}

it('Svelte Design retains every theme, font, palette and page-background option', async () => {
  const view = design()
  for (const [index, preset] of THEME_PRESETS.entries()) {
    menu(view.target, 'theme')
    // the four themes and Import DESIGN.md… last (docs/spec/stylepick.md 8.1)
    expect(choices(view.target)).toHaveLength(5)
    expect(view.target.querySelectorAll('.theme-accent-dot')).toHaveLength(16)
    click(choices(view.target)[index])
    expect(view.props.onTheme).toHaveBeenLastCalledWith(preset.fonts, preset.colors)
  }
  for (const [index, preset] of THEME_FONT_PRESETS.entries()) {
    menu(view.target, 'themefonts')
    click(choices(view.target)[index])
    expect(view.props.onThemeFonts).toHaveBeenLastCalledWith(preset.fonts)
  }
  flushSync(() => {
    view.props.themeFonts = THEME_FONT_PRESETS[2].fonts
  })
  menu(view.target, 'themefonts')
  expect(choices(view.target)[2].classList.contains('active')).toBe(true)
  menu(view.target, 'themefonts')
  for (const [index, preset] of THEME_COLOR_PRESETS.entries()) {
    menu(view.target, 'themecolors')
    click(choices(view.target)[index])
    expect(view.props.onThemeColors).toHaveBeenLastCalledWith(preset.colors)
  }
  menu(view.target, 'watermark')
  expect(choices(view.target)).toHaveLength(6)
  click(choices(view.target)[0])
  expect(view.props.onWatermark).toHaveBeenLastCalledWith('CONFIDENTIAL')
  menu(view.target, 'watermark')
  click(choices(view.target).at(-1)!)
  expect(view.props.onWatermark).toHaveBeenLastCalledWith(null)
  for (const border of [true, false]) {
    menu(view.target, 'pgborders')
    click(choices(view.target)[border ? 0 : 1])
    expect(view.props.onSection).toHaveBeenLastCalledWith({ ...section, pageBorder: border })
  }
  menu(view.target, 'pagecolor')
  expect(view.target.querySelectorAll('.gcp-swatch')).toHaveLength(70)
  click(view.target.querySelector('.gcp-standard-row .gcp-swatch')!)
  expect(view.props.onPageColor).toHaveBeenLastCalledWith('C00000')
  menu(view.target, 'pagecolor')
  click(view.target.querySelector('.gcp-auto')!)
  expect(view.props.onPageColor).toHaveBeenLastCalledWith(null)
  menu(view.target, 'pagecolor')
  await pickMoreColor(view.target, '#123abc')
  expect(view.props.onPageColor).toHaveBeenLastCalledWith('123ABC')
})

it('Svelte Design custom watermark preserves drafts and restores launcher focus', async () => {
  const view = design()
  menu(view.target, 'watermark')
  choose(view.target, translate('en', 'ribbonWatermarkCustom'))
  await Promise.resolve()
  flushSync()
  const field = view.target.querySelector<HTMLInputElement>('[role="dialog"] input')!
  expect(document.activeElement).toBe(field)
  type(field, '  Draft  ')
  flushSync(() => {
    view.props.lang = 'fr'
  })
  expect(field.value).toBe('  Draft  ')
  expect(document.activeElement).toBe(field)
  key(field, 'Enter')
  expect(view.props.onWatermark).toHaveBeenCalledExactlyOnceWith('Draft')
  await Promise.resolve()
  flushSync()
  expect(document.activeElement).toBe(view.target.querySelector('[data-page-menu="watermark"]'))
  menu(view.target, 'watermark')
  choose(view.target, translate('fr', 'ribbonWatermarkCustom'))
  key(view.target.querySelector('[role="dialog"] input')!, 'Escape')
  expect(view.props.onWatermark).toHaveBeenCalledOnce()
})

it('Svelte page palette preserves selected swatches, arrow focus and live labels', () => {
  const view = render(Palette, {
    current: '4472c4',
    noneLabel: 'Automatic',
    onPick: vi.fn(),
    lang: 'en',
    canEdit: true,
  } as ComponentProps<typeof Palette>)
  const selected = view.target.querySelector<HTMLButtonElement>('.gcp-swatch[tabindex="0"]')!
  expect(selected.getAttribute('data-pos')).toBe('4-3')
  selected.focus()
  key(selected, 'ArrowRight')
  const next = view.target.querySelector<HTMLButtonElement>('[data-pos="4-4"]')!
  expect(document.activeElement).toBe(next)
  for (const lang of LANGS) {
    flushSync(() => {
      view.props.lang = lang
    })
    expect(document.activeElement).toBe(next)
    expect(next.getAttribute('aria-label')).toBe(
      translate(lang, 'ribbonThemeColorShadeTip', { r: 4, c: 5 }),
    )
  }
  flushSync(() => {
    view.props.lang = 'ar'
  })
  key(next, 'ArrowRight')
  expect(document.activeElement).toBe(selected)
  key(selected, 'ArrowLeft')
  expect(document.activeElement).toBe(next)
  click(next)
  expect(view.props.onPick).toHaveBeenCalledWith('2E75B6')
  flushSync(() => {
    view.props.canEdit = false
    next.click()
  })
  expect(view.props.onPick).toHaveBeenCalledOnce()
})

it('Svelte ribbon menus expose the current choice with aria-pressed, not only colour', () => {
  const view = layout()
  flushSync(() => {
    view.props.section = { ...view.props.section!, orientation: 'landscape' }
  })
  menu(view.target, 'orient')
  expect(choices(view.target).map((button) => button.getAttribute('aria-pressed'))).toEqual([
    'false',
    'true',
  ])
})

it('Svelte Layout retains all page setup presets, captions and section scopes', () => {
  setMeasurementUnit('cm')
  const view = layout()
  for (const [index, preset] of MARGIN_PRESETS.entries()) {
    menu(view.target, 'margins')
    expect(choices(view.target)).toHaveLength(7)
    expect(choices(view.target)[index].textContent).toContain('cm')
    click(choices(view.target)[index])
    expect(view.props.onSection).toHaveBeenLastCalledWith(
      expect.objectContaining({
        marginTop: preset.top,
        marginLeft: preset.left,
        marginTopFixed: undefined,
      }),
    )
    expect(view.props.onMirrorMargins).toHaveBeenLastCalledWith(!!preset.mirror)
  }
  menu(view.target, 'orient')
  click(choices(view.target)[1])
  expect(view.props.onSection).toHaveBeenLastCalledWith({
    ...section,
    pageWidth: 15840,
    pageHeight: 12240,
    orientation: 'landscape',
  })
  flushSync(() => {
    view.props.section = {
      ...section,
      pageWidth: 15840,
      pageHeight: 12240,
      orientation: 'landscape',
    }
  })
  for (const [index, paper] of PAPER_SIZES.entries()) {
    menu(view.target, 'paper')
    expect(choices(view.target)).toHaveLength(14)
    click(choices(view.target)[index])
    expect(view.props.onSection).toHaveBeenLastCalledWith({
      ...view.props.section,
      pageWidth: paper.h,
      pageHeight: paper.w,
    })
  }
  for (const count of [1, 2, 3]) {
    menu(view.target, 'columns')
    click(choices(view.target)[count - 1])
    expect(view.props.onSection).toHaveBeenLastCalledWith({ ...view.props.section, columns: count })
  }
  flushSync(() => {
    view.props.activeSection = 1
  })
  menu(view.target, 'paper')
  choose(view.target, translate('en', 'ribbonMorePaperSizes'))
  const dialog = view.target.querySelector<HTMLElement>('[role="dialog"]')!
  expect(dialog.querySelector<HTMLButtonElement>('[role="combobox"]')!.value).toBe('section')
  type(input(dialog, 'Width'), '10 in')
  type(input(dialog, 'Height'), '7 in')
  click(dialog.querySelector('.gladoffice-dialog-primary')!)
  expect(view.props.onSection).toHaveBeenLastCalledWith({
    ...view.props.section,
    pageWidth: 14400,
    pageHeight: 10080,
    orientation: 'landscape',
  })
  menu(view.target, 'paper')
  choose(view.target, translate('en', 'ribbonMorePaperSizes'))
  pickOption(
    view.target.querySelector<HTMLElement>('[role="dialog"] [role="combobox"]')!,
    'document',
  )
  type(input(view.target, 'Width'), '10 in')
  type(input(view.target, 'Height'), '7 in')
  click(view.target.querySelector('.gladoffice-dialog-primary')!)
  expect(view.props.onPaperSizeAll).toHaveBeenCalledExactlyOnceWith(10080, 14400, 'landscape')
})

it('Svelte Layout validates and persists custom margins and restores both launchers', async () => {
  const view = layout()
  menu(view.target, 'margins')
  choose(view.target, translate('en', 'ribbonMarginCustom'))
  const dialog = view.target.querySelector<HTMLElement>('[role="dialog"]')!
  type(input(dialog, 'Left'), '2 in')
  click(dialog.querySelector('.gladoffice-dialog-primary')!)
  expect(JSON.parse(localStorage.getItem(LAST_CUSTOM_MARGINS_KEY)!)).toEqual({
    top: 1440,
    right: 1440,
    bottom: 1440,
    left: 2880,
  })
  await Promise.resolve()
  flushSync()
  expect(document.activeElement).toBe(view.target.querySelector('[data-page-menu="margins"]'))
  menu(view.target, 'margins')
  expect(choices(view.target)[0].textContent).toContain(translate('en', 'ribbonMarginLastCustom'))
  menu(view.target, 'margins')
  menu(view.target, 'margins')
  choose(view.target, translate('en', 'ribbonMarginCustom'))
  vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
    throw new Error('storage unavailable')
  })
  type(input(view.target.querySelector('[role="dialog"]')!, 'Left'), '1.5 in')
  click(view.target.querySelector('.gladoffice-dialog-primary')!)
  expect(view.props.onSection).toHaveBeenLastCalledWith(
    expect.objectContaining({ marginLeft: 2160 }),
  )
  menu(view.target, 'paper')
  choose(view.target, translate('en', 'ribbonMorePaperSizes'))
  key(input(view.target, 'Width'), 'Escape')
  await Promise.resolve()
  flushSync()
  expect(document.activeElement).toBe(view.target.querySelector('[data-page-menu="paper"]'))
  flushSync(() => {
    view.props.section = { ...section, pageWidth: 4000, pageHeight: 5000 }
  })
  menu(view.target, 'margins')
  expect(
    choices(view.target).some((button) =>
      button.textContent?.includes(translate('en', 'ribbonMarginLastCustom')),
    ),
  ).toBe(false)
  expect(
    choices(view.target).find((button) =>
      button.textContent?.includes(translate('en', 'ribbonMarginWide')),
    )!.disabled,
  ).toBe(true)
})

it('Svelte Layout preserves all break commands and image arrangement options', () => {
  const view = layout()
  for (let index = 0; index < 3; index++) {
    const before = view.props.editor.state.doc.toJSON()
    menu(view.target, 'sectbreak')
    expect(choices(view.target)).toHaveLength(7)
    click(choices(view.target)[index])
    expect(view.props.editor.state.doc.toJSON()).not.toEqual(before)
    flushSync(() => view.props.editor.commands.undo())
    expect(view.props.editor.state.doc.toJSON()).toEqual(before)
  }
  for (const [index, kind] of ['nextPage', 'continuous', 'evenPage', 'oddPage'].entries()) {
    menu(view.target, 'sectbreak')
    click(choices(view.target)[index + 3])
    expect(view.props.onInsertSectionBreak).toHaveBeenLastCalledWith(kind)
  }
  const editor = makeEditor({
    type: 'doc',
    content: [
      {
        type: 'docProtected',
        attrs: { blockType: 'image', docxIndex: 0, imageDataUrl: 'data:image/png;base64,AA==' },
      },
    ],
  })
  editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, 0)))
  const image = layout(editor)
  for (const v of ['top', 'center', 'bottom'])
    for (const h of ['left', 'center', 'right']) {
      menu(image.target, 'arrange-pos')
      click(image.target.querySelector(`.ph-${h}.pv-${v}`)!)
      expect(editor.getAttributes('docProtected')).toMatchObject({
        imagePosH: h,
        imagePosV: v,
        imageWrap: h === 'right' ? 'square-right' : 'square-left',
      })
    }
  for (const [index, wrap] of [
    null,
    'square-left',
    'square-right',
    'topBottom',
    'behind',
    'front',
  ].entries()) {
    menu(image.target, 'arrange-wrap')
    expect(choices(image.target)).toHaveLength(6)
    click(choices(image.target)[index])
    expect(editor.getAttributes('docProtected').imageWrap).toBe(wrap)
  }
})

it('the Position gallery is offered for a run picture and writes through its drawing', () => {
  const xml =
    '<w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="952500" cy="952500"/>' +
    '<wp:docPr id="1" name="Picture 1"/><a:graphic><a:graphicData><pic:pic><pic:blipFill><a:blip r:embed="rId9"/></pic:blipFill>' +
    '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="952500" cy="952500"/></a:xfrm></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing>'
  const editor = makeEditor({
    type: 'doc',
    content: [
      {
        type: 'docParagraph',
        content: [
          { type: 'text', text: 'Text ' },
          {
            type: 'docInlineImage',
            attrs: { dataUrl: 'data:image/png;base64,AA==', widthPx: 100, heightPx: 100, xml },
          },
        ],
      },
    ],
  })
  editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, 6)))
  const view = layout(editor)
  menu(view.target, 'arrange-pos')
  const topRight = view.target.querySelector<HTMLButtonElement>('.ph-right.pv-top')!
  expect(topRight.disabled).toBe(false)
  click(topRight)
  const picture = editor.state.doc.nodeAt(6)!
  expect(picture.attrs).toMatchObject({ wrap: 'square-right', posH: 'right', posV: 'top' })
  expect(String(picture.attrs.xml)).toContain(
    '<wp:positionH relativeFrom="margin"><wp:align>right</wp:align></wp:positionH>',
  )
  expect(String(picture.attrs.xml)).toContain(
    '<wp:positionV relativeFrom="margin"><wp:align>top</wp:align></wp:positionV>',
  )
  menu(view.target, 'arrange-pos')
  expect(view.target.querySelector('.ph-right.pv-top')!.getAttribute('aria-pressed')).toBe('true')
  flushSync(() => editor.commands.undo())
  expect(editor.state.doc.nodeAt(6)!.attrs.xml).toBe(xml)
})

it('Svelte Layout fields preserve captured selections, units and isolated Undo', () => {
  setMeasurementUnit('in')
  const editor = makeEditor()
  editor.commands.insertContent('x')
  const original = editor.state.doc.toJSON()
  const view = layout(editor)
  const field = input(view.target, 'Indent Left')
  type(field, '2 cm')
  flushSync(() => editor.commands.setTextSelection(10))
  blur(field)
  expect(editor.state.doc.child(0).attrs.indentLeft).toBe(1134)
  expect(editor.state.doc.child(1).attrs.indentLeft).toBeNull()
  expect(editor.state.selection.from).toBe(10)
  flushSync(() => editor.commands.undo())
  expect(editor.state.doc.toJSON()).toEqual(original)
  const spacing = input(view.target, translate('en', 'ribbonSpaceBefore'))
  type(spacing, '12')
  flushSync(() => editor.commands.setTextSelection(2))
  blur(spacing)
  expect(editor.state.doc.child(1).attrs.spaceBefore).toBe(240)
  expect(editor.state.doc.child(0).attrs.spaceBefore).toBeNull()
})

it('docs: space before/after shows pt and the indents their length unit, inside the fields', () => {
  setMeasurementUnit('cm')
  const editor = makeEditor()
  editor.commands.setTextSelection(2)
  const view = layout(editor)
  const unitOf = (field: HTMLInputElement) =>
    field.ownerDocument.getElementById(field.getAttribute('aria-describedby')!)?.textContent
  const before = input(view.target, translate('en', 'ribbonSpaceBefore'))
  expect(unitOf(before)).toBe('pt')
  expect(unitOf(input(view.target, translate('en', 'ribbonSpaceAfter')))).toBe('pt')
  expect(unitOf(input(view.target, 'Indent Left'))).toBe('cm')
  expect(view.target.querySelector('.layout-unit')).toBeNull()
  type(before, '16px')
  blur(before)
  expect(editor.state.doc.child(0).attrs.spaceBefore).toBe(240)
  expect(before.value).toBe('12')
})

it('Svelte Layout writes an explicit zero indent and spacing instead of inheriting', () => {
  setMeasurementUnit('in')
  const editor = makeEditor({
    type: 'doc',
    content: [
      {
        type: 'docParagraph',
        attrs: { indentLeft: 720, spaceAfter: 240 },
        content: [{ type: 'text', text: 'Styled' }],
      },
    ],
  })
  editor.commands.setTextSelection(2)
  const view = layout(editor)
  const indent = input(view.target, 'Indent Left')
  type(indent, '0')
  blur(indent)
  const spacing = input(view.target, translate('en', 'ribbonSpaceAfter'))
  type(spacing, '0')
  blur(spacing)
  expect(editor.state.doc.child(0).attrs).toMatchObject({ indentLeft: 0, spaceAfter: 0 })
})

it('Svelte Layout formats active textbox and selected table cells without retargeting', () => {
  const owner = makeEditor(),
    sub = makeEditor(undefined, true)
  setActiveSubEditor(sub)
  const view = layout(owner)
  const before = sub.state.doc.toJSON()
  type(input(view.target, 'Indent Left'), '-0.25 in')
  blur(input(view.target, 'Indent Left'))
  expect(sub.state.doc.child(0).attrs.indentLeft).toBe(-360)
  expect(owner.state.doc.child(0).attrs.indentLeft).toBeNull()
  flushSync(() => sub.commands.undo())
  expect(sub.state.doc.toJSON()).toEqual(before)
  setActiveSubEditor(null)
  const cell = (text: string) => ({
    type: 'docTableCell',
    content: [{ type: 'docParagraph', content: [{ type: 'text', text }] }],
  })
  const editor = makeEditor({
    type: 'doc',
    content: [
      {
        type: 'docTable',
        content: [
          { type: 'docTableRow', content: [cell('A'), cell('B')] },
          { type: 'docTableRow', content: [cell('C'), cell('D')] },
        ],
      },
    ],
  })
  const cells: number[] = []
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === 'docTableCell') cells.push(pos)
  })
  editor.view.dispatch(
    editor.state.tr.setSelection(CellSelection.create(editor.state.doc, cells[0], cells[2])),
  )
  const table = layout(editor)
  type(input(table.target, 'Indent Right'), '0.5 in')
  blur(input(table.target, 'Indent Right'))
  const values: Record<string, unknown> = {}
  editor.state.doc.descendants((node) => {
    if (node.type.name === 'docParagraph') values[node.textContent] = node.attrs.indentRight
  })
  expect(values).toEqual({ A: 720, B: null, C: 720, D: null })
})

it('Svelte Layout keeps the captured value when the live caret has the typed indent', () => {
  const editor = makeEditor({
    type: 'doc',
    content: [
      { type: 'docParagraph', content: [{ type: 'text', text: 'First' }] },
      {
        type: 'docParagraph',
        attrs: { indentLeft: 1440 },
        content: [{ type: 'text', text: 'Second' }],
      },
    ],
  })
  const view = layout(editor)
  const field = input(view.target, 'Indent Left')
  type(field, '1 in')
  flushSync(() => editor.commands.setTextSelection(10))
  blur(field)
  expect(editor.state.doc.child(0).attrs.indentLeft).toBe(1440)
  expect(editor.state.doc.child(1).attrs.indentLeft).toBe(1440)
  flushSync(() => editor.commands.undo())
  expect(editor.state.doc.child(0).attrs.indentLeft).toBeNull()
  expect(editor.state.doc.child(1).attrs.indentLeft).toBe(1440)
})

for (const kind of ['design', 'layout'] as const)
  for (const change of ['permission', 'destroyed', 'document'] as const) {
    it(`Svelte ${kind} rejects a stale ${change} menu submission`, () => {
      const view = kind === 'design' ? design() : layout()
      menu(view.target, kind === 'design' ? 'theme' : 'columns')
      const button = choices(view.target)[0]
      flushSync(() => {
        if (change === 'permission') view.props.hasDoc = false
        else if (change === 'destroyed') view.props.editor.destroy()
        else view.props.editor.commands.insertContent('Changed')
        button.click()
      })
      expect(view.props.onSection).not.toHaveBeenCalled()
      if ('onThemeFonts' in view.props) expect(view.props.onThemeFonts).not.toHaveBeenCalled()
      if ('onTheme' in view.props) expect(view.props.onTheme).not.toHaveBeenCalled()
    })
  }

it('Svelte Design and Layout reject stale menus, dialogs and field commits', () => {
  const view = layout()
  menu(view.target, 'margins')
  choose(view.target, translate('en', 'ribbonMarginCustom'))
  const field = input(view.target.querySelector('[role="dialog"]')!, 'Left')
  type(field, '2 in')
  flushSync(() => {
    view.props.activeSection = 1
  })
  key(field, 'Enter')
  expect(view.props.onSection).not.toHaveBeenCalled()
  key(field, 'Escape')
  const indent = input(view.target, 'Indent Left')
  type(indent, '3 in')
  flushSync(() => view.props.editor.commands.insertContent('Changed'))
  blur(indent)
  expect(view.props.editor.state.doc.child(0).attrs.indentLeft).toBeNull()
  menu(view.target, 'sectbreak')
  const command = choices(view.target)[0]
  flushSync(() => {
    view.props.editor.commands.setTextSelection(10)
    command.click()
  })
  expect(view.props.editor.state.doc.childCount).toBe(2)
})

it('Svelte page setup dialogs reject a draft after editing becomes read-only', () => {
  for (const kind of ['margins', 'paper', 'watermark'] as const) {
    const view = kind === 'watermark' ? design() : layout()
    menu(view.target, kind)
    choose(
      view.target,
      translate(
        'en',
        kind === 'margins'
          ? 'ribbonMarginCustom'
          : kind === 'paper'
            ? 'ribbonMorePaperSizes'
            : 'ribbonWatermarkCustom',
      ),
    )
    const field = view.target.querySelector<HTMLInputElement>('[role="dialog"] input')!
    type(field, kind === 'watermark' ? 'Stale draft' : '2 in')
    flushSync(() => {
      view.props.hasDoc = false
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
    expect(view.props.onSection).not.toHaveBeenCalled()
    if ('onWatermark' in view.props) expect(view.props.onWatermark).not.toHaveBeenCalled()
    if ('onPaperSizeAll' in view.props) expect(view.props.onPaperSizeAll).not.toHaveBeenCalled()
    expect(
      view.target.querySelector<HTMLButtonElement>('.gladoffice-dialog-primary')!.disabled,
    ).toBe(true)
    key(field, 'Escape')
  }
})

it('Svelte Layout protects object selection and retains textbox wrap options', () => {
  const image = {
    type: 'docProtected',
    attrs: { blockType: 'image', docxIndex: 0, imageDataUrl: 'data:image/png;base64,AA==' },
  }
  const editor = makeEditor({ type: 'doc', content: [image, image] })
  editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, 0)))
  const view = layout(editor)
  menu(view.target, 'arrange-wrap')
  const stale = choices(view.target)[4]
  flushSync(() => {
    editor.view.dispatch(
      editor.state.tr.setSelection(
        NodeSelection.create(editor.state.doc, editor.state.doc.child(0).nodeSize),
      ),
    )
    stale.click()
  })
  expect(editor.state.doc.child(0).attrs.imageWrap).toBeNull()
  expect(editor.state.doc.child(1).attrs.imageWrap).toBeNull()
  const fresh = makeEditor({
    type: 'doc',
    content: [{ ...image, attrs: { ...image.attrs, docxIndex: null } }],
  })
  fresh.view.dispatch(fresh.state.tr.setSelection(NodeSelection.create(fresh.state.doc, 0)))
  const freshView = layout(fresh)
  expect(
    freshView.target.querySelector<HTMLButtonElement>('[data-page-menu="arrange-pos"]')!.disabled,
  ).toBe(true)
  const box = makeEditor({
    type: 'doc',
    content: [
      { type: 'docProtected', attrs: { blockType: 'textbox', textboxes: [{ paras: [] }] } },
    ],
  })
  box.view.dispatch(box.state.tr.setSelection(NodeSelection.create(box.state.doc, 0)))
  const boxView = layout(box)
  for (const [index, wrap] of [
    null,
    'square-left',
    'square-right',
    'topBottom',
    'behind',
    'front',
  ].entries()) {
    menu(boxView.target, 'arrange-wrap')
    click(choices(boxView.target)[index])
    expect(shapeWrapOf(box.getAttributes('docProtected').textboxes[0])).toBe(wrap)
  }
})

it('Svelte Design and Layout preserve drafts and focus in all 21 languages', () => {
  const designView = design(),
    layoutView = layout()
  menu(designView.target, 'themefonts')
  const field = input(layoutView.target, 'Indent Left')
  type(field, '2.')
  for (const lang of LANGS) {
    flushSync(() => {
      designView.props.lang = lang
      layoutView.props.lang = lang
    })
    expect(document.activeElement).toBe(field)
    expect(field.value).toBe('2.')
    expect(
      designView.target.querySelector('[data-page-menu="theme"]')!.getAttribute('aria-label'),
    ).toBe(translate(lang, 'ribbonThemes'))
    expect(choices(designView.target)).toHaveLength(6)
    expect(field.getAttribute('aria-label')).toBe(translate(lang, 'ribbonIndentLeft'))
  }
})

it('Svelte page menus preserve keyboard movement and local Escape focus', () => {
  const view = design()
  const trigger = view.target.querySelector<HTMLButtonElement>('[data-page-menu="theme"]')!
  trigger.focus()
  menu(view.target, 'theme')
  key(trigger, 'ArrowDown')
  expect(document.activeElement).toBe(choices(view.target)[0])
  key(document.activeElement!, 'End')
  expect(document.activeElement).toBe(choices(view.target).at(-1))
  key(document.activeElement!, 'Escape')
  expect(view.props.dropdown).toBeNull()
  expect(document.activeElement).toBe(trigger)
})

it('Svelte Layout fields return focus to the document at once so a later frame never takes it from the next control', () => {
  const frames: FrameRequestCallback[] = []
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback))
  try {
    setMeasurementUnit('in')
    const view = layout()
    const editor = view.props.editor
    const focus = vi.spyOn(editor.view.dom, 'focus')
    const commit = (label: string, text: string, next: string) => {
      focus.mockClear()
      const field = input(view.target, label)
      type(field, text)
      key(field, 'Enter')
      // the document has focus before the key handler returns
      expect(focus).toHaveBeenCalled()
      // the user moves on before the next frame: no frame takes focus back
      const following = input(view.target, next)
      following.focus()
      focus.mockClear()
      for (const frame of frames.splice(0)) frame(performance.now())
      expect(focus).not.toHaveBeenCalled()
      expect(document.activeElement).toBe(following)
      blur(following)
    }
    commit('Indent Left', '0.5 in', 'Indent Right')
    expect(editor.state.doc.child(0).attrs.indentLeft).toBe(720)
    const before = translate('en', 'ribbonSpaceBefore')
    commit(before, '12', translate('en', 'ribbonSpaceAfter'))
    expect(editor.state.doc.child(0).attrs.spaceBefore).toBe(240)
  } finally {
    vi.unstubAllGlobals()
  }
})
