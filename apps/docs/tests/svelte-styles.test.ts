// SPDX-License-Identifier: Apache-2.0
import './helpers/lazy-parts'
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount, type ComponentProps } from 'svelte'
import { Editor } from '@tiptap/core'
import { LANGS } from '@gladoffice/i18n'
import {
  buildBlankDocx,
  parseDocx,
  type StyleInfo,
  type StyleUpsert,
} from '@gladoffice/docx-engine'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
import { computeFormatState } from '../src/renderer/components/ribbon-format-state'
import { createCommandRegistry } from '@gladoffice/docs-core/commands'
import { homeCommandDefinitions } from '../src/renderer/home-commands'
import Gallery from '../src/web-svelte/StyleGallery.svelte'
import Pane from '../src/web-svelte/StylesPane.svelte'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'
import { pickOption } from './helpers/select'

vi.mock('react', () => {
  throw new Error('Svelte Styles must not load React')
})
const disposers: (() => void | Promise<void>)[] = []
afterEach(async () => {
  for (const dispose of disposers.splice(0).reverse()) await dispose()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})
const styles = new Map<string, StyleInfo>([
  [
    'Normal',
    { styleId: 'Normal', name: 'Normal', type: 'paragraph', isDefault: true, qFormat: true },
  ],
  [
    'Heading1',
    { styleId: 'Heading1', name: 'heading 1', type: 'paragraph', qFormat: true, headingLevel: 1 },
  ],
  [
    'Emphasis',
    {
      styleId: 'Emphasis',
      name: 'Emphasis',
      type: 'character',
      qFormat: true,
      display: { italic: true, color: '123456' },
    },
  ],
  ['BodyCustom', { styleId: 'BodyCustom', name: 'Custom body', type: 'paragraph' }],
  [
    'Hidden',
    {
      styleId: 'Hidden',
      name: 'Hidden',
      type: 'paragraph',
      qFormat: true,
      semiHidden: true,
      unhideWhenUsed: true,
    },
  ],
])
function makeEditor() {
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    editorProps: { handleScrollToSelection: () => true },
    content: {
      type: 'doc',
      content: [{ type: 'docParagraph', content: [{ type: 'text', text: 'Style target' }] }],
    },
  })
  disposers.push(() => editor.destroy())
  editor.commands.setTextSelection({ from: 1, to: 6 })
  return editor
}
function setup(
  pane = false,
  options: { lang?: (typeof LANGS)[number]; styles?: Map<string, StyleInfo> } = {},
) {
  const editor = makeEditor()
  const notice = vi.fn()
  const upsert = vi.fn((_up: StyleUpsert): string | null => null)
  const close = vi.fn()
  const props: ComponentProps<typeof Gallery> & ComponentProps<typeof Pane> = createComponentProps({
    editor,
    fs: computeFormatState(editor),
    styles: options.styles ?? styles,
    canEdit: true,
    hasDoc: true,
    lang: options.lang ?? ('en' as (typeof LANGS)[number]),
    pending: {} as Record<string, StyleUpsert>,
    onUpsert: upsert,
    onUpsertStyle: upsert,
    onNotice: notice,
    onAlert: notice,
    onClose: close,
    open: false,
    onOpen: (open: boolean) => {
      props.open = open
    },
    showStylesPane: false,
    commands: createCommandRegistry(
      homeCommandDefinitions({
        editor,
        target: () => props.fs.sub ?? editor,
        hasDocument: () => props.hasDoc,
        stylesVisible: () => !!props.showStylesPane,
        showStyles: (show) => {
          props.showStylesPane = show
        },
        marksVisible: () => false,
        showMarks: () => {},
      }),
    ),
  })
  const refresh = () => {
    props.fs = computeFormatState(editor)
  }
  editor.on('transaction', refresh)
  const target = document.body.appendChild(document.createElement('div'))
  target.className = 'ribbon-group ribbon-group-styles'
  const component = pane ? mount(Pane, { target, props }) : mount(Gallery, { target, props })
  let mounted = true
  const dispose = async () => {
    if (mounted) {
      mounted = false
      await unmount(component)
    }
  }
  disposers.push(dispose)
  flushSync()
  const card = (id: string) => target.querySelector<HTMLButtonElement>(`[data-style-id="${id}"]`)!
  const textButton = (key: StringKey) =>
    [...document.querySelectorAll<HTMLButtonElement>('button')].find(
      (button) => button.textContent?.trim() === translate(props.lang, key),
    )!
  const field = (key: StringKey) =>
    [...document.querySelectorAll<HTMLElement>('label, .select-field')]
      .find((label) => label.firstChild?.textContent?.trim() === translate(props.lang, key))!
      .querySelector<HTMLInputElement | HTMLButtonElement>('input, [role="combobox"]')!
  const fill = async (key: StringKey, value: string) => {
    const input = field(key)
    // the shared Select: pick the option, as the user does
    if (input.getAttribute('role') === 'combobox') pickOption(input, value)
    else {
      input.value = value
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }
    await tick()
  }
  const menu = async (id: string) => {
    card(id).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    await tick()
  }
  return {
    editor,
    props,
    target,
    card,
    textButton,
    field,
    fill,
    menu,
    upsert,
    notice,
    close,
    dispose,
  }
}

it('Docs Svelte Styles applies paragraph and character styles with Undo', async () => {
  const ui = setup()
  const original = ui.editor.getJSON()
  ui.card('Heading1').click()
  await tick()
  expect(ui.editor.isActive('docHeading', { level: 1, styleId: 'Heading1' })).toBe(true)
  expect(ui.card('Heading1').classList.contains('active')).toBe(true)
  expect(ui.editor.commands.undo()).toBe(true)
  expect(ui.editor.getJSON()).toEqual(original)
  ui.card('Emphasis').click()
  await tick()
  expect(ui.editor.getAttributes('docTextStyle').styleId).toBe('Emphasis')
  ui.card('Emphasis').click()
  await tick()
  expect(ui.editor.isActive('docTextStyle')).toBe(false)
  const sub = makeEditor()
  ui.props.fs = { ...ui.props.fs, sub, charStyleId: null }
  await tick()
  expect(ui.card('Heading1').disabled).toBe(true)
  ui.card('Emphasis').click()
  expect(sub.getAttributes('docTextStyle').styleId).toBe('Emphasis')
  expect(ui.editor.getJSON()).toEqual(original)
})

it('applying a missing built-in style adds its definition first', async () => {
  const ui = setup()
  ui.card('Quote').click()
  await tick()
  expect(ui.upsert.mock.calls.map(([up]) => up.styleId)).toEqual(['Quote'])
  expect(ui.upsert.mock.lastCall?.[0]).toMatchObject({
    type: 'paragraph',
    name: 'Quote',
    builtIn: true,
    basedOn: 'Normal',
    pPr: { align: 'center' },
    rPr: { italic: true },
  })
  expect(ui.editor.getAttributes('docParagraph').styleId).toBe('Quote')
  ui.card('HTMLCode').click()
  await tick()
  expect(ui.upsert.mock.lastCall?.[0]).toMatchObject({ styleId: 'HTMLCode', type: 'character' })
  expect(ui.editor.getAttributes('docTextStyle').styleId).toBe('HTMLCode')
  // the document's own definitions are applied as they are
  ui.card('Heading1').click()
  await tick()
  expect(ui.upsert).toHaveBeenCalledTimes(2)
  // a refused definition applies nothing but the paragraph kind
  ui.upsert.mockReturnValueOnce('refused')
  ui.card('Title').click()
  await tick()
  expect(ui.editor.getAttributes('docParagraph').styleId).toBeNull()
})

it('Docs Svelte Styles keeps every style reachable when the gallery shrinks', async () => {
  let check = () => {}
  const disconnect = vi.fn()
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(fn: () => void) {
        check = fn
      }
      observe() {}
      disconnect = disconnect
    },
  )
  const ui = setup()
  const gallery = ui.target.querySelector<HTMLElement>('.style-gallery')!
  const cards = [...gallery.querySelectorAll<HTMLElement>('.style-card')]
  for (const [i, card] of cards.entries()) {
    Object.defineProperties(card, {
      offsetTop: { configurable: true, value: i > 0 ? 66 : 0 },
      offsetLeft: { configurable: true, value: 0 },
      offsetWidth: { configurable: true, value: 74 },
    })
  }
  check()
  await tick()
  expect(gallery.style.maxWidth).toBe('74px')
  ui.target.querySelector<HTMLButtonElement>('.style-gallery-more')!.click()
  await tick()
  expect(ui.target.querySelectorAll('.style-gallery-menu .style-card')).toHaveLength(cards.length)
  ui.target
    .querySelector<HTMLButtonElement>('.style-gallery-menu [data-style-id="Heading1"]')!
    .click()
  await tick()
  expect(ui.editor.isActive('docHeading')).toBe(true)
  expect(ui.target.querySelector('.style-gallery-menu')).toBeNull()
  for (const card of cards) Object.defineProperty(card, 'offsetTop', { value: 0 })
  check()
  await tick()
  expect(ui.target.querySelector('.style-gallery-more')).toBeNull()
  expect(gallery.style.maxWidth).toBe('')
  await ui.dispose()
  expect(disconnect).toHaveBeenCalled()
})

it('Docs Svelte Styles pane searches recommended and all styles', async () => {
  const ui = setup(true)
  // Word's 23 built-ins (docs/spec/docs-built-in-styles.md); the hidden style stays out
  expect(ui.target.querySelectorAll('[role="option"]')).toHaveLength(23)
  pickOption(ui.target.querySelector<HTMLElement>('.styles-pane-foot [role="combobox"]')!, 'all')
  await tick()
  expect(ui.target.querySelectorAll('[role="option"]')).toHaveLength(25)
  const search = ui.target.querySelector<HTMLInputElement>('input[type="search"]')!
  search.value = 'BodyCustom'
  search.dispatchEvent(new Event('input', { bubbles: true }))
  await tick()
  expect(ui.target.querySelectorAll('[role="option"]')).toHaveLength(1)
  expect(ui.card('BodyCustom').textContent).toContain('Custom body')
  ui.card('BodyCustom').click()
  expect(ui.editor.getAttributes('docParagraph').styleId).toBe('BodyCustom')
  search.value = 'absent'
  search.dispatchEvent(new Event('input', { bubbles: true }))
  await tick()
  expect(ui.target.querySelector('.nav-empty')?.textContent).toBe(
    translate('en', 'ribbonStylesNoMatch'),
  )
})

it('Docs Svelte Styles creates and modifies definitions without losing untouched fields', async () => {
  const ui = setup(true)
  await ui.menu('Emphasis')
  ui.textButton('ribbonStyleModify').click()
  await tick()
  await ui.fill('ribbonStyleDialogName', 'Renamed emphasis')
  ui.textButton('appOk').click()
  await tick()
  expect(ui.upsert).toHaveBeenLastCalledWith({ styleId: 'Emphasis', name: 'Renamed emphasis' })
  expect(document.querySelector('[role="dialog"]')).toBeNull()
  ui.textButton('ribbonStyleNew').click()
  await tick()
  await ui.fill('ribbonStyleDialogName', 'Derived heading')
  await ui.fill('ribbonStyleDialogBasedOn', 'Heading1')
  ui.textButton('appOk').click()
  await tick()
  expect(ui.upsert.mock.lastCall?.[0]).toMatchObject({
    styleId: 'Derivedheading',
    type: 'paragraph',
    basedOn: 'Heading1',
  })
  expect(ui.editor.isActive('docHeading', { styleId: 'Derivedheading', level: 1 })).toBe(true)
  expect(ui.editor.commands.undo()).toBe(true)
  expect(ui.editor.isActive('docParagraph')).toBe(true)
})

it('docs: the Style dialog size and spacing fields show pt and take typed units', async () => {
  const ui = setup(true)
  ui.textButton('ribbonStyleNew').click()
  await tick()
  for (const key of ['appFontSizeLabel', 'appSpaceBefore', 'appSpaceAfter'] as const) {
    const field = ui.field(key) as HTMLInputElement
    const unit = document.getElementById(field.getAttribute('aria-describedby')!)
    expect(unit?.textContent).toBe('pt')
  }
  await ui.fill('ribbonStyleDialogName', 'Sized')
  await ui.fill('appFontSizeLabel', '16px')
  await ui.fill('appSpaceAfter', '12')
  ui.textButton('appOk').click()
  await tick()
  expect(ui.upsert.mock.lastCall?.[0]).toMatchObject({ styleId: 'Sized' })
  expect(JSON.stringify(ui.upsert.mock.lastCall?.[0])).toContain('"sizeHalfPoints":24')
})

it('Docs Svelte Styles validates loaded and pending names and ids', async () => {
  const ui = setup(true)
  ui.props.pending = { Newstyle: { styleId: 'Newstyle', name: 'Reserved' } }
  ui.textButton('ribbonStyleNew').click()
  await tick()
  expect(ui.textButton('appOk').disabled).toBe(true)
  for (const name of ['Normal', 'reserved']) {
    await ui.fill('ribbonStyleDialogName', name)
    expect(ui.textButton('appOk').disabled).toBe(true)
  }
  await ui.fill('ribbonStyleDialogName', 'New style')
  ui.textButton('appOk').click()
  await tick()
  expect(ui.upsert.mock.lastCall?.[0].styleId).toBe('Newstyle1')
})

it('Docs Svelte Styles updates a definition from the selection', async () => {
  const ui = setup(true)
  ui.editor
    .chain()
    .setMark('bold')
    .setMark('docTextStyle', { sizeHalfPoints: 30, color: '123456' })
    .run()
  await tick()
  await ui.menu('Heading1')
  ui.textButton('ribbonStyleUpdateFromSelection').click()
  await tick()
  expect(ui.upsert.mock.lastCall?.[0]).toMatchObject({
    styleId: 'Heading1',
    rPr: { bold: true, sizeHalfPoints: 30, color: '123456' },
  })
  expect(ui.upsert.mock.lastCall?.[0]).not.toHaveProperty('name')
  expect(ui.upsert.mock.lastCall?.[0]).not.toHaveProperty('basedOn')
  expect(ui.notice).toHaveBeenCalledOnce()
})

it.each(['read-only', 'editor change', 'dispose'] as const)(
  'Docs Svelte Styles blocks stale edits after %s',
  async (action) => {
    const ui = setup(true)
    await ui.menu('Heading1')
    ui.textButton('ribbonStyleModify').click()
    await tick()
    await ui.fill('ribbonStyleDialogName', 'Stale edit')
    const submit = ui.textButton('appOk')
    if (action === 'read-only') ui.editor.setEditable(false)
    else if (action === 'editor change') ui.props.editor = makeEditor()
    else await ui.dispose()
    await tick()
    submit.click()
    expect(ui.upsert).not.toHaveBeenCalled()
    expect(document.querySelector('[role="dialog"]')).toBeNull()
  },
)

it('Docs Svelte Styles blocks stale edits and retains drafts across languages', async () => {
  const ui = setup(true)
  const search = ui.target.querySelector<HTMLInputElement>('input[type="search"]')!
  search.value = 'Heading1'
  search.dispatchEvent(new Event('input', { bubbles: true }))
  await tick()
  await ui.menu('Heading1')
  ui.textButton('ribbonStyleModify').click()
  await tick()
  await ui.fill('ribbonStyleDialogName', 'Retained draft')
  const name = ui.field('ribbonStyleDialogName')
  name.focus()
  for (const lang of LANGS) {
    ui.props.lang = lang
    await tick()
    expect(ui.field('ribbonStyleDialogName')).toBe(name)
    expect(name.value).toBe('Retained draft')
    expect(document.activeElement).toBe(name)
    expect(search.value).toBe('Heading1')
  }
  name.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
  )
  await tick()
  expect(ui.upsert).not.toHaveBeenCalled()
  expect(document.querySelector('[role="dialog"]')).toBeNull()
})

it('Docs Svelte Styles keeps focused gallery cards across languages and allows the read-only pane toggle', async () => {
  const ui = setup()
  const card = ui.card('Normal')
  card.focus()
  for (const lang of LANGS) {
    ui.props.lang = lang
    await tick()
    expect(ui.card('Normal')).toBe(card)
    expect(document.activeElement).toBe(card)
    expect(card.textContent).toContain(translate(lang, 'ribbonStyleNormal'))
  }
  ui.editor.setEditable(false)
  await tick()
  expect(card.disabled).toBe(true)
  const toggle = ui.target.querySelector<HTMLButtonElement>('.rb-styles-pane')!
  expect(toggle.disabled).toBe(false)
  toggle.click()
  await tick()
  expect(ui.props.showStylesPane).toBe(true)
})

it('Docs Svelte Styles does not apply a new style when the definition is rejected', async () => {
  const ui = setup(true)
  const before = ui.editor.getJSON()
  ui.upsert.mockReturnValue('Rejected definition')
  ui.textButton('ribbonStyleNew').click()
  await tick()
  await ui.fill('ribbonStyleDialogName', 'Rejected heading')
  await ui.fill('ribbonStyleDialogBasedOn', 'Heading1')
  ui.textButton('appOk').click()
  await tick()
  expect(ui.upsert).toHaveBeenCalledOnce()
  expect(ui.notice).not.toHaveBeenCalled()
  expect(ui.editor.getJSON()).toEqual(before)
})

it('Docs Svelte Styles creates a character style on the active sub-editor only', async () => {
  const ui = setup(true)
  const sub = makeEditor()
  const before = ui.editor.getJSON()
  ui.props.fs = { ...ui.props.fs, sub, charStyleId: null }
  await tick()
  await ui.menu('Emphasis')
  const menuNew = ui.target.querySelectorAll<HTMLButtonElement>('.ctx-menu button')[2]
  menuNew.click()
  await tick()
  expect(ui.field('ribbonStyleDialogType').value).toBe('character')
  await ui.fill('ribbonStyleDialogName', 'Character custom')
  ui.textButton('appOk').click()
  await tick()
  expect(ui.upsert.mock.lastCall?.[0]).toMatchObject({
    styleId: 'Charactercustom',
    type: 'character',
  })
  expect(sub.getAttributes('docTextStyle').styleId).toBe('Charactercustom')
  expect(ui.editor.getJSON()).toEqual(before)
  expect(sub.commands.undo()).toBe(true)
  expect(sub.isActive('docTextStyle')).toBe(false)
})

it('the Styles pane list is one Tab stop that takes the arrow keys', async () => {
  const ui = setup(true)
  const cards = () => [...ui.target.querySelectorAll<HTMLElement>('[role="option"]')]
  const stops = () => cards().filter((card) => card.tabIndex === 0)
  // the cards turn on after the pane is up
  await vi.waitFor(() => expect(stops()).toHaveLength(1))
  expect(stops()[0]!.getAttribute('aria-selected')).toBe('true')
  stops()[0]!.focus()
  stops()[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }))
  expect(document.activeElement).toBe(cards().at(-1))
  expect(stops()).toEqual([cards().at(-1)])
})

it('Docs Svelte Styles pane menu stays on screen, takes focus and gives it back on Escape', async () => {
  const ui = setup(true)
  const card = ui.card('Heading1')
  card.focus()
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(0, 0, 200, 120),
  )
  card.dispatchEvent(
    new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: window.innerWidth - 10,
      clientY: window.innerHeight - 10,
    }),
  )
  await tick()
  flushSync()
  const menu = ui.target.querySelector<HTMLElement>('.ctx-menu')!
  expect(menu.getAttribute('role')).toBe('menu')
  expect(parseFloat(menu.style.top) + 120).toBeLessThanOrEqual(window.innerHeight)
  expect(parseFloat(menu.style.left) + 200).toBeLessThanOrEqual(window.innerWidth)
  expect(document.activeElement).toBe(ui.textButton('ribbonStyleModify'))
  document.activeElement!.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }),
  )
  expect(document.activeElement).toBe(ui.textButton('ribbonStyleUpdateFromSelection'))
  document.activeElement!.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
  )
  await tick()
  expect(ui.target.querySelector('.ctx-menu')).toBeNull()
  expect(document.activeElement).toBe(card)
})

it('Docs Svelte Styles restores the style card after a context-menu dialog closes', async () => {
  const ui = setup(true)
  const card = ui.card('Heading1')
  card.focus()
  await ui.menu('Heading1')
  const modify = ui.textButton('ribbonStyleModify')
  modify.focus()
  modify.click()
  await tick()
  expect(document.querySelector('[role="dialog"]')).not.toBeNull()
  ui.textButton('appCancel').click()
  await tick()
  expect(document.activeElement).toBe(card)
})

it('Docs Svelte Styles returns focus to the document at once so a later frame never takes it from the next control', async () => {
  const frames: FrameRequestCallback[] = []
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback))
  const ui = setup(true)
  const search = ui.target.querySelector<HTMLInputElement>('input[type="search"]')!
  const focus = vi.spyOn(ui.editor.view.dom, 'focus')
  const create = async (name: string, type: 'paragraph' | 'character') => {
    ui.textButton('ribbonStyleNew').click()
    await tick()
    await ui.fill('ribbonStyleDialogType', type)
    await ui.fill('ribbonStyleDialogName', name)
    focus.mockClear()
    ui.field('ribbonStyleDialogName').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
    )
    // the document has focus before the key handler returns
    expect(focus).toHaveBeenCalled()
    await tick()
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    // the user moves on before the next frame: no frame takes focus back
    search.focus()
    focus.mockClear()
    for (const frame of frames.splice(0)) frame(performance.now())
    expect(focus).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(search)
  }
  await create('Quick paragraph', 'paragraph')
  expect(ui.editor.isActive('docParagraph', { styleId: 'Quickparagraph' })).toBe(true)
  await create('Quick character', 'character')
  expect(ui.editor.getAttributes('docTextStyle').styleId).toBe('Quickcharacter')
})

it('the Style dialog picks its font through the shared picker', async () => {
  const ui = setup(true)
  ui.textButton('ribbonStyleNew').click()
  await tick()
  await ui.fill('ribbonStyleDialogName', 'Picked font')
  const field = document.querySelector<HTMLElement>(
    `.gs-dd-btn[aria-label="${translate('en', 'appFontTabFont')}"]`,
  )!
  flushSync(() => field.click())
  const row = await vi.waitFor(() => {
    const found = document.querySelector<HTMLElement>('[role="option"][data-font-family="Lato"]')
    expect(found).not.toBeNull()
    return found!
  })
  flushSync(() => row.click())
  expect(field.textContent).toContain('Lato')
  ui.textButton('appOk').click()
  await tick()
  expect(ui.upsert.mock.lastCall?.[0]).toMatchObject({ rPr: { font: 'Lato' } })
})

it('the gallery and the Styles pane show Caption, Code, Inline Code and Note in the interface language', async () => {
  const withNote = new Map(styles)
  withNote.set('Note', { styleId: 'Note', name: 'Note', type: 'paragraph', qFormat: true })
  const names: [string, StringKey][] = [
    ['Caption', 'ribbonStyleCaption'],
    ['HTMLPreformatted', 'ribbonStyleCode'],
    ['HTMLCode', 'ribbonStyleInlineCode'],
    ['Note', 'ribbonStyleNote'],
  ]
  for (const pane of [false, true]) {
    const ui = setup(pane, { lang: 'zh', styles: withNote })
    for (const [id, key] of names) {
      const shown = pane
        ? ui.card(id).querySelector('.style-card-preview')!.textContent
        : ui.card(id).querySelector('.style-card-label')!.textContent
      expect(shown, id).toBe(translate('zh', key))
      // Note waits for the translator; the other three are translated
      if (key !== 'ribbonStyleNote') expect(shown, id).not.toBe(translate('en', key))
    }
    await ui.dispose()
  }
})

it('Docs Svelte Styles gallery right-click opens the Styles pane menu', async () => {
  const ui = setup()
  await ui.menu('Heading1')
  const items = [...ui.target.querySelectorAll<HTMLButtonElement>('.ctx-menu [role="menuitem"]')]
  expect(items.map((item) => item.textContent?.trim())).toEqual(
    (['ribbonStyleModify', 'ribbonStyleUpdateFromSelection', 'ribbonStyleNew'] as const).map(
      (key) => translate('en', key),
    ),
  )
  // Update to match selection
  ui.editor.chain().setMark('bold').run()
  items[1].click()
  await tick()
  expect(ui.upsert.mock.lastCall?.[0]).toMatchObject({ styleId: 'Heading1', rPr: { bold: true } })
  expect(ui.notice).toHaveBeenCalledWith(
    translate('en', 'appStyleUpdated', { name: translate('en', 'ribbonStyleHeading1') }),
  )
  // Modify… opens the Style dialog with the shown name
  await ui.menu('Caption')
  ui.textButton('ribbonStyleModify').click()
  await tick()
  expect(document.querySelector('[role="dialog"]')).not.toBeNull()
  expect(ui.field('ribbonStyleDialogName').value).toBe(translate('en', 'ribbonStyleCaption'))
  ui.textButton('appCancel').click()
  await tick()
  // New style… opens the dialog for a new style
  await ui.menu('Emphasis')
  ui.textButton('ribbonStyleNew').click()
  await tick()
  await ui.fill('ribbonStyleDialogName', 'Gallery character')
  ui.textButton('appOk').click()
  await tick()
  expect(ui.upsert.mock.lastCall?.[0]).toMatchObject({
    styleId: 'Gallerycharacter',
    type: 'character',
  })
})

for (const pane of [false, true]) {
  it(`Docs Svelte Styles ${pane ? 'pane' : 'gallery'} menu opens from the menu key and Shift+F10`, async () => {
    const ui = setup(pane)
    const card = ui.card('Heading1')
    for (const init of [{ key: 'ContextMenu' }, { key: 'F10', shiftKey: true }]) {
      card.focus()
      card.dispatchEvent(new KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true }))
      await tick()
      flushSync()
      expect(ui.target.querySelector('.ctx-menu'), init.key).not.toBeNull()
      expect(document.activeElement).toBe(ui.textButton('ribbonStyleModify'))
      document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      )
      await tick()
      expect(ui.target.querySelector('.ctx-menu')).toBeNull()
      expect(document.activeElement).toBe(card)
    }
  })
}

it('the Styles pane shows Hyperlink and TOC 1-9 in the interface language', async () => {
  const styles = (await parseDocx(await buildBlankDocx())).styles
  const ui = setup(true, { lang: 'zh', styles })
  pickOption(ui.target.querySelector<HTMLElement>('.styles-pane-foot [role="combobox"]')!, 'all')
  await tick()
  const shown = (id: string) => ui.card(id).querySelector('.style-card-preview')!.textContent
  expect(shown('Hyperlink')).toBe(translate('zh', 'ribbonStyleHyperlink'))
  for (let n = 1; n <= 9; n++)
    expect(shown(`TOC${n}`)).toBe(translate('zh', 'ribbonStyleTocN', { n: String(n) }))
})
