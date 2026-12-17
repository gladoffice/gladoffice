// SPDX-License-Identifier: Apache-2.0
// checkGladdoc: every reason a .gladdoc is refused (or repaired on read), with the entry and
// line: the mimetype, document.json's fields and schema, git conflict markers, the `.gdt`
// grammar, duplicate block ids, missing raw/ and media/ entries, media hashes.
import {
  badMedia,
  conflictLines,
  lfEntries,
  newerMinorNotice,
  safePath,
} from '@gladoffice/gladformat'
import { newerFormatOf } from '@gladoffice/platform/newer-format'
import { checkedFormat, readerReads } from '@gladoffice/platform/package-entries'
import { decodeChecked } from './decode'
import { isNewerMinor, readDocumentJson, type GladdocDocument } from './document'
import { GladdocError, type GladdocIssue } from './errors'
import { GLADDOC_MINOR, GLADDOC_SCHEMA } from './fields'
import { parseBlocks, type Blk } from './gdt'
import { linesToItems } from './inline'
import { MIMETYPE } from './known'
import { dec } from './opc'
import { gdtFiles, referencesOf } from './refs'
import type { GladdocFiles } from './index'

/**
 * an entry of text (a checkout may have given it CRLF line ends: `lfEntries`); media are
 * bytes named by their hash whatever their extension (a `.txt` attachment keeps its CRLF)
 */
export const isTextEntry = (name: string): boolean =>
  !name.startsWith('media/') && /\.(gdt|json|xml|txt|rels)$|^mimetype$/.test(name)

/** document.json, checked; throws GladdocError */
export function readChecked(files: GladdocFiles): GladdocDocument {
  const j = files.get('document.json')
  if (!j) throw new GladdocError('missing', 'no document.json', 'document.json')
  return readDocumentJson(dec(j))
}

/** Whether the entries are of a newer minor than this reader's: they open read-only. */
export function hasNewerMinor(files: GladdocFiles): boolean {
  try {
    return isNewerMinor(readChecked(files))
  } catch {
    return false
  }
}

/**
 * Every reason the entries are refused or repaired that the files themselves show: what
 * decoding needs to start. checkGladdoc adds what only decoding finds.
 */
export function checkStructure(entries: GladdocFiles): GladdocIssue[] {
  const files = lfEntries(entries, isTextEntry)
  const issues: GladdocIssue[] = []
  const error = (code: GladdocIssue['code'], path: string, message: string, line?: number) =>
    issues.push({ code, path, message, severity: 'error', ...(line ? { line } : {}) })
  const mt = files.get('mimetype')
  if (!mt || dec(mt).trim() !== MIMETYPE)
    error('not-gladdoc', 'mimetype', `the mimetype entry is not ${MIMETYPE}`)
  for (const name of files.keys())
    if (!safePath(name)) error('zip', name, 'an entry name that leaves the document')
  // conflict markers first: they explain every other error in a merged file; only in the files
  // the reader reads (by the manifest when it parses, else its fixed entries), never in a note
  // beside the package
  let manifest: object = {}
  try {
    manifest = JSON.parse(dec(files.get('document.json') ?? new Uint8Array())) as object
  } catch {
    // a manifest a merge broke: its own markers are found below
  }
  const reads = readerReads(MIMETYPE, manifest && typeof manifest === 'object' ? manifest : {})
  for (const [name, line] of conflictLines(files, (n) => isTextEntry(n) && reads(n)))
    error('conflict', name, 'a git conflict marker: resolve the conflict, then check again', line)
  if (issues.some((i) => i.code === 'conflict')) return issues
  let doc: GladdocDocument | undefined
  try {
    doc = readChecked(files)
  } catch (e) {
    // a newer major is the one newer-file error of every format, never an issue of this one
    if (newerFormatOf(e)) throw e
    const g = e as GladdocError
    error(g.code ?? 'field', g.path ?? 'document.json', g.detail ?? g.message)
  }
  if (!doc) return issues
  if (isNewerMinor(doc))
    issues.push({
      code: 'newer-minor',
      path: 'document.json',
      message: newerMinorNotice(doc.minor!, { schema: GLADDOC_SCHEMA, minor: GLADDOC_MINOR }),
      severity: 'warning',
    })
  for (const m of doc.parts)
    if (m.file && !files.has(m.file))
      error('missing', 'document.json', `${m.part}: no entry ${m.file}`)
  const gdt = gdtFiles(files, doc)
  // the grammar, and block ids unique across the document
  const seen = new Map<string, string>()
  const walk = (bs: Blk[], f: string) => {
    for (const b of bs) {
      const at = seen.get(b.id)
      if (at && b.kind !== 'comment' && b.kind !== 'footnote' && b.kind !== 'endnote')
        issues.push({
          code: 'duplicate-id',
          path: f,
          line: b.line,
          severity: 'warning',
          message: `block id ${b.id} is also used in ${at} (given a new id on read)`,
        })
      else seen.set(b.id, f)
      if (b.content.length) linesToItems(b.content, { path: f, line: b.line })
      walk(b.kids, f)
    }
  }
  for (const f of gdt) {
    const v = files.get(f)
    if (!v) continue
    try {
      walk(parseBlocks(dec(v).split(/\r?\n/), f), f)
    } catch (e) {
      const g = e as GladdocError
      error(g.code, g.path ?? f, g.detail ?? g.message, g.line)
    }
  }
  // what the text refers to exists, as the decoder reads it (`referencesOf`): never a
  // sentence that only looks like a reference, never a file the reader does not read
  const reported = new Set<string>()
  for (const { path, from, line } of referencesOf(files, doc))
    if (!files.has(path) && !reported.has(from + path)) {
      reported.add(from + path)
      error('missing', from, `no entry ${path}`, line || undefined)
    }
  for (const name of badMedia(files)) error('media', name, `${name} does not match its contents`)
  return issues
}

/** Whether `name` is an entry the reader reads in the package whose `document.json` is `doc`
 * (the platform's one copy of the rule). */
const listedIn = (doc: GladdocDocument, name: string) => readerReads(MIMETYPE, doc)(name)

/**
 * The paths of a package's entries its `document.json` makes its own (docs/spec/gladdoc.md,
 * Ownership): the files a folder save may replace or remove. From the package's entries (the
 * manifest and the files it names, whose text names raw fragments and media): `mimetype`,
 * `document.json`, `rels.txt`, each part's file and the files of its folder, the verbatim
 * parts under `parts/` (the decoder copies each into the document; no list names them), the
 * raw fragments its blocks name and the media its text names. Null unless the mimetype is a
 * `.gladdoc`'s and its reader reads `document.json`: then none is.
 */
export function gladdocListedEntries(entries: GladdocFiles): Set<string> | null {
  const files = lfEntries(entries, isTextEntry)
  const mt = files.get('mimetype')
  let doc: GladdocDocument
  try {
    if (!mt || dec(mt).trim() !== MIMETYPE) return null
    doc = readChecked(files)
  } catch {
    return null
  }
  const owned = new Set(['mimetype', 'document.json'])
  for (const name of files.keys())
    if (
      name === 'rels.txt' ||
      name.startsWith('parts/') ||
      // only the fields the decoder reads: an xml part its file and entities, a text part its
      // file, a set part its folder
      doc.parts.some((m) =>
        m.kind === 'set'
          ? !!m.dir && name.startsWith(`${m.dir}/`) && name.endsWith('.gdt')
          : (m.kind === 'xml' || m.kind === 'text') &&
            (m.file === name ||
              (m.kind === 'xml' &&
                !!m.entities &&
                name.startsWith(`${m.entities}/`) &&
                name.endsWith('.xml'))),
      )
    )
      owned.add(name)
  // the raw fragments its blocks name and the media its relationships name, as the decoder
  // reads them (`referencesOf`)
  for (const { path } of referencesOf(files, doc)) if (files.has(path)) owned.add(path)
  return owned
}

/**
 * The entries the decoder never reads (a note someone put in the folder), as `unknown-entry`
 * warnings: a folder save keeps them in place, a ZIP save leaves them out (docs/format/gladdoc.md,
 * Validation). The decoder reads
 * `mimetype`, `document.json`, `rels.txt`, every `parts/` and `media/` entry, the raw
 * fragments and each part's entry or folder. Dot-files of the folder form are never entries.
 */
function unknownEntries(files: GladdocFiles, doc: GladdocDocument): GladdocIssue[] {
  return [...files.keys()]
    .filter((name) => !listedIn(doc, name))
    .map((name) => ({
      code: 'unknown-entry' as const,
      path: name,
      message: `${name} is not part of the document: GladOffice never reads it; a folder save keeps it in place, a ZIP save leaves it out`,
      severity: 'warning' as const,
    }))
}

/**
 * The issues of a .gladdoc: its structure, and then the decoding itself when the structure
 * is sound, so a file this finds no error in decodes to a package Word can open, and the
 * entries a save would leave out.
 */
export function checkGladdoc(files: GladdocFiles): GladdocIssue[] {
  const issues = checkStructure(files)
  if (issues.some((i) => i.severity === 'error')) return issues
  issues.push(...unknownEntries(files, readChecked(files)))
  try {
    decodeChecked(files, (found) => issues.push(...found))
  } catch (e) {
    if (!(e instanceof GladdocError)) throw e
    issues.push({
      code: e.code,
      path: e.path ?? 'document.json',
      message: e.detail,
      severity: 'error',
      ...(e.line ? { line: e.line } : {}),
    })
  }
  return issues
}

/** What a folder save asks the `.gladdoc` format (the shell's table, `setPackageFormats`):
 * what the previous package lists, and the first error the structural check finds in the
 * folder as the save leaves it; both from the text entries its reader reads, never a medium. */
export const gladdocFolderFormat = checkedFormat({
  mimetype: MIMETYPE,
  manifest: 'document.json',
  listedEntries: gladdocListedEntries,
  check: checkStructure,
  isText: isTextEntry,
  // a raw fragment is read only when a block names it: a stale one is never read nor scanned
  later: {
    test: /^raw\//,
    named: (entries) => {
      const files = lfEntries(entries, isTextEntry)
      return referencesOf(files, readChecked(files))
        .filter((ref) => ref.kind === 'raw')
        .map((ref) => ref.path)
    },
  },
})
