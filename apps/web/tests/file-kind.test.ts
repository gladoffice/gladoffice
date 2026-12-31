// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import { strToU8, zipSync } from 'fflate'
import { gladExportKind } from '../src/glad-export-kind'
import { readFileSync } from 'node:fs'
import {
  listHomeCategories,
  editorChoiceFor,
  listEditorKinds,
  linkedKindFor,
  editors,
  fileKind,
  gladKind,
  learnGladKind,
  kindForFile,
  tileKind,
  formatBytes,
  messageForError,
  supportedExtensions,
  readHashRoute,
  viewerKinds,
} from '../src/file-kind'
import { homeCardRegistry, openWithChoices, type HomeCardEntry } from '../src/shell-registry'
import { conversions } from '@gladoffice/platform/conversions'
import type { EditorKind } from '@gladoffice/platform'
import { gladFile, page } from './glad-file'

// the cards and editors with 3D on: the tests below check every kind (scene3d.md, Feature switch)
const homeCategories = listHomeCategories(true)
const editorKinds = listEditorKinds(true)

describe('file routing', () => {
  it.each([
    ['Draft.DOCX', 'docs'],
    ['Macro.DOCM', 'docs'],
    ['Template.dotx', 'docs'],
    ['MacroTemplate.dotm', 'docs'],
    ['Budget.xlsx', 'sheets'],
    ['Talk.pptx', 'slides'],
    // through the office converter (docs/spec/editors/presentation.md, Opening PowerPoint files)
    ['Old.ppt', 'slides'],
    ['Deck.ODP', 'slides'],
    ['Notes.MD', 'code'],
    ['page.htm', 'code'],
    ['logo.svg', 'svg'],
    // spreadsheets Excel opens (docs/spec/architecture.md, File formats)
    ['data.csv', 'sheets'],
    ['data.TSV', 'sheets'],
    ['Old.xls', 'sheets'],
    ['Macros.xlsm', 'sheets'],
    ['Binary.xlsb', 'sheets'],
    ['Libre.ods', 'sheets'],
    ['Scan.PDF', 'pdf'],
    ['Poster.GLAD', 'design'],
    // svg-editor.md, Import of .ai and PDF
    ['Logo.ai', 'svg'],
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
    expect(fileKind('archive.rar')).toBeUndefined()
    expect(fileKind('program.exe', 'application/octet-stream')).toBeUndefined()
    expect(fileKind('')).toBeUndefined()
  })
  it('a .glad deck opens in Slides and every other kind in Design', async () => {
    const file = async (doc: object) => ({
      name: 'Talk.glad',
      mimeType: 'application/vnd.gladoffice.design+zip',
      bytes: await gladFile(doc),
    })
    expect(kindForFile(await file({ kind: 'deck' }))).toBe('slides')
    expect(kindForFile(await file({ kind: 'site' }))).toBe('design')
    expect(kindForFile(await file({}))).toBe('design')
    // a text that only mentions a deck is not one
    const quoted = { pages: [{ ...page, elements: [{ text: '"kind":"deck"' }] }] }
    expect(kindForFile(await file(quoted))).toBe('design')
    // plain JSON (schema 3) is no .glad any more (design.md, The .glad file)
    const json = new TextEncoder().encode(JSON.stringify({ schema: 3, kind: 'deck', pages: [] }))
    expect(gladKind(json)).toBeUndefined()
  })
  it('a deck without a kind entry opens in Slides once its document.json is read', async () => {
    // a package another tool wrote: mimetype first, then only document.json and its page
    const doc = { schema: 6, id: 'd', name: 'Deck', width: 1920, height: 1080, pages: [page.id] }
    const bytes = zipSync({
      mimetype: [strToU8('application/vnd.gladoffice.design+zip'), { level: 0 }],
      'document.json': strToU8(JSON.stringify({ ...doc, kind: 'deck' })),
      [`pages/${page.id}.json`]: strToU8(JSON.stringify(page)),
    })
    expect(gladKind(bytes)).toBeUndefined()
    await learnGladKind(bytes)
    expect(gladKind(bytes)).toBe('deck')
    // a copy of the same bytes is the same file
    expect(kindForFile({ name: 'deck.glad', mimeType: '', bytes: bytes.slice() })).toBe('slides')
  })

  it('a website or app shows the Website & App tile and a deck the Slides one', async () => {
    expect(gladKind(await gladFile({ kind: 'site' }))).toBe('site')
    expect(gladKind(await gladFile({ kind: 'app' }))).toBe('app')
    expect(gladKind(await gladFile({}))).toBeUndefined()
    expect(gladKind(await gladFile({ kind: 'design' }))).toBeUndefined()
    // a document that does not say exports as the artboard reads it (Batch convert's targets)
    expect(await gladExportKind(await gladFile({ width: 800, height: 600 }))).toBe('design')
    const twoSlides = { pages: [page, { ...page, id: 'p2' }], width: 1920, height: 1080 }
    expect(await gladExportKind(await gladFile(twoSlides))).toBe('deck')
    expect(await gladExportKind(await gladFile({ kind: 'site' }))).toBe('site')
    expect(await gladExportKind(new TextEncoder().encode('{"pages":[]}'))).toBeUndefined()
    expect(tileKind('design', 'site')).toBe('web')
    expect(tileKind('design', 'app')).toBe('web')
    expect(tileKind('design', 'deck')).toBe('slides')
    expect(tileKind('design', undefined)).toBe('design')
    expect(tileKind('slides', 'deck')).toBe('slides')
    expect(tileKind('docs', 'site')).toBe('docs')
  })
  it('a video tab takes the video tile and colour', async () => {
    // a video is a design document (video.md, 2): its tab and recent file show Video's tile,
    // never the Video viewer's (the viewer keeps its own neutral tile)
    const video = await gladFile({ kind: 'video' })
    expect(gladKind(video)).toBe('video')
    expect(tileKind('design', 'video')).toBe('movie')
    expect(tileKind('video')).toBe('video')
    expect(kindForFile({ name: 'clip.glad', mimeType: '', bytes: video })).toBe('design')
  })
  it("a deck's video clip does not make the deck a video", async () => {
    // a media element names its own kind ("video" or "audio"); only the document's counts
    const clip = { type: 'media', kind: 'video', src: 'https://example.com/a.mp4' }
    const deck = await gladFile({ pages: [{ ...page, elements: [clip] }], kind: 'deck' })
    expect(gladKind(deck)).toBe('deck')
    expect(kindForFile({ name: 'Media.glad', mimeType: '', bytes: deck })).toBe('slides')
    const design = await gladFile({ pages: [{ ...page, elements: [clip] }] })
    expect(gladKind(design)).toBeUndefined()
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
    expect(kindForFile({ name: 'archive.rar', mimeType: '', bytes: sample })).toBeUndefined()
    expect(
      kindForFile({ name: 'blob', mimeType: 'video/x-matroska', bytes: sample }),
    ).toBeUndefined()
    // a picture opens in the Image editor (docs/spec/image-editor.md)
    expect(kindForFile({ name: 'blob', mimeType: 'image/png', bytes: sample })).toBe('image')
    expect(kindForFile({ name: 'photo.JPEG', mimeType: '', bytes: sample })).toBe('image')
    // and so do the formats loaded on use: an iPhone photo, a scan, a layered picture
    for (const name of [
      'IMG_0001.HEIC',
      'photo.heif',
      'scan.tif',
      'scan.tiff',
      'art.psd',
      'a.tga',
      'a.jxl',
      'DSC_1.NEF',
      'IMG_1.CR3',
      'a.dng',
    ])
      expect(kindForFile({ name, mimeType: '', bytes: sample }), name).toBe('image')
    expect(kindForFile({ name: 'data', mimeType: 'application/json', bytes: text })).toBe('code')
  })
  it('the file picker includes Design projects and all registered editors', () => {
    expect(editorKinds).toEqual([
      'docs',
      'sheets',
      'slides',
      'pdf',
      'design',
      'code',
      'music',
      'image',
      'svg',
      'audio',
      'subtitles',
      ...viewerKinds,
      'scene3d',
      'hex',
    ])
    // the hex viewer has no extensions of its own (conversions.md, Unknown files)
    for (const kind of editorKinds.filter((kind) => kind !== 'hex'))
      expect(editors[kind].extensions.length).toBeGreaterThan(0)
    expect(supportedExtensions).toContain('.docx')
    expect(supportedExtensions).toContain('.pdf')
    expect(supportedExtensions).toContain('.glad')
    expect(supportedExtensions).toContain('.svg')
    expect(new Set(supportedExtensions).size).toBe(supportedExtensions.length)
    expect(fileKind('poster.glad')).toBe('design')
    expect(fileKind('song.gladmusic')).toBe('music')
    expect(fileKind('song', 'application/vnd.gladoffice.music+json')).toBe('music')
  })
})

describe('linked tabs of a design', () => {
  it('an audio-only clip from a MOV or WebM opens in the Audio editor (Edit in the Audio editor)', () => {
    const bytes = new Uint8Array([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70])
    expect(linkedKindFor({ name: 'Interview.mov', mimeType: 'audio/quicktime', bytes })).toBe(
      'audio',
    )
    expect(
      linkedKindFor({ name: 'Interview.webm', mimeType: 'audio/webm', bytes: new Uint8Array() }),
    ).toBe('audio')
  })
})

describe('the 3D switch (scene3d.md, Feature switch)', () => {
  const model = { name: 'car.glb', mimeType: '', bytes: new Uint8Array([0x67, 0x6c, 0x54, 0x46]) }

  it('excludes the 3D editor when off', () => {
    expect(listEditorKinds(false)).not.toContain('scene3d')
    expect(listEditorKinds(false)).toContain('model')
    expect(listHomeCategories(false).map((c) => c.id)).not.toContain('scene3d')
    for (const name of ['car.glb', 'car.gltf', 'car.obj', 'car.stl']) {
      expect(editorChoiceFor(name, false), name).toBeUndefined()
      expect(fileKind(name), name).toBe('model')
    }
    expect(kindForFile(model, false)).toBe('model')
    // no Edit in 3D editor: a model has no linked editor
    expect(linkedKindFor(model, false)).toBeUndefined()
  })

  it('includes the 3D editor when on', () => {
    expect(listEditorKinds(true)).toContain('scene3d')
    expect(listHomeCategories(true).map((c) => c.id)).toContain('scene3d')
    expect(editorChoiceFor('car.glb', true)?.editors).toEqual(['model', 'scene3d'])
    expect(linkedKindFor(model, true)).toBe('scene3d')
  })

  it('Home has no 3D card when off, and a layout saved with one loses it', async () => {
    const { listHomeCards, readHomeLayout } = await import('../src/home-layout')
    expect(listHomeCards(false)).not.toContain('scene3d')
    expect(listHomeCards(true)).toContain('scene3d')
    const cards = listHomeCards(true)
    vi.stubGlobal('localStorage', {
      getItem: () =>
        JSON.stringify({
          version: 1,
          hidden: ['scene3d'],
          sections: ['templates', 'music', 'recent'],
          cards,
        }),
      setItem: () => undefined,
    })
    try {
      expect(readHomeLayout()).toMatchObject({ hidden: [], cards: listHomeCards(false) })
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('is off by default (Vitest sets no GLADOFFICE_FEATURE_3D)', async () => {
    const kinds = await import('../src/file-kind')
    expect(kinds.editorKinds).toEqual(listEditorKinds(false))
    expect(kinds.homeCategories).toEqual(listHomeCategories(false))
  })
})

describe('the SVG and Video switches (architecture.md, Feature switches)', () => {
  const drawing = { name: 'logo.svg', mimeType: 'image/svg+xml', bytes: new Uint8Array([0x3c]) }
  const unnamed = { name: 'logo', mimeType: 'image/svg+xml', bytes: new Uint8Array([0x3c]) }

  it('SVG off: no SVG editor, card or linked tab; an .svg opens in Code & Text or Image', () => {
    expect(listEditorKinds(true, false)).not.toContain('svg')
    expect(listHomeCategories(true, false).map((c) => c.id)).not.toContain('svg')
    expect(editorChoiceFor('logo.svg', true, false)?.editors).toEqual(['code', 'image'])
    expect(kindForFile(drawing, true, false)).toBe('code')
    expect(kindForFile(unnamed, true, false)).toBe('code')
    expect(linkedKindFor(drawing, true, false)).toBeUndefined()
  })

  it('SVG on: the SVG editor first', () => {
    expect(listEditorKinds(true, true)).toContain('svg')
    expect(listHomeCategories(true, true).map((c) => c.id)).toContain('svg')
    expect(editorChoiceFor('logo.svg', true, true)?.editors).toEqual(['svg', 'code', 'image'])
    expect(linkedKindFor(drawing, true, true)).toBe('svg')
  })

  it('Video off: no Video card; Video on: its card, with no Preview flag', () => {
    expect(listHomeCategories(true, true, false).map((c) => c.id)).not.toContain('movie')
    const on = listHomeCategories(true, true, true)
    // Video ships in Alpha with no Preview label (architecture.md, Feature switches)
    expect(on.find((c) => c.id === 'movie')).not.toHaveProperty('preview')
    // Video is the design editor: Design stays
    expect(listEditorKinds(true, true)).toContain('design')
  })

  it('Home loses the SVG and Video cards when off, and a layout saved with them drops them', async () => {
    const { listHomeCards, readHomeLayout } = await import('../src/home-layout')
    expect(listHomeCards(true, false, false)).not.toContain('svg')
    expect(listHomeCards(true, false, false)).not.toContain('movie')
    expect(listHomeCards(true, true, true)).toEqual(expect.arrayContaining(['svg', 'movie']))
    const cards = listHomeCards(true, true, true)
    vi.stubGlobal('localStorage', {
      getItem: () =>
        JSON.stringify({
          version: 1,
          hidden: ['svg', 'movie'],
          sections: ['templates', 'music', 'recent'],
          cards,
        }),
      setItem: () => undefined,
    })
    try {
      // Vitest's build: 3D off, SVG and Video on, so only the 3D card goes
      expect(readHomeLayout()).toMatchObject({ hidden: ['svg', 'movie'], cards: listHomeCards() })
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('are on by default (Vitest sets no GLADOFFICE_FEATURE_SVG or _VIDEO)', async () => {
    const kinds = await import('../src/file-kind')
    expect(kinds.editorKinds).toContain('svg')
    expect(kinds.homeCategories.map((c) => c.id)).toEqual(expect.arrayContaining(['svg', 'movie']))
  })
})

describe('Home categories', () => {
  it('lists the categories in the spec order; Website & App opens a website canvas', () => {
    expect(homeCategories.map((c) => c.id)).toEqual([
      'docs',
      'sheets',
      'slides',
      'design',
      'web',
      'movie',
      'pdf',
      'image',
      'svg',
      'code',
      'music',
      'audio',
      'subtitles',
      'scene3d',
    ])
    const web = homeCategories.find((c) => c.id === 'web')!
    expect(web.kind).toBe('design')
    expect(web.blank).toMatchObject({ kind: 'site', width: 1440, height: 1024 })
  })

  it('Home has a Video card that opens a 16:9 video document', () => {
    // the card's id is `movie`: `video` is the Video viewer's kind (video.md, 2)
    const video = homeCategories.find((c) => c.id === 'movie')!
    expect(homeCategories.indexOf(video)).toBe(homeCategories.findIndex((c) => c.id === 'web') + 1)
    expect(video.kind).toBe('design')
    expect(video.blank).toEqual({ kind: 'video', width: 1920, height: 1080 })
    expect(video.opens).toEqual(['.glad'])
    expect(video.saves).toEqual(['.glad'])
  })

  const lists = (field: 'opens' | 'saves' | 'exports') =>
    Object.fromEntries(homeCategories.map((c) => [c.id, c[field].join(' ')]))

  it("each card's start bubble lists every format its editor opens", () => {
    expect(lists('opens')).toMatchObject({
      docs: '.docx .docm .dotx .dotm .gladdoc .doc .odt .rtf .pages .md .markdown .html .htm .txt',
      sheets: '.xlsx .xlsm .csv .tsv .gladsheet .xls .ods .xltx .xltm .xlsb .numbers .json',
      slides: '.pptx .glad .pptm .ppsx .ppt .potx .potm .ppsm .odp .key',
      pdf: '.pdf',
      design: '.glad .vsdx .vsd .pub',
      web: '.glad',
      movie: '.glad',
      music: '.musicxml .gladmusic .mid .mxl .mscz .abc .xml',
      svg: '.svg .ai .lottie .json',
      audio: '.mp3 .wav .m4a .flac .ogg .aac .opus .gladaudio .gladsound .mp4 .webm .mov .m4v',
      subtitles: '.srt .vtt .ass .ssa .sbv .ttml .lrc',
      scene3d: '.glb .gltf .obj .stl',
    })
    expect(lists('opens').image).toMatch(/^\.png \.jpg \.webp \.gif .* \.raf \.svg$/)
    expect(lists('opens').code).toMatch(/^\.md \.txt \.html .* \.csv \.tsv$/)
    // another name of a listed format is not repeated
    for (const format of ['.midi', '.jpeg', '.tiff', '.yml'])
      for (const { opens } of homeCategories) expect(opens).not.toContain(format)
  })

  it("each card's end bubble lists its exports, then its saves", () => {
    expect(lists('saves')).toMatchObject({
      docs: '.docx .docm .dotx .dotm .gladdoc .doc .odt .rtf',
      sheets: '.xlsx .xlsm .gladsheet .xls .ods',
      slides: '.pptx .glad .pptm .ppsx .ppt .odp',
      pdf: '.pdf',
      design: '.glad',
      web: '.glad',
      movie: '.glad',
      music: '.gladmusic',
      image: '.png .jpg .webp .gif .avif .tif .psd .gladimage .bmp .tga',
      svg: '.svg',
      audio: '.mp3 .wav .m4a .flac .ogg .opus .gladaudio .gladsound',
      subtitles: '.srt .vtt .ass .ssa .sbv .ttml .lrc',
      scene3d: '.glb',
    })
    expect(lists('saves').code).toMatch(/^\.md \.txt \.html /)
    expect(lists('exports')).toEqual({
      docs: '.pdf .html .png .md .txt .epub',
      sheets: '.pdf .csv .tsv .html .json',
      slides: '.pdf .html .mp4 .png .jpg .svg .webm .gif .apng .webp .docx',
      design: '.png .jpg .pdf .svg .html .pptx .docx .mp4 .webm .gif .apng .webp',
      web: '.html .png .pdf .jpg .svg',
      movie: '.mp4 .webm .gif .apng .webp .html .png .jpg .pdf .svg',
      pdf: '.docx .pptx .xlsx .png .jpg .txt',
      code: '.docx .epub .json .yaml .toml .xml .csv .tsv .srt .vtt',
      music: '.musicxml .mid .abc .mp3 .wav .ogg .m4a .flac .pdf .svg .png',
      image: '.ico',
      svg: '.png .pdf .svg .json .lottie .mp4 .webm .gif .apng .webp',
      audio: '',
      subtitles: '',
      scene3d: '.obj .stl .png .jpg .webp .mp4 .webm .gif',
    })
  })

  it("saves and exports never share a format, but for a card's alsoSaved", () => {
    for (const { id, saves, exports } of homeCategories) {
      const card = (homeCardRegistry as readonly HomeCardEntry[]).find((entry) => entry.id === id)!
      for (const format of exports)
        if (!card.alsoSaved?.includes(format))
          expect(saves, `${id} ${format}`).not.toContain(format)
      // a save reopens in the same editor
      for (const format of saves)
        expect(homeCategories.find((c) => c.id === id)!.opens, `${id} ${format}`).toContain(format)
    }
  })

  /** the `.glad` kind a card's documents are (conversions.md 10.1, `docKind`) */
  const DOC_KIND: Record<string, string> = {
    slides: 'deck',
    design: 'design',
    web: 'site',
    movie: 'video',
  }
  /**
   * the formats a card's editor writes, by the conversion table: its own targets, a deck's
   * design targets for Slides. A target only for its own extension (`from: ["xlsm"]`) is the
   * opened file saved in place, not a format the editor converts to
   */
  function written(id: string, kind: string): Set<string> {
    const docKind = DOC_KIND[id]
    const own = conversions.filter(
      (e) => e.kind === kind || (id === 'slides' && e.kind === 'design'),
    )
    return new Set(
      own.flatMap((e) =>
        e.targets
          // dedicated converters (Make PDF; the picture batch on drawings) are not the
          // editor's own; the picture batch is Image's own Save As codecs
          .filter(
            (t) =>
              t.via === 'save' ||
              t.via === 'export' ||
              (kind === 'image' && t.via === 'picture-batch'),
          )
          .filter((t) => !t.docKind || !docKind || t.docKind.includes(docKind))
          .filter((t) => !t.from || t.from.some((source) => source !== t.ext))
          .flatMap((t) => (t.id === 'images' ? ['png'] : [t.file ?? t.ext]))
          // a bundle is the Archive viewer's format; .midi is .mid under another name
          .filter(
            (ext) => ext !== 'zip' && !(editors[kind as EditorKind].aliases ?? []).includes(ext),
          )
          .map((ext) => `.${ext}`),
      ),
    )
  }
  /** writers only an editor's own dialog runs, which the conversion table cannot hold */
  const DIALOG_ONLY: Record<string, string[]> = {
    // the SVG editor's Export dialog: PNG and PDF (svg-editor.md, Export)
    svg: ['.png', '.pdf'],
    // the 3D editor's Render image (scene3d.md, Rendering a picture) and Export video
    // (scene3d.md, Export video: apps/scene3d/src/video/VideoDialog.svelte)
    scene3d: ['.png', '.jpg', '.webp', '.mp4', '.webm', '.gif'],
  }

  it('every listed format has a reader or a writer', () => {
    for (const { id, kind, opens, saves, exports } of homeCategories) {
      const entry = editors[kind]
      const readers = new Set(
        [
          ...entry.extensions,
          ...(entry.saves ? [entry.saves] : []),
          ...(entry.imports ?? []),
          ...openWithChoices.filter((c) => c.editors.includes(kind)).flatMap((c) => c.extensions),
        ].map((ext) => `.${ext}`),
      )
      for (const format of opens) expect(readers.has(format), `${id} opens ${format}`).toBe(true)
      const writers = written(id, kind)
      for (const format of exports)
        expect(
          writers.has(format) || DIALOG_ONLY[id]?.includes(format),
          `${id} exports ${format}`,
        ).toBe(true)
      // a save is written in place by Save (an own format that is not open-only), or by Save As
      const openOnly = entry.openOnly ?? []
      const inPlace = new Set(
        [...entry.extensions, ...(entry.saves ? [entry.saves] : [])]
          .filter((ext) => !openOnly.includes(ext))
          .map((ext) => `.${ext}`),
      )
      for (const format of saves)
        expect(writers.has(format) || inPlace.has(format), `${id} saves ${format}`).toBe(true)
    }
    // the 3D editor's Export video writes what DIALOG_ONLY lists
    expect(
      readFileSync(new URL('../../scene3d/src/video/VideoDialog.svelte', import.meta.url), 'utf8'),
    ).toContain("{ webm: 'WebM', mp4: 'MP4', gif: 'GIF' }")
    // the SVG editor's File › Import Lottie… reads what it lists; a .zip there is DragonBones',
    // which the app cannot claim for every .zip
    expect(editors.svg.imports).toEqual(['lottie', 'json'])
    expect(
      readFileSync(new URL('../../svg/src/utils/file-operations.ts', import.meta.url), 'utf8'),
    ).toContain("pickFile(['.json', '.lottie', '.zip'])")
    // Music's File › Import reads MusicXML saved as .xml too
    expect(editors.music.imports).toEqual(['xml'])
    expect(readFileSync(new URL('../../music/src/formats.ts', import.meta.url), 'utf8')).toContain(
      "SCORE_IMPORT_EXTENSIONS = 'musicxml xml ",
    )
    // the Video viewer's Save frame as PNG is its one write outside Save As
    expect(
      Object.entries(editors).flatMap(([kind, entry]) =>
        (entry.alsoExports ?? []).map((ext) => `${kind} ${ext}`),
      ),
    ).toEqual(['video png'])
    expect(
      readFileSync(
        new URL('../../../packages/viewer-video/src/viewer.svelte.ts', import.meta.url),
        'utf8',
      ),
    ).toContain("mimeType: 'image/png'")
  })

  it('every format an editor writes is a save or an export', () => {
    for (const { id, kind, saves, exports } of listHomeCategories(true, true, true))
      for (const format of [...written(id, kind), ...(DIALOG_ONLY[id] ?? [])])
        expect([...saves, ...exports], `${id} writes ${format}`).toContain(format)
  })

  it('a format a conversion can lose data in is an export, its in-place save not listed apart', () => {
    // Code & Text's data and subtitle conversions are copies (apps/code/src/save-formats.ts:
    // every one drops comments, value types or cue numbers from some source)
    const code = homeCategories.find((c) => c.id === 'code')!
    const conversions_ = conversions
      .find((e) => e.kind === 'code')!
      .targets.filter((t) => t.via === 'save' && t.from?.some((source) => source !== t.ext))
    expect(conversions_.length).toBeGreaterThan(0)
    for (const { ext } of conversions_) {
      expect(code.exports, `code .${ext}`).toContain(`.${ext}`)
      expect(code.saves, `code .${ext}`).not.toContain(`.${ext}`)
    }
  })
})

describe('safe display helpers', () => {
  it('formats sizes in the interface language without dropping the byte count', () => {
    // ICU picks the space (narrow no-break in French); compare the words only
    const size = (bytes: number, lang: string) => formatBytes(bytes, lang).replace(/\s/g, ' ')
    expect(size(0, 'en')).toBe('0 byte')
    expect(size(1024, 'en')).toBe('1.0 kB')
    expect(size(1024 ** 2, 'en')).toBe('1.0 MB')
    expect(size(7.5 * 1024 ** 3, 'en')).toBe('7.5 GB')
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

describe('Open with', () => {
  it('a text file offers Docs under Open with', async () => {
    const { editorChoiceFor } = await import('../src/file-kind')
    expect(editorChoiceFor('readme.txt')?.editors).toEqual(['code', 'docs'])
    expect(editorChoiceFor('NOTES.TXT')?.editors).toEqual(['code', 'docs'])
    // Code & Text stays the default
    expect(
      kindForFile({ name: 'readme.txt', mimeType: 'text/plain', bytes: new Uint8Array([65]) }),
    ).toBe('code')
  })

  it('formats more than one editor opens list their editors, the default first', async () => {
    const { rememberEditor, categoryGalleryRoute } = await import('../src/file-kind')
    const editorsOf = (name: string) => editorChoiceFor(name, true)?.editors ?? []
    expect(editorsOf('data.csv')).toEqual(['sheets', 'code'])
    expect(editorsOf('DATA.TSV')).toEqual(['sheets', 'code'])
    expect(editorsOf('notes.md')).toEqual(['code', 'docs'])
    expect(editorsOf('notes.markdown')).toEqual(['code', 'docs'])
    expect(editorsOf('page.html')).toEqual(['code', 'docs'])
    expect(editorsOf('page.HTM')).toEqual(['code', 'docs'])
    expect(editorsOf('logo.svg')).toEqual(['svg', 'code', 'image'])
    expect(editorsOf('data.json')).toEqual(['code', 'sheets'])
    // cues in a table, or the file's own text (docs/spec/subtitles.md, 9)
    expect(editorsOf('film.srt')).toEqual(['subtitles', 'code'])
    expect(editorsOf('film.VTT')).toEqual(['subtitles', 'code'])
    for (const name of ['a.ass', 'a.ssa', 'a.sbv', 'a.ttml', 'a.dfxp', 'song.lrc']) {
      expect(editorsOf(name), name).toEqual([])
      expect(fileKind(name), name).toBe('subtitles')
    }
    // one editor: no choice (binary pictures never open as text; no PDF-to-Docs path)
    for (const name of ['photo.png', 'photo.jpg', 'a.webp', 'a.gif', 'a.bmp', 'a.avif', 'a.pdf'])
      expect(editorsOf(name), name).toEqual([])
    for (const name of ['report.docx', 'deck.pptx']) expect(editorsOf(name), name).toEqual([])
    // Audio opens a video's sound (docs/spec/audio.md, Formats)
    for (const name of ['clip.mp4', 'clip.WEBM', 'clip.mov', 'clip.m4v'])
      expect(editorsOf(name), name).toEqual(['video', 'audio'])
    // the 3D editor edits what the model viewer shows (docs/spec/scene3d.md)
    for (const name of ['car.glb', 'car.GLTF', 'car.obj', 'car.stl'])
      expect(editorsOf(name), name).toEqual(['model', 'scene3d'])
    for (const name of ['song.mp3', 'book.epub', 'a.zip']) expect(editorsOf(name), name).toEqual([])
    const store = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
    })
    try {
      const page = { name: 'page.html', mimeType: 'text/html', bytes: new Uint8Array([60]) }
      const logo = { name: 'logo.svg', mimeType: 'image/svg+xml', bytes: new Uint8Array([60]) }
      expect(kindForFile(page)).toBe('code')
      expect(kindForFile(logo)).toBe('svg')
      rememberEditor(editorChoiceFor('page.htm')!, 'docs')
      rememberEditor(editorChoiceFor('logo.svg')!, 'image')
      expect(store.get('gladoffice.shell.openWith:html')).toBe('docs')
      expect(store.get('gladoffice.shell.openWith:svg')).toBe('image')
      expect(kindForFile(page)).toBe('docs')
      expect(kindForFile(logo)).toBe('image')
    } finally {
      vi.unstubAllGlobals()
    }
    // New from template: the gallery a template editor's Home card opens
    expect(categoryGalleryRoute('slides')).toBe('#/templates?category=presentation')
    // a parent of several categories (docs/spec/shell.md, Category groups)
    expect(categoryGalleryRoute('web')).toBe('#/templates?category=website-app')
    expect(categoryGalleryRoute('design')).toBe('#/templates?category=designs')
    expect(categoryGalleryRoute('movie')).toBe('#/templates?category=videos')
    expect(categoryGalleryRoute('svg')).toBeUndefined()
    expect(categoryGalleryRoute('docs')).toBeUndefined()
  })
})

it('an svg opens in the SVG editor by default and File › Open with offers Code & Text and Image', async () => {
  const { rememberEditor } = await import('../src/file-kind')
  const markup = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>')
  const logo = { name: 'Logo.SVG', mimeType: 'image/svg+xml', bytes: markup }
  // a file with no name follows the same choice (docs/spec/svg-editor.md, Shell)
  const nameless = { name: 'download', mimeType: 'image/svg+xml', bytes: markup }
  expect(editorChoiceFor(logo.name)?.id).toBe('svg')
  expect(editorChoiceFor(logo.name)?.editors).toEqual(['svg', 'code', 'image'])
  expect(fileKind('drawing', 'image/svg+xml')).toBe('svg')
  expect(fileKind(logo.name)).toBe('svg')
  const store = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
  })
  try {
    expect(kindForFile(logo)).toBe('svg')
    expect(kindForFile(nameless)).toBe('svg')
    rememberEditor(editorChoiceFor(logo.name)!, 'code')
    expect(store.get('gladoffice.shell.openWith:svg')).toBe('code')
    expect(kindForFile(logo)).toBe('code')
    expect(kindForFile(nameless)).toBe('code')
    // the other formats keep their own choices
    expect(kindForFile({ ...logo, name: 'a.csv', mimeType: 'text/csv' })).toBe('sheets')
  } finally {
    vi.unstubAllGlobals()
  }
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
  for (const extension of ['musicxml', 'mxl', 'mscz', 'mscx', 'mid', 'midi', 'abc']) {
    expect(fileKind(`piece.${extension.toUpperCase()}`)).toBe('music')
    expect(supportedExtensions).toContain(`.${extension}`)
  }
  expect(fileKind('score.xml', 'application/xml')).toBe('code')
  expect(fileKind('score', 'application/vnd.recordare.musicxml+xml')).toBe('music')
  expect(fileKind('score', 'audio/midi')).toBe('music')
  expect(fileKind('score', 'text/vnd.abc')).toBe('music')
})

describe('viewers (docs/spec/viewers.md, Shell)', () => {
  const table: Record<string, string[]> = {
    ebook: ['epub', 'mobi', 'azw3', 'azw', 'fb2', 'fbz', 'cbz'],
    archive: ['zip', '7z', 'tar', 'gz', 'tgz'],
    font: ['ttf', 'otf', 'woff', 'woff2', 'ttc', 'otc'],
    email: ['eml', 'msg'],
    calendar: ['ics', 'vcf'],
    notebook: ['ipynb'],
    video: ['mp4', 'webm', 'mov', 'm4v'],
    model: ['glb', 'gltf', 'obj', 'stl'],
    paged: ['djvu', 'djv', 'xps', 'oxps'],
    cad: ['dxf'],
  }

  it("each viewer's extensions route to its kind", () => {
    expect(viewerKinds).toEqual(Object.keys(table))
    const sample = new Uint8Array([0x50, 0x4b])
    for (const [kind, extensions] of Object.entries(table)) {
      expect(editors[kind as keyof typeof editors]).toMatchObject({ extensions, viewer: true })
      for (const extension of extensions) {
        expect(fileKind(`file.${extension.toUpperCase()}`), extension).toBe(kind)
        expect(kindForFile({ name: `file.${extension}`, mimeType: '', bytes: sample })).toBe(kind)
        expect(supportedExtensions).toContain(`.${extension}`)
      }
    }
    expect(fileKind('backup.tar.gz')).toBe('archive')
    for (const [mime, kind] of [
      ['application/epub+zip', 'ebook'],
      ['application/x-zip-compressed-fb2', 'ebook'],
      ['application/zip', 'archive'],
      ['application/x-7z-compressed', 'archive'],
      ['font/woff2', 'font'],
      ['font/collection', 'font'],
      ['message/rfc822', 'email'],
      ['text/calendar', 'calendar'],
      ['text/vcard', 'calendar'],
      ['video/mp4', 'video'],
      ['video/quicktime', 'video'],
      ['model/gltf-binary', 'model'],
      ['model/stl', 'model'],
      ['audio/mpeg', 'audio'],
      ['audio/wav', 'audio'],
      ['audio/flac', 'audio'],
      ['application/x-ipynb+json', 'notebook'],
      ['text/x-vcard', 'calendar'],
      ['image/vnd.djvu', 'paged'],
      ['application/vnd.ms-xpsdocument', 'paged'],
      ['application/oxps', 'paged'],
      ['image/vnd.dxf', 'cad'],
    ])
      expect(fileKind('download', mime), mime).toBe(kind)
    // audio is an editor, not a viewer
    for (const extension of ['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg', 'opus'])
      expect(fileKind(`song.${extension}`), extension).toBe('audio')
    expect(editors.audio.viewer).toBeUndefined()
    expect(editors.audio.saves).toBe('wav')
    // Ogg Opus is written back (the `ogg` Save As type has the .opus extension); AAC is not
    expect(editors.audio.openOnly).toEqual(['aac'])
    expect(homeCategories.find((card) => card.id === 'audio')?.saves).toContain('.opus')
    // never on a Home card's start bubble (an editor may still export one: Slides' .mp4),
    // but the 3D editor's: it writes GLB (docs/spec/scene3d.md)
    for (const extensions of Object.values(table))
      for (const extension of extensions)
        for (const { id, saves } of homeCategories)
          if (id !== 'scene3d') expect(saves).not.toContain(`.${extension}`)
    // still never opened
    for (const name of ['comic.cbr', 'files.rar', 'book.kfx'])
      expect(kindForFile({ name, mimeType: '', bytes: sample }), name).toBeUndefined()
  })

  it('an OOXML, EPUB, FBZ or CBZ file is never routed to the archive viewer', () => {
    const zip = new Uint8Array([0x50, 0x4b, 0x03, 0x04])
    for (const [name, kind] of [
      ['report.docx', 'docs'],
      ['budget.xlsx', 'sheets'],
      ['talk.pptx', 'slides'],
      ['book.epub', 'ebook'],
      ['book.fbz', 'ebook'],
      ['comic.cbz', 'ebook'],
      ['letter.odt', 'docs'],
    ])
      expect(kindForFile({ name, mimeType: 'application/zip', bytes: zip }), name).toBe(kind)
  })
})

describe('more formats (docs/spec/viewers.md, More formats)', () => {
  it('Keynote files route to Slides as an open-only format', () => {
    expect(fileKind('talk.KEY')).toBe('slides')
    expect(fileKind('download', 'application/vnd.apple.keynote')).toBe('slides')
    expect(editors.slides.openOnly).toContain('key')
    expect(supportedExtensions).toContain('.key')
    for (const { saves } of homeCategories) expect(saves).not.toContain('.key')
  })

  it('Pages files route to Docs and Numbers files to Sheets as open-only formats', () => {
    const zip = new Uint8Array([0x50, 0x4b, 0x03, 0x04])
    for (const [name, kind, mime] of [
      ['letter.Pages', 'docs', 'application/vnd.apple.pages'],
      ['budget.numbers', 'sheets', 'application/vnd.apple.numbers'],
    ] as const) {
      const extension = name.split('.')[1]!.toLowerCase()
      expect(fileKind(name), name).toBe(kind)
      expect(fileKind('download', mime), mime).toBe(kind)
      expect(kindForFile({ name, mimeType: '', bytes: zip }), name).toBe(kind)
      expect(editors[kind].openOnly).toContain(extension)
      expect(supportedExtensions).toContain(`.${extension}`)
      for (const { saves } of homeCategories) expect(saves).not.toContain(`.${extension}`)
    }
  })

  it('Visio and Publisher files route to Design as open-only formats', () => {
    const zip = new Uint8Array([0x50, 0x4b, 0x03, 0x04])
    const ole = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])
    expect(kindForFile({ name: 'plan.VSDX', mimeType: '', bytes: zip })).toBe('design')
    expect(kindForFile({ name: 'plan.vsd', mimeType: '', bytes: ole })).toBe('design')
    expect(kindForFile({ name: 'flyer.pub', mimeType: '', bytes: ole })).toBe('design')
    expect(fileKind('download', 'application/vnd.ms-visio.drawing')).toBe('design')
    expect(fileKind('download', 'application/vnd.visio')).toBe('design')
    for (const extension of ['vsdx', 'vsd', 'pub']) {
      expect(editors.design.openOnly).toContain(extension)
      expect(supportedExtensions).toContain(`.${extension}`)
      for (const { saves } of homeCategories) expect(saves).not.toContain(`.${extension}`)
    }
  })

  it('a .pub file that is text opens in Code & Text', async () => {
    const key = new TextEncoder().encode('ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAI me@host\n')
    expect(kindForFile({ name: 'id_ed25519.pub', mimeType: '', bytes: key })).toBe('code')
    // whatever type the system declares for .pub, the bytes decide (conversions.md, 2)
    const { routeFile } = await import('../src/route-file')
    const declared = { name: 'id_ed25519.pub', mimeType: 'application/x-mspublisher', bytes: key }
    expect(kindForFile(declared)).toBeUndefined()
    expect(await routeFile(declared)).toEqual({ kind: 'code' })
    const binary = new Uint8Array([0x00, 0x01, 0x02, 0xff, 0xfe, 0x00])
    expect((await routeFile({ name: 'odd.pub', mimeType: '', bytes: binary }))?.kind).toBe('hex')
  })

  it('the new programming languages and Dockerfile and Makefile route to Code & Text', () => {
    const binary = new Uint8Array([0x00, 0x01, 0x02])
    for (const extension of 'tex sql c cpp cc h hpp java kt go rs rb php swift cs lua r pl bat ps1'.split(
      ' ',
    )) {
      expect(fileKind(`file.${extension}`), extension).toBe('code')
      expect(supportedExtensions).toContain(`.${extension}`)
    }
    // by name, any case, whatever the bytes look like
    for (const name of ['Dockerfile', 'dockerfile', 'MAKEFILE', 'Makefile'])
      expect(kindForFile({ name, mimeType: '', bytes: binary }), name).toBe('code')
    expect(fileKind('Makefile.bak')).toBeUndefined()
  })
})

it('a linked svg opens in the SVG editor whatever editor svg files last used', async () => {
  const { linkedKindFor, rememberEditor } = await import('../src/file-kind')
  const markup = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>')
  const artwork = { name: 'Logo.svg', mimeType: 'image/svg+xml', bytes: markup }
  const store = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
  })
  try {
    expect(linkedKindFor(artwork)).toBe('svg')
    rememberEditor(editorChoiceFor(artwork.name)!, 'code')
    expect(kindForFile(artwork)).toBe('code')
    expect(linkedKindFor(artwork)).toBe('svg')
    // a linked picture keeps the Image editor (Edit image in a new tab)
    expect(linkedKindFor({ ...artwork, name: 'Logo.png', mimeType: 'image/png' })).toBe('image')
  } finally {
    vi.unstubAllGlobals()
  }
})

it('the template gallery has no svg category', async () => {
  const { categoryGalleryRoute, hasTemplates } = await import('../src/file-kind')
  // the SVG assets are not templates (docs/spec/svg-editor.md, SVG assets)
  expect(categoryGalleryRoute('svg')).toBeUndefined()
  expect(hasTemplates('svg')).toBe(false)
})

it('a remembered image editor choice opens in Image', () => {
  // the Image editor's kind id was picture (shell.md, Stored data from older versions)
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => (k === 'gladoffice.shell.openWith:svg' ? 'picture' : null),
    setItem: () => {},
  })
  try {
    const logo = { name: 'logo.svg', mimeType: 'image/svg+xml', bytes: new Uint8Array([60]) }
    expect(kindForFile(logo)).toBe('image')
  } finally {
    vi.unstubAllGlobals()
  }
})

it('a .gladdoc opens in Docs (docs/spec/gladdoc.md)', async () => {
  const mime = 'application/vnd.gladoffice.document+zip'
  expect(fileKind('Report.GLADDOC')).toBe('docs')
  expect(fileKind('download', mime)).toBe('docs')
  expect(supportedExtensions).toContain('.gladdoc')
  const docs = homeCategories.find((category) => category.id === 'docs')!
  expect(docs.opens).toContain('.gladdoc')
  expect(docs.saves).toContain('.gladdoc')
  // a misnamed one opens in Docs by its stored mimetype
  const bytes = zipSync({ mimetype: [strToU8(mime), { level: 0 }], 'document.json': strToU8('{}') })
  const { routeUnknown } = await import('../src/unknown-file')
  expect((await routeUnknown({ bytes })).kind).toBe('docs')
  const manifest = JSON.parse(
    readFileSync(new URL('../public/manifest.webmanifest', import.meta.url), 'utf8'),
  )
  const accept = manifest.file_handlers[0].accept as Record<string, string[]>
  expect(accept[mime]).toEqual(['.gladdoc'])
})

it('the Audio card opens and saves .gladaudio files and folders', async () => {
  const mime = 'application/vnd.gladoffice.audio+zip'
  expect(fileKind('Interview.GLADAUDIO')).toBe('audio')
  expect(fileKind('download', mime)).toBe('audio')
  expect(supportedExtensions).toContain('.gladaudio')
  const audio = homeCategories.find((category) => category.id === 'audio')!
  expect(audio.opens).toContain('.gladaudio')
  expect(audio.saves).toContain('.gladaudio')
  // a misnamed one opens in Audio by its stored mimetype
  const bytes = zipSync({ mimetype: [strToU8(mime), { level: 0 }], 'project.json': strToU8('{}') })
  const { routeUnknown } = await import('../src/unknown-file')
  expect((await routeUnknown({ bytes })).kind).toBe('audio')
  const manifest = JSON.parse(
    readFileSync(new URL('../public/manifest.webmanifest', import.meta.url), 'utf8'),
  )
  const accept = manifest.file_handlers[0].accept as Record<string, string[]>
  expect(accept[mime]).toEqual(['.gladaudio'])
  // its folder form opens like the other packages' (docs/format/gladaudio.md, The package)
  const { openPackageFolder } = await import('@gladoffice/platform/package-folder')
  const files = new Map([
    ['mimetype', strToU8(`${mime}\n`)],
    ['project.json', strToU8('{}')],
  ])
  const dir = {
    name: 'Interview.gladaudio',
    list: async () => [...files.keys()].map((name) => ({ name, kind: 'file' as const })),
    read: async (name: string) => files.get(name)!,
    write: async () => {},
    remove: async () => {},
    directory: async () => dir,
  }
  expect([...(await openPackageFolder(dir, [mime])).keys()]).toEqual(['mimetype', 'project.json'])
})

it('a .gladsheet opens in Sheets (docs/spec/gladsheet.md)', async () => {
  const mime = 'application/vnd.gladoffice.spreadsheet+zip'
  expect(fileKind('Budget.GLADSHEET')).toBe('sheets')
  expect(fileKind('download', mime)).toBe('sheets')
  expect(supportedExtensions).toContain('.gladsheet')
  const sheets = homeCategories.find((category) => category.id === 'sheets')!
  expect(sheets.opens).toContain('.gladsheet')
  expect(sheets.saves).toContain('.gladsheet')
  // a misnamed one opens in Sheets by its stored mimetype
  const bytes = zipSync({ mimetype: [strToU8(mime), { level: 0 }], 'workbook.json': strToU8('{}') })
  const { routeUnknown } = await import('../src/unknown-file')
  expect((await routeUnknown({ bytes })).kind).toBe('sheets')
  const manifest = JSON.parse(
    readFileSync(new URL('../public/manifest.webmanifest', import.meta.url), 'utf8'),
  )
  const accept = manifest.file_handlers[0].accept as Record<string, string[]>
  expect(accept[mime]).toEqual(['.gladsheet'])
})
