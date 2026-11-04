// SPDX-License-Identifier: Apache-2.0
import { expect, it, vi } from 'vitest'
import { createDocumentCommands, documentFileItems } from '../src/renderer/document-commands'
import { setModuleLang } from '@gladoffice/docs-core/i18n/locale'
import { strings } from '@gladoffice/docs-core/i18n/strings'
import type { Lang } from '@gladoffice/i18n'

vi.mock('react', () => {
  throw new Error('Document commands must not import React')
})

function setup() {
  setModuleLang('en')
  let loaded = true
  const actions = {
    hasDocument: () => loaded,
    print: vi.fn(),
    exportHtml: vi.fn(async () => {}),
    preferences: vi.fn(),
    shortcuts: vi.fn(),
    zoom: vi.fn(),
    canIndent: () => loaded,
    hangingIndent: vi.fn(),
  }
  return {
    actions,
    commands: createDocumentCommands(actions),
    unload: () => {
      loaded = false
    },
  }
}

it('Docs document command launchers share enabled state and dispatch', async () => {
  const { actions, commands, unload } = setup()
  const items = documentFileItems(commands)
  expect(items.map((item) => item.label)).toEqual([
    'Print',
    'Export',
    'Preferences',
    'Keyboard Shortcuts',
  ])
  for (const item of items) {
    if (item.children) for (const child of item.children) await child.onSelect()
    else await item.onSelect()
  }
  for (const action of [actions.print, actions.preferences, actions.shortcuts]) {
    expect(action).toHaveBeenCalledOnce()
  }
  expect(actions.exportHtml).toHaveBeenCalledTimes(2)
  expect(actions.exportHtml).toHaveBeenNthCalledWith(1, 'single')
  expect(actions.exportHtml).toHaveBeenNthCalledWith(2, 'folder')
  unload()
  expect(documentFileItems(commands).map((item) => item.disabled)).toEqual([
    true,
    true,
    false,
    false,
  ])
  expect(await commands.execute('print')).toBe(false)
  expect(await commands.execute('export-html')).toBe(false)
  expect(actions.print).toHaveBeenCalledOnce()
  expect(actions.exportHtml).toHaveBeenCalledTimes(2)
})

it('Docs document shortcuts claim print, help and zoom before browser handling', async () => {
  const { actions, commands } = setup()
  for (const [code, action, value] of [
    ['KeyP', actions.print],
    ['Slash', actions.shortcuts],
    ['Equal', actions.zoom, 1],
    ['Minus', actions.zoom, -1],
    ['Digit0', actions.zoom, 0],
  ] as const) {
    for (const modifier of ['ctrlKey', 'metaKey']) {
      const key = new KeyboardEvent('keydown', { code, [modifier]: true, cancelable: true })
      const result = commands.dispatchShortcut(key, { inEditor: false })
      expect(key.defaultPrevented).toBe(true)
      expect(await result).toBe(true)
      if (value !== undefined) expect(action).toHaveBeenLastCalledWith(value)
      else expect(action).toHaveBeenCalled()
    }
  }
  const superscript = new KeyboardEvent('keydown', {
    code: 'Equal',
    ctrlKey: true,
    shiftKey: true,
    cancelable: true,
  })
  expect(await commands.dispatchShortcut(superscript, { inEditor: true })).toBe(false)
  expect(superscript.defaultPrevented).toBe(false)
})

it('Docs HTML format labels fall back to English until translated', () => {
  const { commands } = setup()
  const locales = Object.keys(strings) as Lang[]
  expect(locales).toHaveLength(21)
  for (const lang of locales) {
    const label = strings[lang].appExportHtml
    expect(typeof label, lang).toBe('string')
    expect(label.length, lang).toBeGreaterThan(0)
    expect(label.length, lang).toBeLessThan(80)
    expect(label.match(/\{[^}]+\}/g) ?? [], lang).toEqual([])
    setModuleLang(lang)
    expect(commands.state('export-html').label, lang).toBe('HTML (single file)')
    expect(commands.state('export-html-folder').label, lang).toBe('HTML (website folder .zip)')
  }
  setModuleLang('en')
})

it('Docs hanging indent claims editor keys while leaving browser tab shortcuts alone', async () => {
  const { actions, commands, unload } = setup()
  const key = (code: string, extra: KeyboardEventInit = {}) =>
    new KeyboardEvent('keydown', {
      code,
      ctrlKey: true,
      altKey: true,
      shiftKey: true,
      cancelable: true,
      ...extra,
    })
  expect(await commands.dispatchShortcut(key('BracketRight'), { inEditor: true })).toBe(true)
  expect(actions.hangingIndent).toHaveBeenLastCalledWith(1)
  expect(await commands.dispatchShortcut(key('BracketLeft'), { inEditor: true })).toBe(true)
  expect(actions.hangingIndent).toHaveBeenLastCalledWith(-1)
  expect(await commands.dispatchShortcut(key('BracketRight'), { inEditor: false })).toBe(false)
  for (const shiftKey of [true, false]) {
    const tab = key('KeyT', { altKey: false, shiftKey })
    expect(await commands.dispatchShortcut(tab, { inEditor: true })).toBe(false)
    expect(tab.defaultPrevented).toBe(false)
  }
  unload()
  expect(await commands.dispatchShortcut(key('BracketRight'), { inEditor: true })).toBe(false)
  expect(actions.hangingIndent).toHaveBeenCalledTimes(2)
})

it('Docs File menu offers Export PDF and Export Pages as Images when the host can', async () => {
  setModuleLang('en')
  let loaded = true
  const actions = {
    hasDocument: () => loaded,
    print: vi.fn(),
    exportPdf: vi.fn(async () => true),
    exportImages: vi.fn(async () => true),
    exportHtml: vi.fn(async () => {}),
    preferences: vi.fn(),
    shortcuts: vi.fn(),
    zoom: vi.fn(),
    canIndent: () => loaded,
    hangingIndent: vi.fn(),
  }
  const commands = createDocumentCommands(actions)
  const items = documentFileItems(commands)
  expect(items.map((item) => item.label)).toEqual([
    'Print',
    'Export PDF',
    'Export Pages as Images…',
    'Export',
    'Preferences',
    'Keyboard Shortcuts',
  ])
  expect(items[3]!.children!.map((item) => item.label)).toEqual([
    'HTML (single file)',
    'HTML (website folder .zip)',
  ])
  expect(items.map((item) => item.document)).toEqual([true, true, true, true, false, false])
  expect(items.map((item) => item.separatorBefore)).toEqual([true, false, false, false, true, false])
  await items[1]!.onSelect()
  await items[2]!.onSelect()
  expect(actions.exportPdf).toHaveBeenCalledOnce()
  expect(actions.exportImages).toHaveBeenCalledOnce()
  loaded = false
  expect(documentFileItems(commands).map((item) => item.disabled)).toEqual([
    true,
    true,
    true,
    true,
    false,
    false,
  ])
  expect(await commands.execute('export-pdf')).toBe(false)
  expect(await commands.execute('export-images')).toBe(false)
  expect(actions.exportPdf).toHaveBeenCalledOnce()
  expect(actions.exportImages).toHaveBeenCalledOnce()
})
