// SPDX-License-Identifier: Apache-2.0
// What the desktop app's quick bar lists (docs/spec/desktop.md, Quick bar and file manager menus).
import { expect, it } from 'vitest'
import { platformShortcuts } from '@gladoffice/i18n'
import { listFile, startTarget, targetsOf } from '../src/convert-plan'
import { en } from '../src/settings/locales/en'
import {
  MAX_ENTRIES,
  quickBarEntries,
  type EntryInput,
  type QuickBarKey,
} from '../src/quickbar/entries'
import { acceleratorOf, macNotation } from '../src/quickbar/shortcut'

const english: EntryInput['text'] = (key, params = {}) =>
  en[key].replace(/\{(\w+)\}/g, (_, name: string) => String(params[name]))
// a dictionary in another language: none of the English words
const other: EntryInput['text'] = (key: QuickBarKey, params = {}) =>
  key === 'quickbarFromTo'
    ? `${params.from} → ${params.to}`
    : key === 'quickbarConvertTo'
      ? `→ ${params.format}`
      : `«${key}»`
const label: EntryInput['label'] = (ext) => ext.toUpperCase()
const listed = (...names: string[]) => names.map((name) => listFile(new File([], name)))

const entries = (input: Partial<EntryInput>) =>
  quickBarEntries({ files: [], recent: [], query: '', lang: 'en', text: english, label, ...input })

it('with files the bar offers every target they reach, the most useful first', () => {
  const files = listed('report.docx')
  const shown = entries({ files })
  const converts = shown.filter((entry) => entry.action.do === 'convert')
  expect(converts[0]!.action).toEqual({ do: 'convert', ext: startTarget(files, targetsOf(files)) })
  expect(converts[0]!.label).toBe('Convert to PDF')
  // a long menu is cut to the bar's size, with Open and Choose other files reachable by typing
  expect(shown.length).toBeLessThanOrEqual(MAX_ENTRIES)
  expect(entries({ files, query: 'open' })[0]!.action).toEqual({ do: 'open-given' })
  expect(entries({ files, query: 'choose' })[0]!.action).toEqual({ do: 'choose' })
  // typing a format finds it, among every target the file reaches
  const all = new Set(
    targetsOf(files).flatMap((ext) => entries({ files, query: ext }).map((entry) => entry.id)),
  )
  expect(all).toContain('convert:odt')
  expect(entries({ files, query: 'md' })[0]!.action).toEqual({ do: 'convert', ext: 'md' })
  // a file nothing opens has no conversion
  expect(entries({ files: listed('notes.xyz') }).map((entry) => entry.action.do)).toEqual([
    'open-given',
    'choose',
  ])
})

it('pdf to docx finds the PDF to DOCX conversion in any language', () => {
  for (const text of [english, other]) {
    const [first] = entries({ query: 'pdf to docx', text })
    expect(first!.action).toMatchObject({ do: 'pair', from: ['pdf'], to: 'docx' })
  }
  expect(entries({ query: 'pdf to docx' })[0]!.label).toBe('PDF to DOCX…')
  expect(entries({ query: 'pdf docx', lang: 'de', text: other })[0]!.action).toMatchObject({
    to: 'docx',
  })
  // a picture source asks for every picture format
  const [png] = entries({ query: 'png to webp' })
  expect(png!.label).toBe('Pictures to WEBP…')
  expect(png!.action).toMatchObject({ do: 'pair', to: 'webp' })
  expect((png!.action as { from: string[] }).from).toEqual(
    expect.arrayContaining(['png', 'jpg', 'jpeg', 'heic']),
  )
  // any spelling finds its pair, before a pair that only shares the target
  expect(entries({ query: 'jpeg to png' })[0]!.id).toBe('pair:images>png')
  // a picture pair asks only for the pictures that reach its target
  const svgOnly = entries({ query: 'png to mp4' }).find((entry) => entry.id === 'pair:images>mp4')
  if (svgOnly) expect((svgOnly.action as { from: string[] }).from).not.toContain('png')
  // with a file given, its own pair comes first
  expect(entries({ files: listed('photo.png'), query: 'png to webp' })[0]!.id).toBe('convert:webp')
})

it('compress image finds the lossy picture targets', () => {
  const found = entries({ query: 'compress image' })
  expect(found.length).toBeGreaterThan(0)
  for (const entry of found) expect(entry.action).toMatchObject({ do: 'pair' })
  expect(new Set(found.map((entry) => (entry.action as { to: string }).to))).toEqual(
    new Set(['jpg', 'webp', 'avif']),
  )
  // with a picture given, the same words find its lossy targets
  const given = entries({ files: listed('photo.png'), query: 'compress' })
  const ids = given.map((entry) => entry.id)
  expect(ids).toContain('convert:jpg')
  expect(ids).toContain('convert:webp')
  for (const id of ids) expect(['convert:jpg', 'convert:webp', 'convert:avif']).toContain(id)
})

it('without a query the bar shows the five newest recent files and Open a file', () => {
  // Home's order: the newest first
  const recent = Array.from({ length: 7 }, (_, index) => ({
    id: `f${6 - index}`,
    name: `file ${6 - index}.docx`,
  }))
  const shown = entries({ recent })
  expect(shown.map((entry) => entry.id)).toEqual([
    'recent:f6',
    'recent:f5',
    'recent:f4',
    'recent:f3',
    'recent:f2',
    'choose',
    'open-file',
    'open-app',
  ])
  expect(shown[0]!.detail).toBe('Recent')
  // typed, every recent file can be found
  expect(entries({ recent, query: 'file 0' })[0]!.action).toEqual({ do: 'recent', id: 'f0' })
  expect(entries({ query: '' }).map((entry) => entry.id)).toEqual([
    'choose',
    'open-file',
    'open-app',
  ])
})

it('a pressed key combination becomes a shortcut only with Ctrl, Alt or Command', () => {
  const press = (
    code: string,
    keys: Partial<Record<'ctrl' | 'alt' | 'shift' | 'meta', boolean>>,
  ) => ({
    code,
    ctrlKey: !!keys.ctrl,
    altKey: !!keys.alt,
    shiftKey: !!keys.shift,
    metaKey: !!keys.meta,
  })
  expect(acceleratorOf(press('Space', { ctrl: true, alt: true }), false)).toBe('Control+Alt+Space')
  expect(acceleratorOf(press('KeyK', { ctrl: true, shift: true }), false)).toBe('Control+Shift+K')
  expect(acceleratorOf(press('Digit5', { alt: true }), false)).toBe('Alt+5')
  expect(acceleratorOf(press('F12', { ctrl: true }), false)).toBe('Control+F12')
  expect(acceleratorOf(press('Space', { ctrl: true, alt: true, meta: true }), true)).toBe(
    'Control+Alt+Command+Space',
  )
  // Shift alone, no modifier, the Windows key, a key the main process does not take
  expect(acceleratorOf(press('KeyK', { shift: true }), false)).toBeUndefined()
  expect(acceleratorOf(press('KeyK', {}), false)).toBeUndefined()
  expect(acceleratorOf(press('KeyK', { meta: true }), false)).toBeUndefined()
  expect(acceleratorOf(press('Comma', { ctrl: true }), false)).toBeUndefined()
  expect(acceleratorOf(press('ControlLeft', { ctrl: true }), false)).toBeUndefined()
  // shown as the system writes it
  expect(platformShortcuts(macNotation('Control+Alt+Space'), 'en', false)).toBe('Ctrl+Alt+Space')
  expect(macNotation('Control+Alt+Command+Space')).toBe('⌃⌥⌘␣')
})
