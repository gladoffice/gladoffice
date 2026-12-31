// SPDX-License-Identifier: Apache-2.0
// The conversion table's reader (docs/spec/conversions.md, 10.1).
import { describe, expect, it } from 'vitest'
import {
  allTargetExtensions,
  categoryOf,
  conversions,
  openWith,
  targetsFor,
} from '../src/conversions'

const exts = (name: string, on?: Parameters<typeof targetsFor>[1]) =>
  targetsFor(name, on).map(({ kind, target }) => `${kind}:${target.ext}`)

describe('the conversion table', () => {
  it("targetsFor finds a file's targets through its kind and its Open with choices", () => {
    // its own kind: a Word document saves as PDF through Docs' Export
    expect(exts('report.DOCX')).toEqual(expect.arrayContaining(['docs:pdf', 'docs:odt']))
    // a CSV opens in Sheets first, then Code & Text: Sheets' targets come first, Code &
    // Text adds what Sheets does not write (JSON is Sheets', YAML is Code & Text's)
    const csv = exts('data.csv')
    expect(csv.indexOf('sheets:xlsx')).toBeLessThan(csv.indexOf('code:yaml'))
    expect(csv).not.toContain('code:json')
    // a video plays in the viewer and opens its sound in Audio
    expect(exts('clip.mp4')).toEqual(expect.arrayContaining(['video:gif', 'audio:mp3']))
    // `from`: a .pptm keeps its own type, a .pptx does not offer it
    expect(exts('deck.pptm')).toContain('slides:pptm')
    expect(exts('deck.pptx')).not.toContain('slides:pptm')
    // each extension once per document kind, the first kind winning
    const svg = targetsFor('logo.svg', { svg: true })
    expect(svg[0]).toMatchObject({ kind: 'svg', target: { ext: 'png', via: 'picture-batch' } })
    expect(svg.filter(({ target }) => target.ext === 'png')).toHaveLength(1)
    // nothing for a file no kind opens
    expect(targetsFor('data.bin')).toEqual([])
    expect(targetsFor('README')).toEqual([])
  })

  it('a Markdown file reaches PDF through Docs', () => {
    expect(targetsFor('notes.md')).toContainEqual({
      kind: 'docs',
      target: expect.objectContaining({ ext: 'pdf', via: 'export' }),
    })
    expect(categoryOf('notes.md')).toBe('code')
    // Word and EPUB come from the file's own kind first: Code & Text's Export to Word and to
    // EPUB, headless since 2026-11-17 (conversions.md 10.7)
    expect(targetsFor('notes.md')).toContainEqual({
      kind: 'code',
      target: expect.objectContaining({ ext: 'docx', via: 'export', id: 'docx' }),
    })
  })

  it('a document reaches a presentation by its headings, plain text does not', () => {
    for (const name of ['plan.docx', 'plan.md'])
      expect(targetsFor(name)).toContainEqual({
        kind: 'docs',
        target: expect.objectContaining({ ext: 'glad', via: 'outline-deck' }),
      })
    expect(exts('plan.txt')).not.toContain('docs:glad')
  })

  it('a deck and an outline reach a website and a video, a table does not', () => {
    for (const id of ['site', 'video']) {
      const target = (via: string) => expect.objectContaining({ id, ext: id, file: 'glad', via })
      for (const name of ['plan.docx', 'plan.md'])
        expect(targetsFor(name)).toContainEqual({ kind: 'docs', target: target('outline-deck') })
      expect(targetsFor('talk.pptx')).toContainEqual({
        kind: 'slides',
        target: target('deck-turn'),
      })
      expect(targetsFor('talk.glad')).toContainEqual({
        kind: 'design',
        target: expect.objectContaining({ id, docKind: ['deck'] }),
      })
      expect(exts('sales.csv')).not.toContain(`sheets:${id}`)
    }
  })

  it('a video reaches a presentation', () => {
    expect(targetsFor('film.glad')).toContainEqual({
      kind: 'design',
      target: { id: 'deck', ext: 'deck', file: 'glad', via: 'deck-turn', docKind: ['video'] },
    })
    expect(exts('talk.pptx')).not.toContain('slides:deck')
  })

  it('a table reaches a presentation by its columns of numbers', () => {
    for (const name of ['sales.csv', 'sales.xlsx', 'sales.ods'])
      expect(targetsFor(name)).toContainEqual({
        kind: 'sheets',
        target: expect.objectContaining({ ext: 'glad', via: 'outline-deck' }),
      })
  })

  it('a format only a dialog writes comes last and only where nothing else writes it', () => {
    const md = targetsFor('notes.md')
    // no dialog-only target is left for Markdown; each extension is offered once
    expect(md.some(({ target }) => target.via === 'ui')).toBe(false)
    expect(md.filter(({ target }) => target.ext === 'docx')).toHaveLength(1)
    expect(md).toContainEqual({
      kind: 'code',
      target: expect.objectContaining({ ext: 'epub', via: 'export', options: 'epub' }),
    })
    // the PDF editor's Combine files stays a dialog: the pdf kind never opens its sources
    expect(targetsFor('a.pdf').some(({ target }) => target.via === 'ui')).toBe(false)
  })

  it('allTargetExtensions lists each extension once', () => {
    const all = allTargetExtensions()
    expect(new Set(all).size).toBe(all.length)
    expect(all).toEqual(expect.arrayContaining(['pdf', 'docx', 'png', 'webp', 'mp3', 'csv']))
  })

  it('feature switches leave out a kind that is off', () => {
    // the 3D editor writes what the model viewer writes: the viewer, first, wins either way
    expect(exts('chair.gltf', { '3d': true })).toEqual(['model:glb', 'model:obj', 'model:stl'])
    expect(exts('chair.gltf', { '3d': false })).toEqual(['model:glb', 'model:obj', 'model:stl'])
    expect(categoryOf('logo.svg', { svg: false })).toBe('code')
    expect(conversions.find((entry) => entry.kind === 'scene3d')?.feature).toBe('3d')
  })

  it('openWith lists each shared format once, its default editor first', () => {
    const svg = openWith.find((entry) => entry.extensions.includes('svg'))
    expect(svg?.editors[0]).toBe('svg')
    const all = openWith.flatMap((entry) => entry.extensions)
    expect(new Set(all).size).toBe(all.length)
  })

  it('pictures and drawings are one category', () => {
    expect(categoryOf('photo.HEIC')).toBe('images')
    expect(categoryOf('logo.svg', { svg: true })).toBe('images')
    expect(categoryOf('song.mp3')).toBe('audio')
    // the Subtitle editor's formats come first (docs/spec/subtitles.md, 9)
    expect(categoryOf('film.srt')).toBe('subtitles')
    expect(categoryOf('data.bin')).toBeUndefined()
  })
})
