// SPDX-License-Identifier: Apache-2.0
// Font embedding in Docs (docs/spec/font-embedding.md, sections 1, 2 and 5).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { buildBlankDocx, parseDocx } from '@gladoffice/docx-engine'
import type { FontEmbedSetting, FontUse, StoredFace } from '@gladoffice/platform/font-embed'
import { embedDocxFonts } from '@gladoffice/docs-core/font-embed/docx'

const embedFaces = vi.fn(
  async (_uses: readonly FontUse[], stored: readonly StoredFace[], _setting: FontEmbedSetting) => ({
    faces: stored.map((face) => ({ ...face, stored: true })),
    kept: [],
  }),
)
const fontEmbedRows = vi.fn(async (uses: readonly FontUse[]) =>
  uses.map((use) => ({
    family: use.family,
    status: 'stored' as const,
    selectable: true,
    checked: true,
    star: false,
    styles: [],
  })),
)
vi.mock('@gladoffice/fonts/embed', () => ({ embedFaces, fontEmbedRows }))

const { applyDocsFontEmbedding, openedFontEmbedding } =
  await import('../src/renderer/font-embed-save')
const { bindFontEmbedding, currentFontEmbedding, storeFontEmbedding } =
  await import('../src/web/font-embedding')

const REGULAR = new Uint8Array(
  readFileSync(join(__dirname, '../../../packages/ui/src/fonts/Carlito-Regular.ttf')),
)
const same = (a: Uint8Array, b: Uint8Array) => Buffer.from(a).equals(Buffer.from(b))

async function embeddedDocx() {
  return embedDocxFonts(
    await buildBlankDocx({}),
    [{ family: 'Test Sans', style: 'regular', bytes: REGULAR, stored: false }],
    { embed: true, scope: 'font', families: ['Test Sans'] },
  )
}

describe('Docs font embedding', () => {
  it("Docs reads a docx's embedding setting and its embedded faces as stored", async () => {
    const docx = await embeddedDocx()
    const parsed = await parseDocx(docx)
    const opened = openedFontEmbedding(parsed)
    expect(opened.setting).toEqual({ embed: true, scope: 'font', families: ['Test Sans'] })
    expect(opened.stored.map((face) => [face.family, face.style])).toEqual([
      ['Test Sans', 'regular'],
    ])
    expect(same(opened.stored[0].bytes, REGULAR)).toBe(true)
    // a save that keeps the stored setting writes the stored face back unchanged
    const saved = await applyDocsFontEmbedding(docx, parsed, null)
    expect(saved.bytes).toBe(docx)
    expect(embedFaces).toHaveBeenCalledWith(
      [{ family: 'Test Sans', text: {} }],
      opened.stored,
      opened.setting,
    )
  })

  it('a document without a setting saves without loading the font code', async () => {
    embedFaces.mockClear()
    const docx = await buildBlankDocx({})
    const parsed = await parseDocx(docx)
    expect(openedFontEmbedding(parsed).setting).toEqual({
      embed: false,
      scope: 'characters',
      families: null,
    })
    expect((await applyDocsFontEmbedding(docx, parsed, null)).bytes).toBe(docx)
    expect(embedFaces).not.toHaveBeenCalled()
  })

  it('Document properties changes the setting and marks the document unsaved', async () => {
    expect(currentFontEmbedding()).toBeNull()
    const docx = await embeddedDocx()
    const parsed = await parseDocx(docx)
    let chosen: FontEmbedSetting | null = null
    const choose = vi.fn((setting: FontEmbedSetting) => {
      chosen = setting
    })
    bindFontEmbedding({
      parsed: () => parsed,
      chosen: () => chosen,
      choose,
      docx: async () => docx,
    })
    const embedding = currentFontEmbedding()!
    const state = await embedding.state()
    expect(state.setting).toEqual({ embed: true, scope: 'font', families: ['Test Sans'] })
    expect(state.rows.map((row) => row.family)).toEqual(['Test Sans'])
    // OK with nothing changed stores nothing
    embedding.set({ embed: true, scope: 'font', families: ['Test Sans'] })
    expect(choose).not.toHaveBeenCalled()
    embedding.set({ embed: false, scope: 'font', families: ['Test Sans'] })
    expect(choose).toHaveBeenCalledTimes(1)
    expect(chosen).toEqual({ embed: false, scope: 'font', families: ['Test Sans'] })
    // a Save As choice equal to the one in force changes nothing
    await storeFontEmbedding({ embed: false, scope: 'font', families: ['Test Sans'] })
    expect(choose).toHaveBeenCalledTimes(1)
    await storeFontEmbedding({ embed: true, scope: 'characters', families: null })
    expect(chosen).toEqual({ embed: true, scope: 'characters', families: null })
    bindFontEmbedding(null)
    expect(currentFontEmbedding()).toBeNull()
  })
})
