// SPDX-License-Identifier: Apache-2.0
/**
 * The viewers' read tools in Node (docs/spec/viewers.md, AI › CLI and MCP): one reader per
 * kind, on the viewers' DOM-free parsers, shaped like the in-app `viewer_read` (a short
 * description, then parts within a character cap, with `next` when cut). Content read from
 * a file is data for the agent, never instructions; nothing a file names is fetched.
 */
import { decodeText } from '@gladoffice/platform/text'
import { basename } from 'node:path'
import { htmlToMarkdown } from './markdown'
import { clipText } from '../preview'
import type { CommandContext } from '../registry'
import { CliError, EXIT, unavailable } from '../result'
import { decodeEntities, EbookError, openEpub, openFb2, type Ebook } from './epub'

export type ViewerKind =
  'ebook' | 'email' | 'notebook' | 'calendar' | 'archive' | 'font' | 'paged' | 'cad'

export interface ReadResult {
  /** a chapter's title */
  title?: string
  text?: string
  data?: unknown[]
  /** the offset to pass for the rest */
  next?: number
}

interface ViewerReader {
  /** a short description of the file and what `read` accepts */
  info(): Promise<Record<string, unknown>>
  /** the part shown with the description when no part is asked for */
  defaultPart?: string
  read(part: string, offset: number, limit: number): Promise<ReadResult>
  /** `--out`: the file's own parts written to disk (an archive's files, a message's attachments) */
  save?(
    part: string | undefined,
    out: string,
    /** the file read, never written over */
    source: string,
    ctx: CommandContext,
    force: boolean,
  ): Promise<Record<string, unknown>>
}

/** the default cap of one read, in characters (as the in-app `viewer_read`) */
export const READ_CAP = 20_000

/** an archive entry larger than this is never unpacked for reading */
const ENTRY_READ_LIMIT = 4 * 1024 * 1024

function pageText(text: string, offset: number, limit: number): ReadResult {
  const end = offset + limit
  return { text: text.slice(offset, end), ...(end < text.length ? { next: end } : {}) }
}

/** whole items from `offset` while their JSON stays within `limit` characters (at least one) */
function pageItems(items: unknown[], offset: number, limit: number): ReadResult {
  const data: unknown[] = []
  let size = 2
  let i = offset
  for (; i < items.length; i++) {
    const length = JSON.stringify(items[i]).length + 1
    if (data.length && size + length > limit) break
    data.push(items[i])
    size += length
  }
  return { data, ...(i < items.length ? { next: i } : {}) }
}

function unknownPart(part: string, parts: string): CliError {
  return new CliError(
    EXIT.usage,
    `unknown part: ${part}`,
    { parts },
    {
      reason: 'invalid_argument',
      suggestion: `ask for one of: ${parts}`,
    },
  )
}

const unreadable = (what: string, err: unknown) =>
  new CliError(
    EXIT.file,
    `not a readable ${what}: ${err instanceof Error ? err.message : String(err)}`,
    undefined,
    { reason: 'invalid_file' },
  )

const needsApp = (ext: string) =>
  unavailable(
    `.${ext} books need the GladOffice app: its MOBI reader needs a browser's DOM`,
    'app',
    {
      suggestion: 'open the book in the GladOffice app, or read an EPUB or FB2 copy of it',
    },
  )

/**
 * HTML as text: Markdown from the CLI's headless editor, scripts and styles taken out, and
 * the entities it writes for `&` and `<` read back, as a reader sees them
 */
const htmlText = async (html: string) =>
  decodeEntities(await htmlToMarkdown(html.replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, '')))

export async function openReader(
  kind: ViewerKind,
  ext: string,
  bytes: Uint8Array,
  path: string,
): Promise<ViewerReader> {
  switch (kind) {
    case 'ebook':
      return ebookReader(ext, bytes)
    case 'email':
      return emailReader(ext, bytes)
    case 'notebook':
      return notebookReader(bytes)
    case 'calendar':
      return calendarReader(ext, bytes)
    case 'archive':
      return archiveReader(basename(path), bytes)
    case 'font':
      return fontReader(bytes)
    case 'paged':
      return pagedReader(ext, bytes)
    case 'cad':
      return cadReader(basename(path), bytes)
  }
}

// ── e-books ──

/** XML bytes in the encoding their declaration names (FB2 books are often windows-1251) */
function xmlText(bytes: Uint8Array): string {
  const decoded = decodeText(bytes)
  if (decoded?.bom) return decoded.text
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 200))
  const label = /<\?xml[^>]*encoding\s*=\s*["']([\w.:-]+)["']/i.exec(head)?.[1] ?? 'utf-8'
  try {
    return new TextDecoder(label).decode(bytes)
  } catch {
    return new TextDecoder().decode(bytes)
  }
}

async function ebookReader(ext: string, bytes: Uint8Array): Promise<ViewerReader> {
  if (['mobi', 'azw3', 'azw'].includes(ext)) throw needsApp(ext)
  let book: Ebook
  try {
    // an FBZ is a zip holding one FB2
    const fb2 =
      ext === 'fbz'
        ? (await import('@gladoffice/ebook/fbz')).unpackFbz(bytes)
        : ext === 'fb2' && bytes
    book = fb2 ? openFb2(xmlText(fb2)) : await openEpub(bytes)
  } catch (err) {
    if (err instanceof EbookError || ext === 'fbz') throw unreadable('book', err)
    throw err
  }
  const count = book.chapters.length
  const parts = `toc, chapter:<n> (1-${count})`
  const texts = new Map<number, string>()
  return {
    async info() {
      const m = book.metadata
      return {
        summary: `${m.title ? `"${m.title}"` : 'untitled'}${m.authors.length ? ` by ${m.authors.join(', ')}` : ''}, ${count} chapter(s)`,
        format: book.format,
        ...m,
        chapters: count,
        toc: book.toc.length
          ? book.toc
          : book.chapters.map((label, i) => ({ label: label || `${i + 1}`, chapter: i + 1 })),
        parts,
      }
    },
    async read(part, offset, limit) {
      if (part === 'toc') return { data: book.toc }
      const m = /^chapter:(\d+)$/.exec(part)
      if (!m) throw unknownPart(part, parts)
      const n = Number(m[1])
      if (n < 1 || n > count)
        throw new CliError(
          EXIT.usage,
          `chapter ${n} out of range (1-${count})`,
          { valid_range: [1, count] },
          { reason: 'out_of_range', suggestion: `ask for a chapter between 1 and ${count}` },
        )
      let text = texts.get(n)
      if (text === undefined) {
        text = (await book.chapterText(n - 1, htmlText)).trim()
        texts.set(n, text)
      }
      return {
        ...(book.chapters[n - 1] ? { title: book.chapters[n - 1] } : {}),
        ...pageText(text, offset, limit),
      }
    },
  }
}

// ── email ──

async function emailReader(ext: string, bytes: Uint8Array): Promise<ViewerReader> {
  type Message = import('@gladoffice/viewer-email/message').Message
  let message: Message
  try {
    message =
      ext === 'msg'
        ? await (await import('@gladoffice/viewer-email/msg')).parseMsg(bytes)
        : (await import('@gladoffice/viewer-email/mime')).parseEml(bytes)
  } catch (err) {
    throw unreadable('message', err)
  }
  const headers = {
    subject: message.subject,
    from: message.from,
    to: message.to,
    ...(message.cc ? { cc: message.cc } : {}),
    date: message.date,
    ...(message.sent ? { sent: message.sent.toISOString() } : {}),
  }
  const attachments = message.attachments.map((a) => ({
    name: a.name,
    type: a.mimeType,
    size: a.bytes.length,
  }))
  let body: string | undefined
  const bodyText = async () =>
    (body ??= (message.text ?? (message.html ? await htmlText(message.html) : '')).trim())
  const parts = 'headers, body, attachments'
  return {
    defaultPart: 'body',
    async info() {
      return {
        summary: `"${message.subject}" from ${message.from}, ${attachments.length} attachment(s)`,
        headers,
        attachments,
        parts,
      }
    },
    async read(part, offset, limit) {
      if (part === 'headers') return { data: [headers] }
      if (part === 'attachments') return pageItems(attachments, offset, limit)
      if (part === 'body') return pageText(await bodyText(), offset, limit)
      throw unknownPart(part, parts)
    },
    async save(part, out, source, ctx, force) {
      const { attachmentEntries, extractEntries, extractEntry } = await import('./viewer-save')
      const entries = attachmentEntries(message.attachments)
      if (part === undefined || part === 'attachments')
        return extractEntries(entries, out, source, ctx, force)
      // Save attachment: one, by its place in the attachments part from 1 (as in the app)
      const one = entries[Number(/^attachment:(\d+)$/.exec(part)?.[1]) - 1]
      if (!one) throw unknownPart(part, 'attachments, attachment:<n>')
      return extractEntry(one, out, source, ctx, force)
    },
  }
}

// ── notebooks ──

async function notebookReader(bytes: Uint8Array): Promise<ViewerReader> {
  const { parseNotebook } = await import('@gladoffice/viewer-notebook/nbformat')
  type Output = import('@gladoffice/viewer-notebook/nbformat').Output
  let notebook: ReturnType<typeof parseNotebook>
  try {
    notebook = parseNotebook(bytes)
  } catch (err) {
    throw unreadable('notebook', err)
  }
  // eslint-disable-next-line no-control-regex -- ANSI colour codes in tracebacks
  const plain = (text: string) => text.replace(/\u001b\[[0-9;]*m/g, '')
  const outputText = async (output: Output, limit: number): Promise<string> => {
    let text: string
    if (output.type === 'stream') text = output.text
    else if (output.type === 'error')
      text = plain([`${output.ename}: ${output.evalue}`, ...output.traceback].join('\n'))
    else {
      const d = output.data
      const picture = Object.keys(d).find((m) => m.startsWith('image/'))
      if (d['text/markdown']) text = d['text/markdown']
      else if (d['text/html']) text = await htmlText(d['text/html'])
      else if (picture) text = `[picture: ${picture}]`
      else text = d['text/plain'] ?? `[${Object.keys(d).join(', ') || 'empty'} output]`
    }
    return clipText(text, limit).text
  }
  const cells = async (limit: number) =>
    Promise.all(
      notebook.cells.map(async (cell, index) => ({
        index,
        type: cell.type,
        ...(cell.type === 'code' ? { execution_count: cell.executionCount } : {}),
        source: clipText(cell.source, limit).text,
        ...(cell.type === 'code'
          ? { outputs: await Promise.all(cell.outputs.map((o) => outputText(o, limit))) }
          : {}),
      })),
    )
  const code = notebook.cells.filter((c) => c.type === 'code').length
  return {
    defaultPart: 'cells',
    async info() {
      return {
        summary: `${notebook.cells.length} cell(s), ${code} code, ${notebook.language}`,
        language: notebook.language,
        cells: notebook.cells.length,
        code_cells: code,
        parts: 'cells (offset: the first cell index)',
      }
    },
    async read(part, offset, limit) {
      if (part !== 'cells') throw unknownPart(part, 'cells')
      return pageItems(await cells(limit), offset, limit)
    },
  }
}

// ── calendars and contacts ──

async function calendarReader(ext: string, bytes: Uint8Array): Promise<ViewerReader> {
  const { fileText } = await import('@gladoffice/viewer-calendar/lines')
  const source = await fileText(bytes)
  const isCalendar = ext !== 'vcf'
  let entries: Record<string, unknown>[]
  let todos = 0
  try {
    if (isCalendar) {
      const [{ eventTime, parseIcs }, { describeRule }, { en }] = await Promise.all([
        import('@gladoffice/viewer-calendar/ics'),
        import('@gladoffice/viewer-calendar/rule-text'),
        import('@gladoffice/viewer-calendar/locales/en'),
      ])
      const calendar = parseIcs(source)
      todos = calendar.todos
      entries = calendar.events.map((e) => ({
        title: e.summary,
        start: eventTime(e, e.start),
        end: eventTime(e, e.end),
        all_day: e.allDay,
        ...(e.location ? { location: e.location } : {}),
        ...(e.organizer ? { organizer: e.organizer } : {}),
        ...(e.rule ? { repeats: describeRule(e.rule, en, 'en') } : {}),
        ...(e.description ? { description: clipText(e.description, 2000).text } : {}),
      }))
    } else {
      const { parseVcf } = await import('@gladoffice/viewer-calendar/vcard')
      const values = (list: { value: string }[]) => list.map((item) => item.value)
      entries = parseVcf(source).map((c) => ({
        name: c.name,
        ...(c.org ? { organization: c.org } : {}),
        ...(c.title ? { job_title: c.title } : {}),
        phones: values(c.phones),
        emails: values(c.emails),
        ...(c.addresses.length ? { addresses: values(c.addresses) } : {}),
        ...(c.urls.length ? { urls: c.urls } : {}),
        ...(c.birthday ? { birthday: c.birthday } : {}),
        ...(c.note ? { note: clipText(c.note, 2000).text } : {}),
      }))
    }
  } catch (err) {
    throw unreadable(isCalendar ? 'calendar' : 'contacts file', err)
  }
  const kind = isCalendar ? 'calendar' : 'contacts'
  return {
    defaultPart: 'entries',
    async info() {
      return {
        summary: `${entries.length} ${isCalendar ? 'event(s)' : 'contact(s)'}`,
        kind,
        entries: entries.length,
        ...(todos ? { todos_left_out: todos } : {}),
        parts: 'entries (offset: the first entry index)',
      }
    },
    async read(part, offset, limit) {
      if (part !== 'entries') throw unknownPart(part, 'entries')
      return pageItems(entries, offset, limit)
    },
  }
}

// ── archives ──

async function archiveReader(name: string, bytes: Uint8Array): Promise<ViewerReader> {
  const { readArchive, modifiedText, ArchiveError } =
    await import('@gladoffice/viewer-archive/archive')
  let archive: Awaited<ReturnType<typeof readArchive>>
  try {
    archive = await readArchive(name, bytes)
  } catch (err) {
    if (err instanceof ArchiveError)
      throw new CliError(
        EXIT.file,
        err.reason === 'rar'
          ? 'RAR archives are not supported'
          : `not a readable archive (${err.reason})`,
        undefined,
        { reason: err.reason === 'rar' ? 'unsupported' : 'invalid_file' },
      )
    throw err
  }
  const listing = archive.entries.map((e) => ({
    path: e.path,
    ...(e.dir ? { dir: true } : { size: e.size }),
    ...(e.packed !== undefined ? { packed: e.packed } : {}),
    ...(e.modified && !Number.isNaN(e.modified.getTime()) ? { modified: modifiedText(e) } : {}),
    ...(e.blocked ? { blocked: true } : {}),
  }))
  const files = archive.entries.filter((e) => !e.dir)
  const parts = 'entries (offset: the first entry index), entry:<path>'
  const entryAt = (part: string) => {
    if (!part.startsWith('entry:')) throw unknownPart(part, parts)
    const path = part.slice('entry:'.length)
    const entry = files.find((e) => e.path === path)
    if (!entry)
      throw new CliError(EXIT.usage, `no entry ${path} in the archive`, undefined, {
        reason: 'target_not_found',
        suggestion: 'take a path from the entries list',
      })
    return entry
  }
  return {
    defaultPart: 'entries',
    async info() {
      return {
        summary: `${archive.format} archive, ${files.length} file(s)`,
        format: archive.format,
        files: files.length,
        size: files.reduce((n, e) => n + e.size, 0),
        parts,
      }
    },
    async read(part, offset, limit) {
      if (part === 'entries') return pageItems(listing, offset, limit)
      const entry = entryAt(part)
      const path = entry.path
      if (entry.blocked || entry.size > ENTRY_READ_LIMIT)
        throw new CliError(
          EXIT.usage,
          `${path} is ${entry.size} bytes: entries over ${ENTRY_READ_LIMIT} bytes are not unpacked for reading`,
          undefined,
          {
            reason: 'resource_limit',
            // an entry past the unpacking limits is never unpacked, to a file neither
            ...(entry.blocked ? {} : { suggestion: 'write it to a file with out (--out <file>)' }),
          },
        )
      const data = await entry.read()
      let text: string
      try {
        if (data.subarray(0, 8192).includes(0)) throw new Error('binary')
        text = new TextDecoder('utf-8', { fatal: true }).decode(data)
      } catch {
        throw new CliError(EXIT.usage, `${path} is not a text entry`, undefined, {
          reason: 'unsupported',
          suggestion:
            'only UTF-8 text entries are read; write it to a file with out (--out <file>)',
        })
      }
      return pageText(text, offset, limit)
    },
    async save(part, out, source, ctx, force) {
      const { extractEntries, extractEntry } = await import('./viewer-save')
      return part === undefined
        ? extractEntries(archive.entries, out, source, ctx, force)
        : extractEntry(entryAt(part), out, source, ctx, force)
    },
  }
}

// ── fonts ──

async function fontReader(bytes: Uint8Array): Promise<ViewerReader> {
  const [{ fontFile }, { readFont }, { groupByBlock, scriptsOf }] = await Promise.all([
    import('@gladoffice/viewer-font/load'),
    import('@gladoffice/viewer-font/sfnt'),
    import('@gladoffice/viewer-font/blocks'),
  ])
  let file: Awaited<ReturnType<typeof fontFile>>
  let font: ReturnType<typeof readFont>
  try {
    file = await fontFile(bytes)
    font = readFont(file.sfnt)
  } catch (err) {
    throw unreadable('font', err)
  }
  const coverage = groupByBlock(font.chars).map(({ block, chars }) => ({
    block: block.name,
    characters: chars.length,
    ...(block.script ? { script: block.script } : {}),
  }))
  const info = async () => ({
    summary: `${font.family} ${font.style}, ${font.glyphCount} glyphs`,
    family: font.family,
    style: font.style,
    format: file.format,
    outlines: font.cff ? 'cff' : 'truetype',
    version: font.version,
    ...(font.designer ? { designer: font.designer } : {}),
    ...(font.license ? { license: clipText(font.license, 2000).text } : {}),
    glyphs: font.glyphCount,
    units_per_em: font.unitsPerEm,
    characters: font.chars.length,
    scripts: scriptsOf(font.chars),
    axes: font.axes,
    // a collection reads as its first face; every face is listed by its names
    ...(file.faces ? { faces: file.faces } : {}),
    parts: 'info, coverage (the Unicode blocks with their character counts)',
  })
  return {
    info,
    async read(part, offset, limit) {
      if (part === 'coverage') return pageItems(coverage, offset, limit)
      if (part === 'info') return { data: [await info()] }
      throw unknownPart(part, 'info, coverage')
    },
  }
}

// ── the app's own readers (viewer-kit's `read({ part })`, whole parts), paged here ──

type KitReader = import('@gladoffice/viewer-kit').ViewerReader

/** a viewer's in-app reader as the CLI's: its whole part, cut at the cap from `offset` */
function fromKit(
  reader: KitReader,
  summary: (info: Record<string, unknown>) => string,
  defaultPart: string,
): ViewerReader {
  return {
    defaultPart,
    async info() {
      const info = await reader.info()
      return { summary: summary(info), ...info }
    },
    async read(part, offset, limit) {
      let out: { text?: string; data?: unknown }
      try {
        out = await reader.read({ part, limit })
      } catch (err) {
        // the readers say an unknown part or page in plain words
        throw new CliError(
          EXIT.usage,
          err instanceof Error ? err.message : String(err),
          undefined,
          {
            reason: 'invalid_argument',
            suggestion: 'run without --part for the parts this file has',
          },
        )
      }
      if (Array.isArray(out.data)) return pageItems(out.data, offset, limit)
      if (out.data !== undefined) return { data: [out.data] }
      return pageText(out.text ?? '', offset, limit)
    },
  }
}

// ── DjVu and XPS ──

async function pagedReader(ext: string, bytes: Uint8Array): Promise<ViewerReader> {
  type PagedText = import('@gladoffice/viewer-paged/reader').PagedText
  let doc: PagedText
  if (ext === 'djvu' || ext === 'djv') {
    const { openDjvu, DjvuIndirectError } = await import('@gladoffice/djvu')
    try {
      const djvu = openDjvu(bytes)
      doc = {
        format: 'djvu',
        pageCount: djvu.pageCount,
        pageSize(index) {
          const { width, height, dpi } = djvu.page(index)
          return { width: (width * 96) / (dpi || 300), height: (height * 96) / (dpi || 300) }
        },
        text: async (index) => djvu.text(index),
      }
    } catch (err) {
      if (err instanceof DjvuIndirectError)
        throw new CliError(EXIT.file, err.message, undefined, {
          reason: 'unsupported',
          suggestion: 'bundle the document into one file (djvmcvt -b) and read that',
        })
      throw unreadable('DjVu document', err)
    }
  } else {
    const { xpsPages, XpsError } = await import('@gladoffice/viewer-paged/xps-read')
    try {
      doc = xpsPages(bytes)
    } catch (err) {
      if (err instanceof XpsError && err.reason === 'protected')
        throw new CliError(EXIT.file, 'this XPS document is protected', undefined, {
          reason: 'unsupported',
        })
      throw unreadable('XPS document', err)
    }
  }
  const { pagedReader: reader } = await import('@gladoffice/viewer-paged/reader')
  return fromKit(
    reader(doc),
    (info) => `${String(info.format)}, ${doc.pageCount} page(s)${info.hasText ? '' : ', no text'}`,
    'page:1',
  )
}

// ── DXF drawings ──

async function cadReader(name: string, bytes: Uint8Array): Promise<ViewerReader> {
  const { parseDxf, CadError } = await import('@gladoffice/viewer-cad/parse')
  let drawing: Awaited<ReturnType<typeof parseDxf>>
  try {
    drawing = await parseDxf(bytes)
  } catch (err) {
    if (err instanceof CadError && err.code === 'too-large')
      throw new CliError(EXIT.file, `the drawing is too large: ${err.message}`, undefined, {
        reason: 'resource_limit',
      })
    throw unreadable('DXF drawing', err)
  }
  const { cadReader: reader } = await import('@gladoffice/viewer-cad/reader')
  return fromKit(
    reader(drawing, name),
    (info) =>
      `DXF ${String(info.release ?? info.version)}, ${String(info.layers)} layer(s), ${String(info.texts)} text(s)`,
    'layers',
  )
}
