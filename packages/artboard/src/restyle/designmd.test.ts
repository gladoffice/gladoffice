// SPDX-License-Identifier: Apache-2.0
// Importing a DESIGN.md in the editor (docs/spec/stylepick.md 8.1), with the stand-in engine
// (test-engine.ts): one undo step, fonts loaded and text refitted before the commit, the
// imported options carried by the .glad file and kept by a later item change. The real
// engine's part is packages/stylepick/tests/designmd-import.test.ts.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { editor, findElement } from '../store/editorStore.svelte'
import type { ArtboardDocument, TextElement } from '../types'
import { createDocument, createText } from '../utils/factory'
import { parseGladOfficeFile, serializeDoc } from '../export/gladoffice-file'
import { noTokens, servedFamily } from './designmd'
import { fakeDesignService, fontWidthMeasurer } from './test-engine'

const MD = [
  '# Acme — design system',
  '```css',
  ":root { --color-text: #10203A; --font-heading: 'inter'; }",
  '```',
].join('\n')

function sample(): ArtboardDocument {
  const doc = createDocument({ width: 1000, height: 800 })
  doc.pages[0]!.elements = [
    createText({
      id: 'title',
      text: 'Title',
      width: 400,
      height: 50,
      fontSize: 40,
      fontFamily: 'Orig',
    }),
    createText({
      id: 'mine',
      text: 'Mine',
      width: 400,
      height: 50,
      fontSize: 20,
      fontFamily: 'Orig',
    }),
  ]
  const mine = doc.pages[0]!.elements[1] as TextElement
  mine.color = '#ABCDEF'
  mine.custom = ['color']
  return doc
}

const text = (id: string) => findElement(editor.doc.pages[0]!, id) as TextElement

describe('Import DESIGN.md in the editor', () => {
  let loadFonts: ReturnType<typeof vi.fn<(texts: TextElement[]) => Promise<void>>>

  beforeEach(() => {
    loadFonts = vi.fn(async (_texts: TextElement[]) => {})
    editor.loadDoc(sample())
    editor.setDesignService(fakeDesignService(), {
      loadFonts,
      measurer: async () => fontWidthMeasurer,
    })
  })

  it('Import DESIGN.md applies colour, fonts and shapes in one undo step', async () => {
    const before = editor.doc
    const steps = editor.past.length
    const report = await editor.importDesignMd(MD)
    expect(report).toEqual({
      name: 'Acme',
      applied: ['colours', 'fonts'],
      missing: [],
      contrastFixed: false,
    })
    expect(editor.past.length).toBe(steps + 1)
    expect(text('title').color).toBe('#10203A')
    // the served family's own spelling, its faces loaded before the commit
    expect(text('title').fontFamily).toBe('Inter')
    expect(loadFonts).toHaveBeenCalled()
    expect(editor.doc.design?.items).toMatchObject({ colour: 'designmd:c', fonts: 'designmd:f' })
    editor.undo()
    expect(editor.doc).toBe(before)
  })

  it('hand-set properties stay', async () => {
    await editor.importDesignMd(MD)
    expect(text('mine').color).toBe('#ABCDEF')
    expect(text('mine').fontFamily).toBe('Inter')
  })

  it('the imported options survive save and load and a later item change', async () => {
    await editor.importDesignMd(MD)
    const loaded = parseGladOfficeFile(serializeDoc(editor.doc))
    expect(loaded.design?.imported).toEqual(editor.doc.design?.imported)
    editor.loadDoc(loaded)
    expect(await editor.applyDesign({ lines: 'lines-a' })).toBe(true)
    expect(editor.doc.design?.items).toMatchObject({ colour: 'designmd:c', lines: 'lines-a' })
    expect(editor.doc.design?.imported?.colour?.id).toBe('designmd:c')
    // a malformed record is dropped on load, the rest of the design stays
    const broken = JSON.parse(serializeDoc(editor.doc))
    broken.design.imported = { colour: 'nope' }
    const reloaded = parseGladOfficeFile(JSON.stringify(broken))
    expect(reloaded.design?.imported).toBeUndefined()
    expect(reloaded.design?.items.colour).toBe('designmd:c')
  })

  it('a file without colour tokens changes nothing', async () => {
    const before = editor.doc
    const error = await editor.importDesignMd('# Notes').catch((e: unknown) => e)
    expect(noTokens(error)).toBe(true)
    expect(editor.doc).toBe(before)
  })

  it('font names are matched ignoring case and spacing', () => {
    expect(servedFamily('inter')).toBe('Inter')
    expect(servedFamily('SOURCE serif 4')).toBe(servedFamily('Source Serif 4'))
    expect(servedFamily('Acme Display Nope')).toBeUndefined()
  })
})
