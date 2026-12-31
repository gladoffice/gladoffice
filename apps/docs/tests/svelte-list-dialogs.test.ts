// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount, type Component, type ComponentProps } from 'svelte'
import { Editor } from '@tiptap/core'
import { LANGS } from '@gladoffice/i18n'
import { resetDeviceFonts } from '@gladoffice/fonts/device'
import type { CustomNumberingLevel, StyleInfo } from '@gladoffice/docx-engine'
import { createCustomListDef, type NumberingContext } from '../src/renderer/numbering-actions'
import { EMPTY_PENDING_NUMBERING } from '../src/renderer/doc-state'
import { typeMoreColor } from './helpers/more-colors'
import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { setActiveSubEditor } from '@gladoffice/docs-core/editor/active-editor'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'
import DefineBulletDialog from '../src/web-svelte/DefineBulletDialog.svelte'
import DefineNumberFormatDialog from '../src/web-svelte/DefineNumberFormatDialog.svelte'
import DefineMultilevelDialog from '../src/web-svelte/DefineMultilevelDialog.svelte'
import SetNumberingValueDialog from '../src/web-svelte/SetNumberingValueDialog.svelte'
import AdjustListIndentsDialog from '../src/web-svelte/AdjustListIndentsDialog.svelte'
import { LIST_NUM_FMTS } from '@gladoffice/docs-core/editor/list-formats'
import {
  recentListPresets,
  rememberListPreset,
  documentListPresets,
} from '../src/renderer/list-presets'
import { setMeasurementUnit } from '../src/renderer/units'

vi.mock('react', () => {
  throw new Error('Svelte list dialogs must not load React')
})
const disposers: (() => void | Promise<void>)[] = []
afterEach(async () => {
  for (const dispose of disposers.splice(0).reverse()) await dispose()
  setActiveSubEditor(null)
  setMeasurementUnit(null)
  localStorage.clear()
  vi.restoreAllMocks()
  document.body.replaceChildren()
  Reflect.deleteProperty(window, 'queryLocalFonts')
  vi.unstubAllGlobals()
})
const base: CustomNumberingLevel = {
  numFmt: 'decimal',
  lvlText: '%1.',
  indentLeft: 720,
  hanging: 360,
}
function render<P extends object>(component: Component<P>, initial: NoInfer<P>) {
  const target = document.body.appendChild(document.createElement('div'))
  const props = createComponentProps(initial)
  const instance = flushSync(() => mount(component, { target, props }))
  let mounted = true
  const dispose = async () => {
    if (mounted) {
      mounted = false
      await unmount(instance)
      target.remove()
    }
  }
  disposers.push(dispose)
  return { target, props, dispose }
}
function makeEditor() {
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    editorProps: { handleScrollToSelection: () => true },
    content: {
      type: 'doc',
      content: [
        { type: 'docParagraph', content: [{ type: 'text', text: 'First item' }] },
        { type: 'docParagraph', content: [{ type: 'text', text: 'Second item' }] },
      ],
    },
  })
  editor.commands.setTextSelection(2)
  disposers.push(() => {
    if (!editor.isDestroyed) editor.destroy()
  })
  return editor
}
function field(target: HTMLElement, key: StringKey) {
  const label = translate('en', key)
  const found = [...target.querySelectorAll<HTMLInputElement>('input')].find(
    (input) =>
      input.getAttribute('aria-label') === label ||
      input.closest('label')?.querySelector('span')?.textContent?.trim() === label,
  )
  if (!found) throw new Error(`Missing field ${key}`)
  return found
}
function button(target: HTMLElement, key: StringKey) {
  const result = [...target.querySelectorAll<HTMLButtonElement>('button')].find(
    (button) => button.textContent?.trim() === translate('en', key),
  )
  if (!result) throw new Error(`Missing button ${key}`)
  return result
}
function click(element: HTMLElement) {
  // a press leaves the field that is typed in before its click
  const field = document.activeElement
  if (field instanceof HTMLInputElement && field !== element) flushSync(() => field.blur())
  flushSync(() => element.click())
}
function type(input: HTMLInputElement, value: string) {
  flushSync(() => {
    input.focus()
    input.value = value
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
function pick(target: HTMLElement, key: StringKey, value: string) {
  const control = target.querySelector<HTMLButtonElement>(
    `[role="combobox"][aria-label="${translate('en', key)}"]`,
  )!
  click(control)
  const option = [
    ...target.querySelectorAll<HTMLButtonElement>('[role="option"][data-value]'),
  ].find((option) => option.dataset.value === value)
  if (!option) throw new Error(`Missing option ${key}: ${value}`)
  click(option)
}
/** Picks the marker font through the shared picker. */
async function pickFont(target: HTMLElement, family: string) {
  click(
    target.querySelector<HTMLButtonElement>(
      `[role="combobox"][aria-label="${translate('en', 'ribbonBulletFont')}"]`,
    )!,
  )
  const row = await vi.waitFor(() => {
    const found = target.querySelector<HTMLElement>(`[data-font-family="${family}"]`)
    expect(found).not.toBeNull()
    return found!
  })
  click(row)
}
async function settle() {
  await Promise.resolve()
  await Promise.resolve()
  flushSync()
}
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}
function file(target: HTMLElement, bytes: Promise<ArrayBuffer>, mime = 'image/png') {
  const input = target.querySelector<HTMLInputElement>('input[type="file"]')!
  Object.defineProperty(input, 'files', {
    configurable: true,
    value: [{ type: mime, arrayBuffer: () => bytes }],
  })
  flushSync(() => input.dispatchEvent(new Event('change', { bubbles: true })))
}
function bullet(editor?: Editor) {
  const apply = vi.fn()
  const close = vi.fn()
  return {
    ...render(DefineBulletDialog, {
      ilvl: 2,
      editor,
      onApply: apply,
      onClose: close,
      lang: 'en',
    } as ComponentProps<typeof DefineBulletDialog>),
    apply,
    close,
  }
}

it('Svelte bullet dialog preserves symbols and marker formatting at the caret level', async () => {
  const view = bullet()
  click(
    [...view.target.querySelectorAll<HTMLButtonElement>('[role="option"]')].find(
      (button) => button.textContent === '✦',
    )!,
  )
  // docs: the marker size field shows its unit inside and takes typed units
  const size = field(view.target, 'ribbonMarkerSizePt')
  expect(document.getElementById(size.getAttribute('aria-describedby')!)?.textContent).toBe('pt')
  type(size, '16p')
  type(size, '14.5')
  click(
    view.target.querySelector<HTMLButtonElement>(
      `.color-well[aria-label="${translate('en', 'ribbonMarkerColor')}"]`,
    )!,
  )
  await vi.waitFor(() => {
    flushSync()
    expect(view.target.querySelector('.gcp-more')).not.toBeNull()
  })
  await typeMoreColor(view.target, '#aabbcc')
  click(field(view.target, 'ribbonMarkerBold'))
  click(field(view.target, 'ribbonMarkerItalic'))
  pick(view.target, 'ribbonListAlignment', 'right')
  await pickFont(view.target, 'Lato')
  expect(view.target.querySelector('.list-dialog-preview-marker')?.textContent).toBe('✦')
  click(button(view.target, 'ribbonOk'))
  const [levels, picture] = view.apply.mock.calls[0]
  expect(levels).toHaveLength(9)
  expect(levels[2]).toMatchObject({
    numFmt: 'bullet',
    lvlText: '✦',
    font: 'Lato',
    szHalfPoints: 29,
    color: 'AABBCC',
    bold: true,
    italic: true,
    lvlJc: 'right',
  })
  expect(levels[0].font).toBeUndefined()
  expect(picture).toBeNull()
  click(button(view.target, 'ribbonOk'))
  expect(view.apply).toHaveBeenCalledOnce()
})

it.each(['image/png', 'image/jpeg', 'image/gif'])(
  'Svelte bullet dialog keeps picture bytes private until confirmation: %s',
  async (mime) => {
    const view = bullet()
    click(button(view.target, 'ribbonBulletPicture'))
    expect(button(view.target, 'ribbonOk').disabled).toBe(true)
    file(view.target, Promise.resolve(new Uint8Array([1, 2, 3]).buffer), mime)
    await settle()
    expect(view.target.querySelector('img')?.src).toBe(`data:${mime};base64,AQID`)
    expect(view.apply).not.toHaveBeenCalled()
    click(button(view.target, 'ribbonOk'))
    expect(view.apply.mock.calls[0][1]).toEqual({ mime, base64: 'AQID' })
  },
)

// docs/spec/office-hidden-data.md
it("a picture bullet goes in without the photo's camera data", async () => {
  // a JPEG with a comment, cut as a camera's Exif is, and without it
  const cut = [0xff, 0xd8, 0xff, 0xda, 0, 12, 3, 1, 0, 2, 0x11, 3, 0x11, 0, 0x3f, 0, 0, 0xff, 0xd9]
  const photo = [0xff, 0xd8, 0xff, 0xfe, 0, 6, 0x48, 0x6f, 0x6d, 0x65, ...cut.slice(2)]
  const view = bullet()
  click(button(view.target, 'ribbonBulletPicture'))
  file(view.target, Promise.resolve(new Uint8Array(photo).buffer), 'image/jpeg')
  await settle()
  click(button(view.target, 'ribbonOk'))
  const base64 = Buffer.from(cut).toString('base64')
  expect(view.apply.mock.calls[0][1]).toEqual({ mime: 'image/jpeg', base64 })
})

it('Svelte bullet dialog discards superseded, cancelled and failed picture reads', async () => {
  const view = bullet()
  click(button(view.target, 'ribbonBulletPicture'))
  const first = deferred<ArrayBuffer>()
  file(view.target, first.promise)
  file(view.target, Promise.resolve(new Uint8Array([2]).buffer))
  await settle()
  first.resolve(new Uint8Array([1]).buffer)
  await settle()
  expect(view.target.querySelector('img')?.src).toContain('Ag==')
  file(view.target, Promise.reject(new Error('Unreadable file')))
  await settle()
  expect(view.target.querySelector('img')?.src).toContain('Ag==')
  const late = deferred<ArrayBuffer>()
  file(view.target, late.promise)
  click(button(view.target, 'ribbonBulletSymbol'))
  late.resolve(new Uint8Array([3]).buffer)
  await settle()
  expect(button(view.target, 'ribbonBulletSymbol').getAttribute('aria-selected')).toBe('true')
  expect(view.target.querySelector('img')).toBeNull()
  click(button(view.target, 'ribbonCancel'))
  expect(view.apply).not.toHaveBeenCalled()
})

it('Svelte number dialog preserves every number format, pattern and marker option', () => {
  const apply = vi.fn()
  const view = render(DefineNumberFormatDialog, {
    ilvl: 3,
    initial: { ...base, numFmt: 'importedFormat', font: 'Imported Font' },
    onApply: apply,
    onClose: vi.fn(),
    lang: 'en',
  })
  const style = view.target.querySelector<HTMLButtonElement>('[role="combobox"]')!
  click(style)
  const formats = [...view.target.querySelectorAll<HTMLElement>('[role="option"][data-value]')].map(
    (option) => option.dataset.value,
  )
  expect(formats).toEqual(['importedFormat', ...LIST_NUM_FMTS])
  click(
    [...view.target.querySelectorAll<HTMLButtonElement>('[role="option"]')].find(
      (option) => option.dataset.value === 'upperRoman',
    )!,
  )
  type(field(view.target, 'ribbonListFormatText'), 'Item %1)')
  type(field(view.target, 'ribbonListStartAt'), '4')
  expect(view.target.querySelector('.list-dialog-preview-marker')?.textContent).toBe('Item IV)')
  click(button(view.target, 'ribbonOk'))
  expect(apply.mock.calls[0][0][3]).toMatchObject({
    numFmt: 'upperRoman',
    lvlText: 'Item %4)',
    start: 4,
    font: 'Imported Font',
  })
})

it('Svelte multilevel dialog preserves independent settings for all nine levels', () => {
  const apply = vi.fn()
  const view = render(DefineMultilevelDialog, {
    initial: [base],
    styles: [],
    onApply: apply,
    onClose: vi.fn(),
    lang: 'en',
  })
  const levels = view.target.querySelectorAll<HTMLButtonElement>(
    '.list-define-levels [role="option"]',
  )
  expect(levels).toHaveLength(9)
  for (let i = 0; i < 9; i++) {
    click(levels[i])
    type(field(view.target, 'ribbonListFormatText'), `Level ${i + 1}: %${i + 1}`)
    type(field(view.target, 'ribbonListStartAt'), String(i + 2))
    type(field(view.target, 'ribbonTextIndent'), `${i + 1} in`)
    type(field(view.target, 'ribbonNumberPosition'), '0.25 in')
    pick(view.target, 'ribbonFollowNumberWith', i % 2 ? 'space' : 'nothing')
  }
  click(button(view.target, 'ribbonOk'))
  const result = apply.mock.calls[0][0] as CustomNumberingLevel[]
  for (let i = 0; i < 9; i++)
    expect(result[i]).toMatchObject({
      lvlText: `Level ${i + 1}: %${i + 1}`,
      start: i + 2,
      indentLeft: 1440 * (i + 1),
      hanging: 1440 * (i + 1) - 360,
      suff: i % 2 ? 'space' : 'nothing',
    })
})

it('Svelte multilevel dialog retains style links, restart rules and legal previews', () => {
  const apply = vi.fn()
  const styles = [
    { styleId: 'Heading1', name: 'Heading 1', type: 'paragraph' },
    { styleId: 'Hidden', type: 'paragraph', semiHidden: true },
    { styleId: 'Char', type: 'character' },
  ] as StyleInfo[]
  const view = render(DefineMultilevelDialog, {
    initial: [
      { ...base, numFmt: 'upperRoman' },
      { ...base, numFmt: 'lowerLetter', lvlText: '%1.%2)' },
    ],
    styles,
    onApply: apply,
    onClose: vi.fn(),
    lang: 'en',
  })
  click(view.target.querySelectorAll<HTMLButtonElement>('.list-define-levels [role="option"]')[1])
  pick(view.target, 'ribbonLinkLevelToStyle', 'Heading1')
  pick(view.target, 'ribbonRestartAfterLevel', '1')
  click(field(view.target, 'ribbonLegalStyleNumbering'))
  expect(view.target.querySelectorAll('.list-define-level-text')[1].textContent).toBe('1.1)')
  click(button(view.target, 'ribbonOk'))
  expect(apply.mock.calls[0][0][1]).toMatchObject({
    pStyle: 'Heading1',
    lvlRestart: 1,
    isLgl: true,
  })
})

it.each(['restart', 'restart here', 'continue', 'advance'] as const)(
  'Svelte numbering value preserves restart, continue and advance behavior: %s',
  (mode) => {
    const apply = vi.fn()
    const view = render(SetNumberingValueDialog, {
      numFmt: 'upperRoman',
      lvlText: '%1)',
      currentValue: 4,
      canContinue: true,
      onApply: apply,
      onClose: vi.fn(),
      lang: 'en',
    })
    if (mode === 'restart here') {
      click(field(view.target, 'ribbonStartNewList'))
      click(button(view.target, 'ribbonOk'))
      expect(apply).toHaveBeenCalledExactlyOnceWith('restart', 4)
      return
    }
    if (mode !== 'restart') click(field(view.target, 'ribbonContinuePreviousList'))
    if (mode === 'advance') click(field(view.target, 'ribbonAdvanceValue'))
    if (mode !== 'continue') type(field(view.target, 'ribbonSetValueTo'), '7')
    expect(view.target.querySelector('strong')?.textContent).toBe(
      mode === 'continue' ? 'IV)' : 'VII)',
    )
    click(button(view.target, 'ribbonOk'))
    expect(apply).toHaveBeenCalledExactlyOnceWith(
      mode === 'restart' ? 'restart' : 'continue',
      mode === 'continue' ? undefined : 7,
    )
  },
)

it('Svelte list dialogs still close after an OK the host did not close', () => {
  const close = vi.fn()
  const view = render(AdjustListIndentsDialog, {
    level: base,
    // the host keeps the dialog open (it refused the values)
    onApply: vi.fn(),
    onClose: close,
    lang: 'en',
  })
  type(field(view.target, 'ribbonTextIndent'), '1 in')
  click(button(view.target, 'ribbonOk'))
  click(button(view.target, 'ribbonCancel'))
  expect(close).toHaveBeenCalledOnce()
})

it('Svelte list indents preserves positions, suffix and optional tab stops', () => {
  const apply = vi.fn()
  const view = render(AdjustListIndentsDialog, {
    level: base,
    onApply: apply,
    onClose: vi.fn(),
    lang: 'en',
  })
  type(field(view.target, 'ribbonNumberPosition'), '1 in')
  type(field(view.target, 'ribbonTextIndent'), '0.5 in')
  click(field(view.target, 'ribbonAddTabStopAt'))
  type(
    view.target.querySelector<HTMLInputElement>(
      'input[aria-label="' + translate('en', 'ribbonAddTabStopAt') + '"]',
    )!,
    '2 in',
  )
  click(button(view.target, 'ribbonOk'))
  expect(apply).toHaveBeenCalledExactlyOnceWith({
    indentLeft: 720,
    hanging: 0,
    suff: 'tab',
    tabStop: 2880,
  })
})

it.each([
  'readOnly',
  'permission',
  'selection',
  'editor',
  'subEditor',
  'destroyed',
  'document',
] as const)(
  'Svelte list dialogs reject stale editors, selections and late permission changes: %s',
  (reason) => {
    const editor = makeEditor()
    const apply = vi.fn()
    const view = render(DefineNumberFormatDialog, {
      editor,
      canEdit: true,
      onApply: apply,
      onClose: vi.fn(),
      lang: 'en',
    } as ComponentProps<typeof DefineNumberFormatDialog>)
    type(field(view.target, 'ribbonListFormatText'), 'Changed %1')
    flushSync(() => {
      if (reason === 'readOnly') editor.setEditable(false)
      if (reason === 'permission') view.props.canEdit = false
      if (reason === 'selection') editor.commands.setTextSelection(12)
      if (reason === 'editor') view.props.editor = makeEditor()
      if (reason === 'subEditor') setActiveSubEditor(makeEditor())
      if (reason === 'destroyed') editor.destroy()
      if (reason === 'document') editor.commands.insertContent('external')
    })
    expect(button(view.target, 'ribbonOk').disabled).toBe(true)
    click(button(view.target, 'ribbonOk'))
    expect(apply).not.toHaveBeenCalled()
  },
)

it('Svelte list dialogs apply only to their captured list-capable target', () => {
  const main = makeEditor()
  const target = makeEditor()
  const initialMain = main.state.doc.toJSON()
  const initialTarget = target.state.doc.toJSON()
  setActiveSubEditor(target)
  const ctx: NumberingContext = {
    withStoreUndo: (change) => change(),
    editor: target,
    doc: { parsed: { numbering: new Map() } } as never,
    pendingNumbering: EMPTY_PENDING_NUMBERING,
    setPendingNumbering: (update) => {
      ctx.pendingNumbering = update(ctx.pendingNumbering)
    },
    numIdFloorRef: { current: 0 },
    setStatus: () => {},
  }
  const view = render(DefineNumberFormatDialog, {
    editor: target,
    lang: 'en',
    onClose: vi.fn(),
    onApply: (levels: CustomNumberingLevel[]) => {
      const numId = createCustomListDef(ctx, levels)!
      target.chain().setNode('docListItem', { kind: 'ordered', numId, ilvl: 0 }).run()
    },
  })
  click(button(view.target, 'ribbonOk'))
  expect(target.state.doc.firstChild!.type.name).toBe('docListItem')
  expect(main.state.doc.toJSON()).toEqual(initialMain)
  target.commands.undo()
  expect(target.state.doc.toJSON()).toEqual(initialTarget)
})

it('Svelte list dialogs preserve drafts and focus in all 21 languages', () => {
  const view = render(DefineNumberFormatDialog, {
    onApply: vi.fn(),
    onClose: vi.fn(),
    lang: 'en',
  } as ComponentProps<typeof DefineNumberFormatDialog>)
  const input = field(view.target, 'ribbonListFormatText')
  type(input, 'Draft %1')
  input.setSelectionRange(2, 5)
  for (const lang of LANGS) {
    flushSync(() => {
      view.props.lang = lang
    })
    expect(view.target.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe(
      translate(lang, 'ribbonDefineNewNumber'),
    )
    expect(input.value).toBe('Draft %1')
    expect(document.activeElement).toBe(input)
    expect([input.selectionStart, input.selectionEnd]).toEqual([2, 5])
  }
})

it.each(['readOnly', 'permission', 'selection', 'editor', 'dispose', 'cancel'] as const)(
  'Svelte bullet dialog ignores a late picture after %s',
  async (reason) => {
    const editor = makeEditor()
    const view = bullet(editor)
    click(button(view.target, 'ribbonBulletPicture'))
    const pending = deferred<ArrayBuffer>()
    file(view.target, pending.promise)
    flushSync(() => {
      if (reason === 'readOnly') editor.setEditable(false)
      if (reason === 'permission') view.props.canEdit = false
      if (reason === 'selection') editor.commands.setTextSelection(12)
      if (reason === 'editor') view.props.editor = makeEditor()
      if (reason === 'cancel') click(button(view.target, 'ribbonCancel'))
    })
    if (reason === 'dispose') await view.dispose()
    pending.resolve(new Uint8Array([1]).buffer)
    await settle()
    expect(view.target.querySelector('img')).toBeNull()
    expect(view.apply).not.toHaveBeenCalled()
  },
)

it('Svelte list dialogs dismiss without applying and release pending work', async () => {
  const opener = document.body.appendChild(document.createElement('button'))
  opener.focus()
  const view = bullet()
  // a device font enumeration still running when the dialog goes
  const fonts = deferred<unknown[]>()
  Object.defineProperty(window, 'queryLocalFonts', {
    value: () => fonts.promise,
    configurable: true,
  })
  const fontField = view.target.querySelector<HTMLButtonElement>(
    `[role="combobox"][aria-label="${translate('en', 'ribbonBulletFont')}"]`,
  )!
  click(fontField)
  click(view.target.querySelector<HTMLElement>('[data-font-list-all]')!)
  click(fontField)
  // a native modal dialog keeps Tab inside (browser E2E covers it)
  expect(view.target.querySelector('dialog')!.open).toBe(true)
  button(view.target, 'ribbonOk').focus()
  flushSync(() =>
    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    ),
  )
  expect(view.close).toHaveBeenCalledOnce()
  click(button(view.target, 'ribbonOk'))
  expect(view.apply).not.toHaveBeenCalled()
  await view.dispose()
  fonts.resolve([{ family: 'Late font' }])
  await settle()
  expect(document.activeElement).toBe(opener)
})

it('Svelte list dialog callbacks preserve document presets, recents and undo', () => {
  const editor = makeEditor()
  const initial = editor.state.doc.toJSON()
  const ctx: NumberingContext = {
    withStoreUndo: (change) => change(),
    editor,
    doc: { parsed: { numbering: new Map() } } as never,
    pendingNumbering: EMPTY_PENDING_NUMBERING,
    setPendingNumbering: (update) => {
      ctx.pendingNumbering = update(ctx.pendingNumbering)
    },
    numIdFloorRef: { current: 0 },
    setStatus: () => {},
  }
  const view = render(DefineNumberFormatDialog, {
    editor,
    lang: 'en',
    onClose: vi.fn(),
    onApply: (levels: CustomNumberingLevel[]) => {
      const numId = createCustomListDef(ctx, levels)!
      rememberListPreset('numbers', levels)
      editor.chain().setNode('docListItem', { kind: 'ordered', numId, ilvl: 0 }).run()
    },
  })
  type(field(view.target, 'ribbonListFormatText'), '(%1)')
  click(button(view.target, 'ribbonOk'))
  expect(editor.state.doc.firstChild!.type.name).toBe('docListItem')
  expect(recentListPresets('numbers')[0][0].lvlText).toBe('(%1)')
  expect(
    documentListPresets(editor.storage.listNumbering.defs.values()).numbers[0][0].lvlText,
  ).toBe('(%1)')
  editor.commands.undo()
  expect(editor.state.doc.toJSON()).toEqual(initial)
})

it('a refused length moves no other length of the Multilevel dialog', () => {
  setMeasurementUnit('in')
  const apply = vi.fn()
  const view = render(DefineMultilevelDialog, {
    initial: [{ ...base, indentLeft: 720, hanging: 360 }],
    styles: [],
    onApply: apply,
    onClose: vi.fn(),
    lang: 'en',
  } as ComponentProps<typeof DefineMultilevelDialog>)
  const text = field(view.target, 'ribbonTextIndent')
  for (const typed of ['0', '0e', '0em']) type(text, typed)
  click(button(view.target, 'ribbonOk'))
  expect(text.value).toBe('0.5')
  expect(apply.mock.calls[0]![0][0]).toMatchObject({ indentLeft: 720, hanging: 360 })
})

it('Svelte list dialogs switch all five titles live and retain an unfinished length draft', () => {
  const bulletView = bullet()
  const number = render(DefineNumberFormatDialog, {
    onApply: vi.fn(),
    onClose: vi.fn(),
    lang: 'en',
  } as ComponentProps<typeof DefineNumberFormatDialog>)
  const multi = render(DefineMultilevelDialog, {
    styles: [],
    onApply: vi.fn(),
    onClose: vi.fn(),
    lang: 'en',
  } as ComponentProps<typeof DefineMultilevelDialog>)
  const value = render(SetNumberingValueDialog, {
    numFmt: 'decimal',
    lvlText: '%1.',
    currentValue: 1,
    canContinue: false,
    onApply: vi.fn(),
    onClose: vi.fn(),
    lang: 'en',
  } as ComponentProps<typeof SetNumberingValueDialog>)
  const indents = render(AdjustListIndentsDialog, {
    level: base,
    onApply: vi.fn(),
    onClose: vi.fn(),
    lang: 'en',
  } as ComponentProps<typeof AdjustListIndentsDialog>)
  const input = field(indents.target, 'ribbonNumberPosition')
  type(input, '2.')
  for (const lang of LANGS) {
    flushSync(() => {
      bulletView.props.lang = lang
      number.props.lang = lang
      multi.props.lang = lang
      value.props.lang = lang
      indents.props.lang = lang
    })
    expect(bulletView.target.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe(
      translate(lang, 'ribbonDefineNewBullet'),
    )
    expect(number.target.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe(
      translate(lang, 'ribbonDefineNewNumber'),
    )
    expect(multi.target.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe(
      translate(lang, 'ribbonDefineNewList'),
    )
    expect(value.target.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe(
      translate(lang, 'ribbonSetNumberingValue'),
    )
    expect(indents.target.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe(
      translate(lang, 'ribbonAdjustListIndents'),
    )
    expect(input.value).toBe('2.')
    expect(document.activeElement).toBe(input)
  }
})

it('Svelte list dialog dropdown Escape closes its options before dismissing the dialog', () => {
  const view = bullet()
  const combo = view.target.querySelector<HTMLButtonElement>('[role="combobox"]')!
  combo.focus()
  click(combo)
  flushSync(() =>
    combo.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    ),
  )
  expect(combo.getAttribute('aria-expanded')).toBe('false')
  expect(view.close).not.toHaveBeenCalled()
  flushSync(() =>
    combo.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    ),
  )
  expect(view.close).toHaveBeenCalledOnce()
})

it('Svelte number formats retain automatic marker settings and the full format catalogue', () => {
  const apply = vi.fn()
  const view = render(DefineNumberFormatDialog, {
    initial: {
      ...base,
      font: 'Imported Font',
      color: 'AABBCC',
      bold: true,
      italic: true,
      szHalfPoints: 24,
    },
    onApply: apply,
    onClose: vi.fn(),
    lang: 'en',
  })
  click(view.target.querySelector<HTMLButtonElement>('.list-dialog-fontname .list-dialog-link')!)
  type(field(view.target, 'ribbonMarkerSizePt'), '')
  click(view.target.querySelector<HTMLButtonElement>('.list-dialog-color .list-dialog-link')!)
  click(field(view.target, 'ribbonMarkerBold'))
  click(field(view.target, 'ribbonMarkerItalic'))
  for (const numFmt of LIST_NUM_FMTS) pick(view.target, 'ribbonListNumStyle', numFmt)
  click(button(view.target, 'ribbonOk'))
  expect(apply.mock.calls[0][0][0]).toEqual({ ...base, numFmt: 'none', start: 1 })
})

it('the marker font field picks through the shared picker and Automatic clears it', async () => {
  const apply = vi.fn()
  const view = render(DefineNumberFormatDialog, {
    initial: { ...base, font: 'Imported Font' },
    onApply: apply,
    onClose: vi.fn(),
    lang: 'en',
  })
  const fontField = view.target.querySelector<HTMLButtonElement>(
    `[role="combobox"][aria-label="${translate('en', 'ribbonBulletFont')}"]`,
  )!
  const automatic = view.target.querySelector<HTMLButtonElement>(
    '.list-dialog-fontname .list-dialog-link',
  )!
  expect(fontField.textContent).toContain('Imported Font')
  click(automatic)
  expect(fontField.textContent).toContain(translate('en', 'ribbonAuto'))
  expect(automatic.disabled).toBe(true)
  await pickFont(view.target, 'Lato')
  expect(fontField.getAttribute('data-value')).toBe('Lato')
  expect(document.activeElement).toBe(fontField)
  click(button(view.target, 'ribbonOk'))
  expect(apply.mock.calls[0][0][0]).toMatchObject({ font: 'Lato' })
})

it("the marker font field lists the document's fonts and the Office families with their faces", async () => {
  // only Arial is installed among the common families the picker probes
  resetDeviceFonts()
  vi.stubGlobal(
    'FontFace',
    class {
      constructor(
        _family: string,
        private src: string,
      ) {}
      load() {
        return this.src === 'local("Arial")'
          ? Promise.resolve(this)
          : Promise.reject(new Error('not installed'))
      }
    },
  )
  const editor = makeEditor()
  editor.commands.selectAll()
  editor.commands.setMark('docTextStyle', { fontAscii: 'Calibri' })
  editor.commands.setTextSelection(2)
  const view = render(DefineBulletDialog, {
    editor,
    onApply: vi.fn(),
    onClose: vi.fn(),
    lang: 'en',
  } as ComponentProps<typeof DefineBulletDialog>)
  click(
    view.target.querySelector<HTMLButtonElement>(
      `[role="combobox"][aria-label="${translate('en', 'ribbonBulletFont')}"]`,
    )!,
  )
  /** The groups the open picker lists `family` in, found through its search box. */
  const groupsOf = async (family: string) => {
    type(view.target.querySelector<HTMLInputElement>('.font-field-pop input')!, family)
    await new Promise((resolve) => setTimeout(resolve, 0))
    return [
      ...view.target.querySelectorAll<HTMLElement>(`[role="option"][data-font-family="${family}"]`),
    ].map((row) => row.dataset.group)
  }
  await vi.waitFor(() =>
    expect(view.target.querySelector('[data-font-family="Arial"]')).not.toBeNull(),
  )
  expect(await groupsOf('Arial')).toEqual(['device'])
  // the Office families draw with metric-compatible faces: listed, never unavailable
  for (const family of ['Calibri', 'Cambria', 'Times New Roman'])
    expect(await groupsOf(family)).toEqual(['gladoffice'])
  expect(
    view.target.querySelector('[data-font-family="Times New Roman"]')!.getAttribute('data-face'),
  ).toBe('Liberation Serif')
  expect(await groupsOf('Aptos')).toEqual([])
})

it('Svelte list indents clears a custom tab stop when the suffix changes', () => {
  const apply = vi.fn()
  const view = render(AdjustListIndentsDialog, {
    level: { ...base, suff: 'tab', tabStop: 1440 },
    onApply: apply,
    onClose: vi.fn(),
    lang: 'en',
  })
  pick(view.target, 'ribbonFollowNumberWith', 'space')
  expect(field(view.target, 'ribbonAddTabStopAt').disabled).toBe(true)
  click(button(view.target, 'ribbonOk'))
  expect(apply).toHaveBeenCalledExactlyOnceWith({
    indentLeft: 720,
    hanging: 360,
    suff: 'space',
    tabStop: undefined,
  })
})

it('Svelte numbering value rechecks whether continuation is still available', () => {
  const apply = vi.fn()
  const view = render(SetNumberingValueDialog, {
    numFmt: 'decimal',
    lvlText: '%1.',
    currentValue: 1,
    canContinue: true,
    onApply: apply,
    onClose: vi.fn(),
    lang: 'en',
  })
  click(field(view.target, 'ribbonContinuePreviousList'))
  flushSync(() => {
    view.props.canContinue = false
  })
  expect(button(view.target, 'ribbonOk').disabled).toBe(true)
  click(button(view.target, 'ribbonOk'))
  expect(apply).not.toHaveBeenCalled()
})

it('Svelte number dialogs preserve imported marker sizes outside the spinner range', () => {
  const apply = vi.fn()
  const view = render(DefineNumberFormatDialog, {
    initial: { ...base, szHalfPoints: 1600 },
    onApply: apply,
    onClose: vi.fn(),
    lang: 'en',
  })
  type(field(view.target, 'ribbonListFormatText'), 'Item %1')
  click(button(view.target, 'ribbonOk'))
  expect(apply).toHaveBeenCalledOnce()
  expect(apply.mock.calls[0][0][0].szHalfPoints).toBe(1600)
})
