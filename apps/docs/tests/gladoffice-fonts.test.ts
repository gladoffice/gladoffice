// SPDX-License-Identifier: Apache-2.0
// docs/spec/fonts.md, Docs; docs/spec/docs-font-group-ui.md, GladOffice fonts.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount } from 'svelte'
import { Editor } from '@tiptap/core'
import { HOSTED } from '@gladoffice/fonts'
import { resetDeviceFonts } from '@gladoffice/fonts/device'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { setModuleLang, translate } from '@gladoffice/docs-core/i18n/locale'
import {
  cssFontFamily,
  hasCalibratedAlias,
  lineHeightFactor,
} from '@gladoffice/docs-core/line-metrics'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { computeFormatState } from '../src/renderer/components/ribbon-format-state'
import { loadFile, type FileActionContext } from '../src/renderer/file-actions'
import { createComponentProps } from '../src/web-svelte/component-props.svelte'
import FontGroup from '../src/web-svelte/FontGroup.svelte'
import type { FontGroupProps } from '../src/web-svelte/font-group-props'

/** The families Docs asked to load (the picker's own preview loads are not counted). */
const ensured = vi.hoisted(() => [] as string[])
vi.mock('@gladoffice/fonts', async (original) => ({
  ...(await original<typeof import('@gladoffice/fonts')>()),
  ensureFont: async (family: string) => {
    ensured.push(family)
  },
}))
// jsdom has no canvas: every declared font is reported missing, as on a bare machine
vi.mock('@gladoffice/docs-core/font-check', async (original) => ({
  ...(await original<typeof import('@gladoffice/docs-core/font-check')>()),
  checkMissingFonts: (names: string[]) => names.map((name) => ({ name, substitute: null })),
}))

const editors: Editor[] = []
const disposers: (() => void)[] = []
beforeEach(() => {
  resetDeviceFonts()
  ensured.length = 0
})
afterEach(() => {
  vi.unstubAllGlobals()
  for (const dispose of disposers.splice(0)) dispose()
  for (const editor of editors.splice(0)) if (!editor.isDestroyed) editor.destroy()
  document.body.replaceChildren()
})

function makeEditor() {
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [
        {
          type: 'docParagraph',
          content: [
            {
              type: 'text',
              text: 'GladOffice text',
              marks: [{ type: 'docTextStyle', attrs: { fontAscii: 'Calibri' } }],
            },
          ],
        },
      ],
    },
  })
  editors.push(editor)
  editor.commands.selectAll()
  return editor
}

function fontGroup(editor: Editor) {
  const props: FontGroupProps = createComponentProps({
    editor,
    fs: computeFormatState(editor),
    lang: 'en',
    hasDoc: true,
    canEdit: true,
    readOnly: false,
    documentKey: 'doc',
    dropdown: null,
    stepFontSize: vi.fn(),
    setDropdown: (update: (old: string | null) => string | null) => {
      props.dropdown = update(props.dropdown ?? null)
    },
    penColor: null,
    onPenColorChange: vi.fn(),
    penHighlight: 'yellow',
    onPenHighlightChange: vi.fn(),
  })
  const target = document.body.appendChild(document.createElement('div'))
  const component = mount(FontGroup, { target, props })
  flushSync()
  disposers.push(() => void unmount(component))
  return { target, props }
}

/** Picks `family` from the ribbon's shared picker, found by typing its name. */
async function pick(view: { target: HTMLElement; props: FontGroupProps }, family: string) {
  view.props.fs = computeFormatState(view.props.editor)
  const box = view.target.querySelector<HTMLInputElement>('.rb-font-family')!
  box.focus()
  box.value = family
  box.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste' }))
  await tick()
  const row = await vi.waitFor(() => {
    const found = view.target.querySelector<HTMLElement>(
      `.rb-font-family-menu [data-font-family="${family}"]`,
    )
    expect(found).not.toBeNull()
    return found!
  })
  return row
}

/** The font-family the editor draws the text with. */
const drawn = (editor: Editor) =>
  editor.view.dom.querySelector<HTMLElement>('span[style*="font-family"]')!.style.fontFamily

it("picking an GladOffice font in Docs renders it and keeps calibrated families' layout", async () => {
  const editor = makeEditor()
  const view = fontGroup(editor)

  // an GladOffice font: the text draws in it and Docs loads it
  const lato = await pick(view, 'Lato')
  lato.click()
  await tick()
  expect(editor.getAttributes('docTextStyle').fontAscii).toBe('Lato')
  expect(drawn(editor)).toMatch(/^["']Lato["']/)
  expect(ensured).toEqual(['Lato'])

  // a family Docs draws with a calibrated stand-in keeps it and is never loaded
  const factor = lineHeightFactor('Montserrat')
  const montserrat = await pick(view, 'Montserrat')
  // its row is not previewed in the GladOffice face either
  expect(montserrat.querySelector<HTMLElement>('.name')!.style.fontFamily).toBe('')
  montserrat.click()
  await tick()
  expect(editor.getAttributes('docTextStyle').fontAscii).toBe('Montserrat')
  expect(drawn(editor)).toContain('Montserrat GO')
  expect(lineHeightFactor('Montserrat')).toBe(factor)
  expect(ensured).toEqual(['Lato'])
})

it('every GladOffice family Docs draws with a calibrated stand-in is kept unloaded', () => {
  // the stand-ins that hold whatever is installed (missing-font substitutions excluded)
  const calibrated =
    /'(?!(?:Noto (?:Sans|Serif) CJK|KR Theme Latin|Naskh Digits) GO')[^']* GO'|'GladOffice (?:Poppins|Gothic KR|Che Latin KR)'|'Noto Naskh Arabic (?:W|TA|SA)'/
  for (const family of Object.keys(HOSTED)) {
    const chain = cssFontFamily(family)
    const standIn = calibrated.test(chain) || !chain.startsWith(`'${family}'`)
    expect([family, hasCalibratedAlias(family)]).toEqual([family, standIn])
  }
})

it('a document naming GladOffice fonts loads them on open and leaves them out of the missing-font notice', async () => {
  setModuleLang('en')
  // jsdom has no CSS.escape (the open path's style sheet uses it)
  vi.stubGlobal('CSS', { escape: (value: string) => value.replace(/[^\w-]/g, (c) => `\\${c}`) })
  const editor = makeEditor()
  const run = (font: string, text: string) =>
    `<w:r><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}"/></w:rPr><w:t>${text}</w:t></w:r>`
  const bytes = await buildDocx({
    bodyXml: `<w:p>${run('Lato', 'GladOffice')}${run('Garamond', 'Device')}${run('Montserrat', 'Calibrated')}</w:p>`,
  })
  const setStatus = vi.fn()
  const known: Partial<FileActionContext> = {
    editor,
    setStatus,
    dirtyRef: { current: false },
  }
  // every other setter of the open path is a no-op here
  const ctx = new Proxy(known, {
    get: (target, key) =>
      key in target ? target[key as keyof typeof target] : key === 'then' ? undefined : vi.fn(),
  }) as FileActionContext
  const outcome = await loadFile(ctx, { path: 'Fonts.docx', name: 'Fonts.docx', hash: 'h', bytes })
  expect(outcome).toBe('ok')
  expect(ensured).toContain('Lato')
  expect(ensured).not.toContain('Montserrat')
  // the calibrated Montserrat is still substituted; the GladOffice Lato is not missing
  expect(setStatus).toHaveBeenLastCalledWith(
    translate('en', 'appFontsMissing', { names: 'Garamond, Montserrat' }),
  )
  const status = setStatus.mock.calls.at(-1)![0] as string
  expect(status).not.toContain('Lato')
})
