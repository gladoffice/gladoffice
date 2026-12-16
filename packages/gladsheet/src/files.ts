// SPDX-License-Identifier: Apache-2.0
// The workbook as .gladsheet entries and back: workbook.json, sheets/<sid>.gst,
// styles/<name>.txt, names.txt, media.txt, cache/<sid>.tsv, parts/ and media/. The reader is
// strict: every refusal is a GladsheetError with the entry and the line.
import {
  CONFLICT_LINE,
  MEDIA_ENTRY,
  dec,
  enc,
  lfEntries,
  newerMinorNotice,
  safePath,
} from '@gladoffice/gladformat'
import { splitAddr } from './a1'
import { GladsheetError, type GladsheetIssue } from './errors'
import { REL_BASE, kvEmit, kvParse, readSheetText, sheetText } from './gst'
import { relsXml } from './read-xlsx'
import type { DefinedName, Sheet, Workbook } from './model'
import { GLADSHEET_MIMETYPE } from './sniff'
import { recordOfFile, styleFileText } from './styles'
import {
  GLADSHEET_MINOR,
  GLADSHEET_SCHEMA,
  isNewerMinor,
  readWorkbookJson,
  workbookJsonText,
} from './workbook'
import type { GladsheetFiles } from './index'

/**
 * an entry of text (a checkout may have given it CRLF line ends: `lfEntries`); media are
 * bytes named by their hash whatever their extension (a `.txt` part keeps its CRLF)
 */
export const isTextEntry = (name: string): boolean =>
  !name.startsWith('media/') &&
  (/\.(gst|json|xml|txt|rels|tsv)$|^mimetype$/.test(name) || name.startsWith('parts/'))

const SHEET_ENTRY = /^sheets\/([a-km-z2-9]{6})\.gst$/
const STYLE_ENTRY = /^styles\/([0-9a-f]{6,64})\.txt$/
const escTsv = (s: string) =>
  s.replace(/\\/g, '\\\\').replace(/\t/g, '\\t').replace(/\n/g, '\\n').replace(/\r/g, '\\r')
const unescTsv = (s: string) =>
  s.replace(/\\(.)/g, (_, c: string) =>
    c === 't' ? '\t' : c === 'n' ? '\n' : c === 'r' ? '\r' : c,
  )
const sortStr = <T>(xs: T[], key: (x: T) => string) =>
  xs.sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0))

const DEFAULT_WORKBOOK =
  '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets/></workbook>'
const defaultContentTypes = (wbPart: string) =>
  '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
  '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
  '<Default Extension="xml" ContentType="application/xml"/>' +
  `<Override PartName="/${wbPart}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/></Types>`

/**
 * The entry of a package part: `parts/` and its name, a segment that starts with `.` or `%`
 * written `%2E…` or `%25…` (folder writers keep away from dot-files: `_rels/.rels` is
 * `parts/_rels/%2Erels`).
 */
export const partEntry = (part: string): string =>
  'parts/' +
  part
    .split('/')
    .map((s) =>
      s.startsWith('.') ? '%2E' + s.slice(1) : s.startsWith('%') ? '%25' + s.slice(1) : s,
    )
    .join('/')
const partOfEntry = (entry: string): string =>
  entry
    .slice(6)
    .split('/')
    .map((s) =>
      s.startsWith('%2E') ? '.' + s.slice(3) : s.startsWith('%25') ? '%' + s.slice(3) : s,
    )
    .join('/')

// ---- names.txt ----
const NAME_LINE =
  /^(\*|[a-km-z2-9]{6}) ("(?:[^"\\]|\\.)*")(?: \{((?:[^}"]|"(?:[^"\\]|\\.)*")*)\})? = ("(?:[^"\\]|\\.)*")$/

function namesText(names: DefinedName[]): string {
  const lines = sortStr(
    names.map((n) => ({
      key: `${n.scope ?? ''}\u0000${n.name.toLowerCase()}\u0000${n.name}`,
      line:
        `${n.scope ?? '*'} ${JSON.stringify(n.name)}` +
        (Object.keys(n.attrs).length ? ' {' + kvEmit(n.attrs) + '}' : '') +
        ` = ${JSON.stringify(n.ref)}`,
    })),
    (x) => x.key,
  ).map((x) => x.line)
  return lines.length ? lines.join('\n') + '\n' : ''
}

function readNames(text: string, sheetIds: Set<string>): DefinedName[] {
  const path = 'names.txt'
  const out: DefinedName[] = []
  text.split('\n').forEach((line, i) => {
    if (line === '' && i === text.split('\n').length - 1) return
    const fail = (msg: string): never => {
      throw new GladsheetError(CONFLICT_LINE.test(line) ? 'conflict' : 'syntax', msg, path, i + 1)
    }
    if (CONFLICT_LINE.test(line))
      fail('a git conflict marker: resolve the conflict, then check again')
    const m = NAME_LINE.exec(line)
    const attrs = m && kvParse(m[3] ?? '')
    if (!m || !attrs) return fail(`not a defined-name line "${line.slice(0, 40)}"`)
    if (m[1] !== '*' && !sheetIds.has(m[1]!)) fail(`the name's sheet ${m[1]} does not exist`)
    out.push({
      name: JSON.parse(m[2]!) as string,
      ...(m[1] !== '*' ? { scope: m[1]! } : {}),
      attrs,
      ref: JSON.parse(m[4]!) as string,
    })
  })
  return out
}

/** The entries of a workbook (marks are the encoder's). */
export function workbookToFiles(wb: Workbook, withCache: boolean): GladsheetFiles {
  const files: GladsheetFiles = new Map()
  const put = (n: string, s: string) => files.set(n, enc(s))
  put('mimetype', GLADSHEET_MIMETYPE)
  put(
    'workbook.json',
    workbookJsonText({
      format: 'gladsheet',
      schema: GLADSHEET_SCHEMA,
      minor: GLADSHEET_MINOR,
      ...(wb.name ? { name: wb.name } : {}),
      ...(wb.info && Object.keys(wb.info).length ? { info: wb.info } : {}),
      workbookPart: wb.workbookPart,
      ...(wb.defaultStyle ? { defaultStyle: wb.defaultStyle } : {}),
      ...(wb.activeSheet ? { activeSheet: wb.activeSheet } : {}),
      ...(wb.extensions && Object.keys(wb.extensions).length ? { extensions: wb.extensions } : {}),
    }),
  )
  for (const sh of wb.sheets) {
    put(`sheets/${sh.id}.gst`, sheetText(sh))
    if (withCache && sh.cache.size) {
      const rows = sortStr([...sh.cache], ([a]) => {
        const [c, r] = splitAddr(a) ?? [0, 0]
        return String(r).padStart(8, '0') + String(c).padStart(6, '0')
      })
      put(
        `cache/${sh.id}.tsv`,
        rows.map(([a, [t, v]]) => `${a}\t${t}\t${escTsv(v)}`).join('\n') + '\n',
      )
    }
  }
  for (const [name, rec] of wb.styles) put(`styles/${name}.txt`, styleFileText(rec))
  const names = namesText(wb.names)
  if (names) put('names.txt', names)
  if (wb.binary.size)
    put(
      'media.txt',
      sortStr([...wb.binary], ([p]) => p)
        .map(([p, m]) => `${p}\t${m}`)
        .join('\n') + '\n',
    )
  for (const [p, text] of wb.parts) put(partEntry(p), text)
  for (const [m, data] of wb.media) files.set(m, data)
  return files
}

interface ReadFiles {
  wb: Workbook
  warnings: GladsheetIssue[]
}

/** Read the entries strictly; throws GladsheetError on the first refusal. */
export function filesToWorkbook(entries: GladsheetFiles): ReadFiles {
  const files = lfEntries(entries, isTextEntry)
  const text = (n: string) => dec(files.get(n)!)
  const mt = files.get('mimetype')
  if (!mt || dec(mt).trim() !== GLADSHEET_MIMETYPE)
    throw new GladsheetError(
      'not-gladsheet',
      `the mimetype entry is not ${GLADSHEET_MIMETYPE}`,
      'mimetype',
    )
  for (const n of files.keys())
    if (!safePath(n)) throw new GladsheetError('zip', 'an entry name that leaves the workbook', n)
  if (!files.has('workbook.json'))
    throw new GladsheetError('missing', 'no workbook.json', 'workbook.json')
  const meta = readWorkbookJson(text('workbook.json'))
  const warnings: GladsheetIssue[] = []
  if (isNewerMinor(meta))
    warnings.push({
      code: 'newer-minor',
      severity: 'warning',
      path: 'workbook.json',
      message: newerMinorNotice(meta.minor!, { schema: GLADSHEET_SCHEMA, minor: GLADSHEET_MINOR }),
    })
  const styles = new Map<string, string>()
  for (const n of files.keys()) {
    const m = STYLE_ENTRY.exec(n)
    if (!m) continue
    const t = text(n)
    t.split('\n').forEach((l, i) => {
      if (CONFLICT_LINE.test(l))
        throw new GladsheetError(
          'conflict',
          'a git conflict marker: resolve the conflict, then check again',
          n,
          i + 1,
        )
    })
    styles.set(m[1]!, recordOfFile(t))
  }
  const sheets: Sheet[] = []
  for (const n of [...files.keys()].sort()) {
    const m = SHEET_ENTRY.exec(n)
    if (!m) continue
    const r = readSheetText(text(n), n)
    warnings.push(...r.warnings)
    for (const [s, line] of r.styleUses)
      if (!styles.has(s))
        throw new GladsheetError('missing', `style ${s} has no file styles/${s}.txt`, n, line)
    const sh: Sheet = { ...r.sheet, id: m[1]! }
    const c = files.get(`cache/${sh.id}.tsv`)
    if (c)
      dec(c)
        .split('\n')
        .forEach((line, i, all) => {
          if (line === '' && i === all.length - 1) return
          const f = line.split('\t')
          if (f.length !== 3 || !splitAddr(f[0]!))
            throw new GladsheetError(
              'syntax',
              'a cache line is address, type and value',
              `cache/${sh.id}.tsv`,
              i + 1,
            )
          sh.cache.set(f[0]!, [f[1]!, unescTsv(f[2]!)])
        })
    sheets.push(sh)
  }
  const byOrder = new Map<number, Sheet[]>()
  for (const s of sheets) byOrder.set(s.order, [...(byOrder.get(s.order) ?? []), s])
  for (const [order, tie] of byOrder)
    if (tie.length > 1)
      warnings.push({
        code: 'sheet-order',
        severity: 'warning',
        path: `sheets/${tie[1]!.id}.gst`,
        message: `sheets ${tie.map((s) => `"${s.name}"`).join(' and ')} have the same order ${order} (ordered by id on read)`,
      })
  sheets.sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1))
  const seen = new Map<string, string>()
  for (const s of sheets) {
    const k = s.name.toLowerCase()
    if (seen.has(k))
      throw new GladsheetError(
        'field',
        `two sheets are named "${s.name}" (${seen.get(k)} and ${s.id})`,
        `sheets/${s.id}.gst`,
      )
    seen.set(k, s.id)
  }
  if (meta.defaultStyle && !styles.has(meta.defaultStyle))
    throw new GladsheetError(
      'missing',
      `defaultStyle ${meta.defaultStyle} has no file`,
      'workbook.json',
    )
  if (meta.activeSheet && !sheets.some((s) => s.id === meta.activeSheet))
    throw new GladsheetError(
      'missing',
      `activeSheet ${meta.activeSheet} has no sheet file`,
      'workbook.json',
    )
  const names = files.has('names.txt')
    ? readNames(text('names.txt'), new Set(sheets.map((s) => s.id)))
    : []
  const parts = new Map<string, string>()
  for (const [n, d] of files) if (n.startsWith('parts/')) parts.set(partOfEntry(n), dec(d))
  // a file written by hand may leave out the workbook shell, the package relationships and the
  // content types: the reader knows them
  if (!parts.has(meta.workbookPart)) parts.set(meta.workbookPart, DEFAULT_WORKBOOK)
  if (!parts.has('_rels/.rels'))
    parts.set(
      '_rels/.rels',
      relsXml([
        {
          id: 'rId1',
          type: REL_BASE + 'officeDocument',
          target: meta.workbookPart,
          external: false,
        },
      ]),
    )
  if (!parts.has('[Content_Types].xml'))
    parts.set('[Content_Types].xml', defaultContentTypes(meta.workbookPart))
  const binary = new Map<string, string>()
  const media = new Map<string, Uint8Array>()
  if (files.has('media.txt'))
    text('media.txt')
      .split('\n')
      .forEach((line, i, all) => {
        if (line === '' && i === all.length - 1) return
        const [p, m, more] = line.split('\t')
        const fail = (msg: string, code: 'syntax' | 'missing' | 'conflict' = 'syntax'): never => {
          throw new GladsheetError(code, msg, 'media.txt', i + 1)
        }
        if (CONFLICT_LINE.test(line))
          fail('a git conflict marker: resolve the conflict, then check again', 'conflict')
        if (!p || !m || more !== undefined || !safePath(p) || !MEDIA_ENTRY.test(m))
          fail('a media line is a part name, a tab and a media entry')
        if (!files.has(m!)) fail(`no entry ${m}`, 'missing')
        binary.set(p!, m!)
        media.set(m!, files.get(m!)!)
      })
  const wb: Workbook = {
    ...(meta.name ? { name: meta.name } : {}),
    ...(meta.info ? { info: meta.info } : {}),
    workbookPart: meta.workbookPart,
    ...(meta.defaultStyle ? { defaultStyle: meta.defaultStyle } : {}),
    ...(meta.activeSheet ? { activeSheet: meta.activeSheet } : {}),
    ...(meta.extensions ? { extensions: meta.extensions } : {}),
    sheets,
    names,
    styles,
    parts,
    binary,
    media,
  }
  return { wb, warnings }
}
