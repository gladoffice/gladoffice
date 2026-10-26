// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  bubbleLines,
  dropFormats,
  homeCategories,
  editorKinds,
  editors,
  fileKind,
  gladKind,
  kindForFile,
  tileKind,
  formatBytes,
  messageForError,
  supportedExtensions,
  readHashRoute,
} from '../src/file-kind'

describe('file routing', () => {
  it.each([
    ['Draft.DOCX', 'docs'],
    ['Macro.DOCM', 'docs'],
    ['Template.dotx', 'docs'],
    ['MacroTemplate.dotm', 'docs'],
    ['Budget.xlsx', 'sheets'],
    ['Talk.pptx', 'slides'],
    // through the office converter (docs/spec/editors.md, Opening PowerPoint files)
    ['Old.ppt', 'slides'],
    ['Deck.ODP', 'slides'],
    ['Notes.MD', 'code'],
    ['page.htm', 'code'],
    ['logo.svg', 'code'],
    // spreadsheets Excel opens (docs/spec/architecture.md, File formats)
    ['data.csv', 'sheets'],
    ['data.TSV', 'sheets'],
    ['Old.xls', 'sheets'],
    ['Macros.xlsm', 'sheets'],
    ['Binary.xlsb', 'sheets'],
    ['Libre.ods', 'sheets'],
    ['Scan.PDF', 'pdf'],
    ['Poster.GLAD', 'design'],
  ])('routes %s to %s', (name, kind) => expect(fileKind(name)).toBe(kind))
  it('uses a supported MIME type when an extension is absent', () => {
    expect(fileKind('download', 'application/pdf')).toBe('pdf')
    for (const mime of [
      'application/vnd.ms-word.document.macroEnabled.12',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.template',
      'application/vnd.ms-word.template.macroEnabled.12',
    ]) {
      expect(fileKind('download', mime)).toBe('docs')
    }
    expect(fileKind('download', 'text/html')).toBe('code')
    expect(fileKind('notes', 'text/x-anything')).toBe('code')
    expect(fileKind('export', 'text/csv')).toBe('sheets')
    expect(fileKind('export', 'application/vnd.ms-excel')).toBe('sheets')
    expect(fileKind('export', 'application/vnd.oasis.opendocument.spreadsheet')).toBe('sheets')
  })
  it('never guesses an unsupported file is a document', () => {
    expect(fileKind('archive.zip')).toBeUndefined()
    expect(fileKind('program.exe', 'application/octet-stream')).toBeUndefined()
    expect(fileKind('')).toBeUndefined()
  })
  it('a .glad deck opens in Slides and every other kind in Design', () => {
    const file = (doc: object) => ({
      name: 'Talk.glad',
      mimeType: 'application/vnd.gladoffice+json',
      bytes: new TextEncoder().encode(JSON.stringify(doc)),
    })
    expect(kindForFile(file({ schema: 3, kind: 'deck', pages: [] }))).toBe('slides')
    expect(kindForFile(file({ schema: 3, pages: [], kind: 'site' }))).toBe('design')
    expect(kindForFile(file({ schema: 3, pages: [] }))).toBe('design')
    // a text that only mentions a deck is not one
    const quoted = { schema: 3, pages: [{ elements: [{ text: '"kind":"deck"' }] }] }
    expect(kindForFile(file(quoted))).toBe('design')
  })
  it('a website or app shows the Website & App tile and a deck the Slides one', () => {
    const bytes = (doc: object) => new TextEncoder().encode(JSON.stringify(doc))
    expect(gladKind(bytes({ schema: 3, pages: [], kind: 'site' }))).toBe('site')
    expect(gladKind(bytes({ schema: 3, kind: 'app', pages: [] }))).toBe('app')
    expect(gladKind(bytes({ schema: 3, pages: [] }))).toBeUndefined()
    expect(tileKind('design', 'site')).toBe('web')
    expect(tileKind('design', 'app')).toBe('web')
    expect(tileKind('design', 'deck')).toBe('slides')
    expect(tileKind('design', undefined)).toBe('design')
    expect(tileKind('slides', 'deck')).toBe('slides')
    expect(tileKind('docs', 'site')).toBe('docs')
  })
  it('a legacy .gladoffice file or type is a design file', () => {
    expect(fileKind('Poster.gladoffice')).toBe('design')
    expect(fileKind('poster', 'application/vnd.gladoffice+json')).toBe('design')
    expect(supportedExtensions).toContain('.gladoffice')
    const deck = new TextEncoder().encode(JSON.stringify({ schema: 3, kind: 'deck', pages: [] }))
    expect(kindForFile({ name: 'Talk.gladoffice', mimeType: '', bytes: deck })).toBe('slides')
  })
  it('an unknown text file opens in Code & Text; binary data never does', () => {
    const text = new TextEncoder().encode('key = value\n')
    expect(kindForFile({ name: 'settings.conf', mimeType: '', bytes: text })).toBe('code')
    expect(kindForFile({ name: 'Makefile', mimeType: '', bytes: text })).toBe('code')
    const binary = new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 0x00, 0x01])
    expect(kindForFile({ name: 'program', mimeType: '', bytes: binary })).toBeUndefined()
    expect(kindForFile({ name: 'old.xls', mimeType: '', bytes: text })).toBe('sheets')
    // A short sample can look like text; the name or declared type settles it.
    const sample = new Uint8Array([0x50, 0x4b])
    expect(kindForFile({ name: 'archive.zip', mimeType: '', bytes: sample })).toBeUndefined()
    expect(kindForFile({ name: 'blob', mimeType: 'image/png', bytes: sample })).toBeUndefined()
    expect(kindForFile({ name: 'data', mimeType: 'application/json', bytes: text })).toBe('code')
  })
  it('the file picker includes Design projects and all registered editors', () => {
    expect(editorKinds).toEqual(['docs', 'sheets', 'slides', 'pdf', 'design', 'code', 'music'])
    for (const kind of editorKinds) expect(editors[kind].extensions.length).toBeGreaterThan(0)
    expect(supportedExtensions).toContain('.docx')
    expect(supportedExtensions).toContain('.pdf')
    expect(supportedExtensions).toContain('.glad')
    expect(fileKind('poster.glad')).toBe('design')
    expect(fileKind('song.gladmusic')).toBe('music')
    expect(fileKind('song', 'application/vnd.gladoffice.music+json')).toBe('music')
  })
})

describe('Home categories', () => {
  it('lists the eight categories in the spec order; Website & App opens a website canvas', () => {
    expect(homeCategories.map((c) => c.id)).toEqual([
      'docs',
      'sheets',
      'slides',
      'design',
      'web',
      'pdf',
      'code',
      'music',
    ])
    const web = homeCategories.find((c) => c.id === 'web')!
    expect(web.kind).toBe('design')
    expect(web.blank).toMatchObject({ kind: 'site', width: 1440, height: 1024 })
  })

  it("each card's start bubble lists the formats its editor opens and saves", () => {
    const lists = Object.fromEntries(homeCategories.map((c) => [c.id, c.opensAndSaves.join(' ')]))
    expect(lists).toMatchObject({
      docs: '.docx .doc .odt .docm .dotx .dotm .rtf',
      sheets: '.xlsx .xls .csv .ods .xlsm',
      slides: '.pptx .ppt .glad .pptm .ppsx .odp',
      pdf: '.pdf',
      design: '.glad',
      web: '.glad',
      music: '.gladmusic .mid .musicxml .mxl .abc',
    })
    expect(lists.code).toMatch(/^\.md \.txt \.html /)
    // a format on a card is one the app opens: from that card's editor, or a design
    for (const { kind, opensAndSaves } of homeCategories)
      for (const format of opensAndSaves)
        expect([kind, 'design']).toContain(fileKind(`file${format}`))
    // what an editor only opens stays off the card
    for (const format of ['.xltx', '.xltm', '.xlsb', '.tsv', '.potx', '.gladoffice', '.midi'])
      for (const { opensAndSaves } of homeCategories) expect(opensAndSaves).not.toContain(format)
  })

  it("each card's end bubble lists formats its editor only exports", () => {
    expect(Object.fromEntries(homeCategories.map((c) => [c.id, c.exports.join(' ')]))).toEqual({
      docs: '.pdf .html .png',
      sheets: '.pdf',
      slides: '.pdf .html .mp4 .png',
      design: '.png .jpg .pdf .svg',
      web: '.html .png .pdf',
      pdf: '.docx .pptx .xlsx .png .txt',
      code: '.docx',
      music: '.mp3 .wav .flac .m4a .pdf',
    })
    for (const { exports, opensAndSaves } of homeCategories) {
      expect(exports.length).toBeLessThanOrEqual(5)
      // never one the start bubble already names
      for (const format of exports) expect(opensAndSaves).not.toContain(format)
    }
  })

  it('a bubble shows at most four entries, ending a longer list with +N', () => {
    expect(bubbleLines([])).toEqual({ shown: [], more: 0 })
    expect(bubbleLines(['.pdf'])).toEqual({ shown: ['.pdf'], more: 0 })
    expect(bubbleLines(['.a', '.b', '.c', '.d'])).toEqual({
      shown: ['.a', '.b', '.c', '.d'],
      more: 0,
    })
    expect(bubbleLines(['.a', '.b', '.c', '.d', '.e'])).toEqual({
      shown: ['.a', '.b', '.c'],
      more: 2,
    })
    const slides = homeCategories.find((c) => c.id === 'slides')!
    expect(bubbleLines(slides.opensAndSaves)).toEqual({
      shown: ['.pptx', '.ppt', '.glad'],
      more: 3,
    })
    // every bubble on Home fits in two rows of two entries
    for (const { opensAndSaves, exports } of homeCategories)
      for (const list of [opensAndSaves, exports]) {
        const { shown, more } = bubbleLines(list)
        expect(shown.length + (more ? 1 : 0)).toBeLessThanOrEqual(4)
        expect(shown.length + more).toBe(list.length)
      }
  })

  it('the drop zone names one format for each editor', () => {
    expect(dropFormats).toEqual(['DOCX', 'XLSX', 'PPTX', 'PDF', 'GLAD', 'MD', 'GLADMUSIC'])
  })
})

describe('safe display helpers', () => {
  it('formats sizes in the interface language without dropping the byte count', () => {
    // ICU picks the space (narrow no-break in French); compare the words only
    const size = (bytes: number, lang: string) => formatBytes(bytes, lang).replace(/\s/g, ' ')
    expect(size(0, 'en')).toBe('0 byte')
    expect(size(1024, 'en')).toBe('1.0 kB')
    expect(size(1024 ** 2, 'en')).toBe('1.0 MB')
    expect(size(1536, 'de')).toBe('1,5 kB')
    expect(size(1024, 'fr')).toBe('1,0 ko')
  })
  it('shows the real error rather than generic success', () => {
    expect(messageForError(new Error('Quota exceeded'))).toBe('Quota exceeded')
    expect(messageForError('Permission denied')).toBe('Permission denied')
  })
})

describe('route safety', () => {
  it('handles malformed and empty fragment routes without breaking the homepage', () => {
    expect(readHashRoute('#/%')).toBe('home')
    expect(readHashRoute('')).toBe('home')
    expect(readHashRoute('#/document-id')).toBe('document-id')
  })
})

describe('Markdown opens in the chosen editor', () => {
  it('Code & Text by default; a remembered editor only while it opens Markdown', async () => {
    const { markdownEditors, rememberEditor, editorChoiceFor, isMarkdown } =
      await import('../src/file-kind')
    const md = { name: 'Notes.md', mimeType: 'text/markdown', bytes: new Uint8Array([35]) }
    expect(isMarkdown('a.MARKDOWN')).toBe(true)
    expect(isMarkdown('a.mdx')).toBe(false)
    const before = [...markdownEditors]
    const store = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
    })
    try {
      expect(kindForFile(md)).toBe('code')
      // Docs offers WYSIWYG Markdown from phase 6b
      markdownEditors.splice(0, markdownEditors.length, 'code', 'docs')
      rememberEditor(editorChoiceFor(md.name)!, 'docs')
      expect(kindForFile(md)).toBe('docs')
      // a choice no longer offered falls back to the default
      markdownEditors.splice(1)
      expect(kindForFile(md)).toBe('code')
    } finally {
      markdownEditors.splice(0, markdownEditors.length, ...before)
      vi.unstubAllGlobals()
    }
  })

  it('CSV and TSV open in Sheets, or as text once chosen', async () => {
    const { rememberEditor, editorChoiceFor } = await import('../src/file-kind')
    const csv = { name: 'data.csv', mimeType: 'text/csv', bytes: new Uint8Array([97]) }
    const store = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
    })
    try {
      expect(kindForFile(csv)).toBe('sheets')
      rememberEditor(editorChoiceFor('x.TSV')!, 'code')
      expect(kindForFile(csv)).toBe('code')
      // Markdown keeps its own choice
      expect(kindForFile({ ...csv, name: 'a.md' })).toBe('code')
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

it('PWA file handlers advertise every supported Word family', () => {
  const manifest = JSON.parse(
    readFileSync(new URL('../public/manifest.webmanifest', import.meta.url), 'utf8'),
  )
  const extensions = Object.values(manifest.file_handlers[0].accept).flat()
  for (const extension of ['.docx', '.docm', '.dotx', '.dotm'])
    expect(extensions).toContain(extension)
})

it('doc, odt and rtf open in Docs', () => {
  for (const name of ['Old.doc', 'Libre.ODT', 'Rich.rtf']) expect(fileKind(name)).toBe('docs')
  for (const mime of [
    'application/msword',
    'application/vnd.oasis.opendocument.text',
    'application/rtf',
    'text/rtf',
  ])
    expect(fileKind('download', mime)).toBe('docs')
  // their bytes are never mistaken for text, and text keeps Code & Text
  const rtf = new TextEncoder().encode('{\\rtf1 text}')
  expect(kindForFile({ name: 'notes.rtf', mimeType: 'text/rtf', bytes: rtf })).toBe('docs')
  expect(kindForFile({ name: 'notes.txt', mimeType: 'text/plain', bytes: rtf })).toBe('code')
  expect(supportedExtensions).toEqual(expect.arrayContaining(['.doc', '.odt', '.rtf']))
  const manifest = JSON.parse(
    readFileSync(new URL('../public/manifest.webmanifest', import.meta.url), 'utf8'),
  )
  const accept = manifest.file_handlers[0].accept as Record<string, string[]>
  expect(accept['application/msword']).toEqual(['.doc'])
  expect(accept['application/vnd.oasis.opendocument.text']).toEqual(['.odt'])
  expect(accept['application/rtf']).toEqual(['.rtf'])
})

it('music kinds route notation files and keep generic XML as text', () => {
  for (const extension of ['musicxml', 'mxl', 'mid', 'midi', 'abc']) {
    expect(fileKind(`piece.${extension.toUpperCase()}`)).toBe('music')
    expect(supportedExtensions).toContain(`.${extension}`)
  }
  expect(fileKind('score.xml', 'application/xml')).toBe('code')
  expect(fileKind('score', 'application/vnd.recordare.musicxml+xml')).toBe('music')
  expect(fileKind('score', 'audio/midi')).toBe('music')
  expect(fileKind('score', 'text/vnd.abc')).toBe('music')
})
