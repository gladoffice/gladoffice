// SPDX-License-Identifier: Apache-2.0
/**
 * The viewers' Save As conversions that run in Node (docs/spec/viewers.md, AI › CLI and
 * MCP), on the viewers' own writers: EPUB → AZW3, MSG → EML, EML and MSG → PDF, ICS and VCF →
 * CSV and XLSX, IPYNB → PY, HTML and PDF, fonts → TTF, OTF and WOFF2, archives → ZIP,
 * Markdown and DOCX → EPUB, DXF → SVG, and one subtitle format into another. Each loads only on
 * its route.
 */
import { readDataText } from '../exports/data'
import { basename, extname } from 'node:path'
import { FONT_FILES, SUBTITLES } from '../commands/convert'
import { ensureDom } from '../dom'
import { readInput } from '../fs'
import type { CommandContext } from '../registry'
import { configureLocalFontFiles } from '../resources'
import { CliError, EXIT } from '../result'

const VIEWER_SOURCES = new Set([
  ...FONT_FILES,
  'epub',
  'eml',
  'msg',
  'ics',
  'vcf',
  'ipynb',
  '7z',
  'tar',
  'tgz',
  'gz',
  'dxf',
  ...SUBTITLES,
  'dfxp',
])

/** a route of `convert` (commands/convert.ts, ROUTES) this module makes */
export const isViewerRoute = (from: string, to: string) => to === 'epub' || VIEWER_SOURCES.has(from)

interface Converted {
  bytes: Uint8Array
  detail: Record<string, unknown>
}

const utf8 = (text: string) => new TextEncoder().encode(text)

function failed(input: string, err: unknown): CliError {
  if (err instanceof CliError) return err
  return new CliError(
    EXIT.conversion,
    `cannot convert ${basename(input)}: ${err instanceof Error ? err.message : String(err)}`,
    undefined,
    { reason: 'conversion_failed' },
  )
}

export async function convertViewer(
  input: string,
  from: string,
  to: string,
  ctx: CommandContext,
): Promise<Converted> {
  try {
    return await produce(input, from, to, ctx)
  } catch (err) {
    throw failed(input, err)
  }
}

async function produce(
  input: string,
  from: string,
  to: string,
  ctx: CommandContext,
): Promise<Converted> {
  const bytes = readInput(input)
  const title = basename(input, extname(input))
  if (to === 'epub') return toEpub(input, from, title, ctx)
  if (from === 'epub') {
    const { openEpub, epubToBook } = await import('./epub')
    const { book, dropped } = await epubToBook(await openEpub(bytes), { kindle: true })
    if (dropped)
      ctx.warn({
        code: 'pictures_dropped',
        message: `${dropped} WebP or AVIF picture(s) a Kindle cannot show were left out`,
      })
    const { writeKf8 } = await import('@gladoffice/ebook/kf8-write')
    return { bytes: writeKf8(book), detail: { chapters: book.chapters.length, dropped } }
  }
  if (from === 'eml' || from === 'msg') {
    const message =
      from === 'msg'
        ? await (await import('@gladoffice/viewer-email/msg')).parseMsg(bytes)
        : (await import('@gladoffice/viewer-email/mime')).parseEml(bytes)
    const detail = { attachments: message.attachments.length }
    if (to === 'eml') {
      const { writeEml } = await import('@gladoffice/viewer-email/eml-write')
      return { bytes: writeEml(message), detail }
    }
    // the viewer's Save As PDF in English, an HTML body read as text under the CLI's jsdom
    await ensureDom()
    configureLocalFontFiles()
    const [{ emailPdf }, { en }, { formatDate }] = await Promise.all([
      import('@gladoffice/viewer-email/email-pdf'),
      import('@gladoffice/viewer-email/locales/en'),
      import('@gladoffice/viewer-email/message'),
    ])
    return { bytes: await emailPdf(message, en, formatDate(message, 'en')), detail }
  }
  if (from === 'ics' || from === 'vcf') {
    const [{ fileText }, table, { en }] = await Promise.all([
      import('@gladoffice/viewer-calendar/lines'),
      import('@gladoffice/viewer-calendar/table'),
      import('@gladoffice/viewer-calendar/locales/en'),
    ])
    const text = await fileText(bytes)
    const calendar =
      from === 'ics' && (await import('@gladoffice/viewer-calendar/ics')).parseIcs(text)
    const rows = calendar
      ? table.eventRows(calendar.events, en, 'en')
      : table.contactRows((await import('@gladoffice/viewer-calendar/vcard')).parseVcf(text), en)
    const detail = {
      rows: rows.length - 1,
      ...(calendar && calendar.todos ? { todos_left_out: calendar.todos } : {}),
    }
    if (to === 'csv') return { bytes: table.writeCsv(rows), detail }
    const { writeXlsx } = await import('@gladoffice/viewer-calendar/xlsx')
    return { bytes: writeXlsx(rows, from === 'ics' ? en.events : en.contacts), detail }
  }
  if (FONT_FILES.includes(from)) return saveFont(bytes, to, ctx)
  if (SUBTITLES.includes(from) || from === 'dfxp') {
    // the same writer as Code & Text's Save As, so both give the same file
    const [{ convertToText }, { doubtWarnings, lossWarnings, namedFormat, readSubtitleFile }] =
      await Promise.all([import('@gladoffice/subtitles-core/document'), import('./subtitles')])
    const opened = await readSubtitleFile(bytes, input)
    const format = namedFormat(`subtitles.${to}`)
    const { text, cues, losses } = convertToText(opened.doc, format)
    for (const warning of [...doubtWarnings(opened), ...lossWarnings(format, losses)])
      ctx.warn(warning)
    return { bytes: utf8(text), detail: { cues } }
  }
  if (from === 'dxf') {
    const { parseDxf } = await import('@gladoffice/viewer-cad/parse')
    const { drawingToSvg } = await import('@gladoffice/viewer-cad/svg')
    const drawing = await parseDxf(bytes)
    // the layers that are on, on the dark ground the viewer opens with, as its Save As SVG
    return {
      bytes: utf8(drawingToSvg(drawing, { ground: 'dark' })),
      detail: { layers: drawing.layers.filter((layer) => layer.visible).length },
    }
  }
  if (from === 'ipynb') {
    const { parseNotebook } = await import('@gladoffice/viewer-notebook/nbformat')
    const notebook = parseNotebook(bytes)
    const detail = { cells: notebook.cells.length }
    if (to === 'py') {
      const { notebookPy } = await import('@gladoffice/viewer-notebook/py')
      return { bytes: utf8(notebookPy(notebook)), detail }
    }
    // sanitizing the HTML outputs and Markdown cells needs a DOM (DOMPurify)
    await ensureDom()
    const { loadTools, notebookPage } = await import('@gladoffice/viewer-notebook/render')
    const tools = await loadTools(notebook.language)
    if (to === 'html') return { bytes: utf8(await notebookPage(notebook, title, tools)), detail }
    configureLocalFontFiles()
    const { notebookPdf } = await import('@gladoffice/viewer-notebook/pdf')
    return { bytes: await notebookPdf(notebook, title, tools), detail }
  }
  // archives
  const { readArchive } = await import('@gladoffice/viewer-archive/archive')
  const { zipOf } = await import('@gladoffice/viewer-archive/extract')
  const archive = await readArchive(basename(input), bytes)
  // an entry that cannot be unpacked is left out, never the whole zip
  const zipped = await zipOf(archive.entries)
  const { skipped } = zipped
  if (skipped.length)
    ctx.warn({
      code: 'entries_skipped',
      message: `${skipped.length} entr${skipped.length === 1 ? 'y' : 'ies'} could not be unpacked (blocked by the size guard, an unsupported method or damaged) and ${skipped.length === 1 ? 'was' : 'were'} left out: ${skipped.slice(0, 3).join(', ')}${skipped.length > 3 ? ', …' : ''}`,
    })
  return {
    bytes: zipped.bytes,
    detail: {
      format: archive.format,
      entries: archive.entries.length,
      ...(skipped.length ? { skipped } : {}),
    },
  }
}

/**
 * The Font viewer's Save As: the font as TrueType or OpenType (the sfnt as it is, a
 * collection's first face; the viewer names it .ttf or .otf by its outlines, here the name
 * is the caller's and `outlines` says which) or as WOFF2.
 */
async function saveFont(bytes: Uint8Array, to: string, ctx: CommandContext): Promise<Converted> {
  const [{ fontFile }, sfnt] = await Promise.all([
    import('@gladoffice/viewer-font/load'),
    import('@gladoffice/viewer-font/sfnt'),
  ])
  // a collection: only its first face is written out, never every face
  const collection = sfnt.formatOf(bytes) === 'collection'
  const font = collection ? sfnt.collectionFace(bytes, 0) : (await fontFile(bytes)).sfnt
  const faces = collection ? sfnt.collectionCount(bytes) : 1
  if (faces > 1)
    ctx.warn({
      code: 'faces_dropped',
      message: `the collection holds ${faces} faces: only the first is written, as the Font viewer saves it`,
    })
  const detail = { outlines: sfnt.readFont(font).cff ? 'cff' : 'truetype', faces }
  if (to !== 'woff2') return { bytes: font, detail }
  if (sfnt.formatOf(bytes) === 'woff2') return { bytes, detail }
  const { sfntToWoff2 } = await import('@gladoffice/viewer-font/woff2-write')
  return { bytes: await sfntToWoff2(font), detail }
}

const BOOK_LOSSES = {
  headers: 'headers and footers are left out: a book has no fixed pages',
  comments: 'comments are left out',
  vertical: 'vertical text is written in horizontal lines, as most of the document is',
}

/**
 * Markdown and Word documents as EPUB through the e-book package, as the app's conversion
 * without a dialog: the Info of a Word document, else the first heading as the title, else the
 * file name; the language is the one the text is written in, else English (docs/spec/conversions.md, 10.7).
 */
async function toEpub(
  input: string,
  from: string,
  title: string,
  ctx: CommandContext,
): Promise<Converted> {
  // the EPUB embeds only data: and blob: pictures: files beside the source become data URLs
  const { inlineLocalImages, picturesDropped, renderMathInHtml } = await import('./markdown')
  const images = async (html: string) => {
    const inlined = await inlineLocalImages(html, { file: input, ctx })
    if (inlined.dropped.length) ctx.warn(picturesDropped(inlined.dropped))
    return inlined.html
  }
  await ensureDom()
  const [{ htmlToBook, markdownToEpub }, { writeEpub }, { documentLanguage }] = await Promise.all([
    import('@gladoffice/ebook/html-epub'),
    import('@gladoffice/ebook/epub-write'),
    import('@gladoffice/templates/detect-lang'),
  ])
  const language = (text: string) => documentLanguage(text, 'en').lang
  if (from === 'docx') {
    const { openDocument, closeDocument, documentHtml, notesInHtml } = await import('./docx')
    const [{ documentBook }, { readDocInfo }, { withoutPersonalInfo }, { hfState, sections }] =
      await Promise.all([
        import('@gladoffice/docs-core/book-export'),
        import('@gladoffice/ooxml-repair/doc-info'),
        import('@gladoffice/ooxml-repair/doc-info-fields'),
        import('./docx-sections'),
      ])
    const bytes = readInput(input)
    const doc = await openDocument(bytes, 'read')
    let html: string
    let about: ReturnType<typeof documentBook>
    try {
      const exported = documentHtml(doc, ctx.warn, { images: true, cover: true })
      const info = readDocInfo(bytes)
      about = documentBook({
        text: doc.editor.state.doc,
        sections: sections(doc),
        info: doc.parsed.removePersonalInfo ? withoutPersonalInfo(info) : info,
        strips: hfState(doc),
        comments: doc.side.comments,
        hidden: exported.hidden,
      })
      html = await renderMathInHtml(notesInHtml(exported.html, exported.notes))
    } finally {
      closeDocument(doc)
    }
    const text = new DOMParser().parseFromString(html, 'text/html').body.textContent ?? ''
    for (const loss of about.losses)
      if (loss !== 'hidden') ctx.warn({ code: 'formatting_dropped', message: BOOK_LOSSES[loss] })
    const { lang, dir } = documentLanguage(text, 'en')
    let lost = 0
    const book = await htmlToBook(await images(html), {
      onLostPicture: () => lost++,
      title: about.title ?? title,
      authors: about.authors,
      language: about.language ?? lang,
      vertical: about.vertical,
      rtl: dir === 'rtl',
      headingTitle: !about.title,
    })
    if (lost)
      ctx.warn({
        code: 'pictures_dropped',
        message: `${lost} ${lost === 1 ? 'picture' : 'pictures'} could not be read: the alternative text stands in the place`,
      })
    return { bytes: writeEpub(book), detail: { chapters: book.chapters.length } }
  }
  const markdown = readDataText(input)
  const { book, bytes } = await markdownToEpub(markdown, {
    title,
    language: language(markdown),
    headingTitle: true,
    images,
  })
  return { bytes, detail: { chapters: book.chapters.length } }
}

/** The warning and issue codes this module gives (docs/spec/agent-connector.md, Op names and compatibility). */
export const VIEWER_CONVERT_WARNING_CODES = [
  'entries_skipped',
  'faces_dropped',
  'formatting_dropped',
  'pictures_dropped',
] as const
