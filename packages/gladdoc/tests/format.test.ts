// SPDX-License-Identifier: Apache-2.0
// docs/spec/gladdoc.md, Acceptance: edits, the two forms, and what a reader refuses.
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { compareDocx } from './compare'
import {
  GLADDOC_MIMETYPE,
  GLADDOC_MINOR,
  GladdocError,
  checkGladdoc,
  docxToGladdoc,
  gladdocToDocx,
  hasNewerMinor,
  isGladdocZip,
  packGladdoc,
  unpackGladdoc,
  type GladdocFiles,
} from '../src/index'

const fixture = (name: string) =>
  new Uint8Array(readFileSync(new URL(`../../../fixtures/docs/${name}`, import.meta.url)))
const text = (files: GladdocFiles, name: string) => strFromU8(files.get(name)!)
const withText = (files: GladdocFiles, name: string, edit: (s: string) => string): GladdocFiles =>
  new Map([...files, [name, strToU8(edit(text(files, name)))]])

/** edit a docx's document.xml as an editor would: the edited paragraph loses its w14:paraId */
function editDocx(docx: Uint8Array, from: string, to: string): Uint8Array {
  const entries = unzipSync(docx)
  const xml = strFromU8(entries['word/document.xml']!)
  // the word as the start of a text element
  const at = xml.search(new RegExp(`<w:t(?: [^>]*)?>${from}`))
  expect(at).toBeGreaterThan(0)
  const p = Math.max(xml.lastIndexOf('<w:p ', at), xml.lastIndexOf('<w:p>', at))
  const head = xml.slice(p, xml.indexOf('>', p)).replace(/ w14:paraId="[^"]*"/, '')
  const t = xml.indexOf('>', at) + 1
  const edited =
    xml.slice(0, p) + head + xml.slice(xml.indexOf('>', p), t) + to + xml.slice(t + from.length)
  return zipSync({ ...entries, 'word/document.xml': strToU8(edited) })
}

function changedLines(a: string, b: string): { removed: string[]; added: string[] } {
  const A = a.split('\n')
  const B = b.split('\n')
  return { removed: A.filter((l) => !B.includes(l)), added: B.filter((l) => !A.includes(l)) }
}

function expectRefused(files: GladdocFiles, code: string, path: string, line?: number) {
  const issue = checkGladdoc(files).find((i) => i.severity === 'error')
  expect(issue).toMatchObject({ code, path, ...(line ? { line } : {}) })
  let error: unknown
  try {
    gladdocToDocx(files)
  } catch (e) {
    error = e
  }
  expect(error).toBeInstanceOf(GladdocError)
  expect(error).toMatchObject({ code, path })
  return issue!
}

describe('edits', () => {
  it('a one-word edit changes one line and no ids', () => {
    const base = fixture('27-long-document.docx')
    const before = docxToGladdoc(base)
    const doc = text(before, 'text/document.gdt')
    const word = /\| ([A-Z][a-z]{5,}) [a-z]/.exec(
      doc
        .split('\n')
        .filter((l) => l.includes(' p '))
        .slice(40)
        .join('\n'),
    )![1]!
    const after = docxToGladdoc(editDocx(base, word, word + 'X'), { previous: before })
    for (const [name, data] of after)
      if (name !== 'text/document.gdt')
        expect([name, strFromU8(data)]).toEqual([
          name,
          strFromU8(before.get(name) ?? new Uint8Array()),
        ])
    expect([...after.keys()].sort()).toEqual([...before.keys()].sort())
    const { removed, added } = changedLines(doc, text(after, 'text/document.gdt'))
    expect(removed).toHaveLength(1)
    expect(added).toHaveLength(1)
    expect(added[0]).toContain(word + 'X')
    const ids = (s: string) =>
      s
        .split('\n')
        .map((l) => /^\s*([0-9a-f]{8}) /.exec(l)?.[1])
        .filter(Boolean)
    expect(ids(text(after, 'text/document.gdt'))).toEqual(ids(doc))
  })

  it('an edited paragraph without its w14:paraId keeps its id, also when the edit is small', () => {
    const base = fixture('02-lists.docx')
    const before = docxToGladdoc(base)
    const after = docxToGladdoc(
      editDocx(base, 'Fire extinguishers in date', 'Fire extinguishers in-date'),
      { previous: before },
    )
    const { removed, added } = changedLines(
      text(before, 'text/document.gdt'),
      text(after, 'text/document.gdt'),
    )
    expect([removed.length, added.length]).toEqual([1, 1])
    expect(added[0]!.slice(0, 8)).toBe(removed[0]!.slice(0, 8))
  })

  it('two instances of one list keep their symbols when an editor renumbers them', () => {
    const base = fixture('02-lists.docx')
    const before = docxToGladdoc(base)
    // numIds 3 and 4 share a definition: swap them everywhere, as a save that renumbers does
    const entries = unzipSync(base)
    const swap = (name: string, re: RegExp) => {
      entries[name] = strToU8(
        strFromU8(entries[name]!).replace(
          re,
          (m, a: string, v: string) => a + (v === '3' ? '4' : '3'),
        ),
      )
    }
    swap('word/numbering.xml', /(<w:num w:numId=")([34])(?=")/g)
    swap('word/document.xml', /(<w:numId w:val=")([34])(?=")/g)
    const after = docxToGladdoc(zipSync(entries), { previous: before })
    for (const [name, data] of after)
      expect([name, strFromU8(data)]).toEqual([name, strFromU8(before.get(name)!)])
  })

  it('a long paragraph is one sentence per line, and joins back to the same text', () => {
    const files = docxToGladdoc(fixture('27-long-document.docx'))
    const lines = text(files, 'text/document.gdt').split('\n')
    expect(lines.filter((l) => /^\s*\| /.test(l)).length).toBeGreaterThan(50)
    const nowrap = docxToGladdoc(fixture('27-long-document.docx'), { wrap: false })
    expect(
      text(nowrap, 'text/document.gdt')
        .split('\n')
        .some((l) => /^\s*\| /.test(l)),
    ).toBe(false)
    expect(Buffer.from(gladdocToDocx(nowrap)).equals(Buffer.from(gladdocToDocx(files)))).toBe(true)
  })
})

describe('the two forms', () => {
  it('the ZIP and the folder form hold the same entries', () => {
    const files = docxToGladdoc(fixture('06-images-inline.docx'), { name: 'Pictures' })
    const zip = packGladdoc(files)
    expect(isGladdocZip(zip)).toBe(true)
    expect(isGladdocZip(fixture('06-images-inline.docx'))).toBe(false)
    // the folder: every entry a file, mimetype included
    const dir = mkdtempSync(join(tmpdir(), 'gladdoc-'))
    try {
      for (const [name, data] of files) {
        mkdirSync(dirname(join(dir, name)), { recursive: true })
        writeFileSync(join(dir, name), data)
      }
      const walk = (d: string): string[] =>
        readdirSync(d).flatMap((f) =>
          statSync(join(d, f)).isDirectory()
            ? walk(join(d, f))
            : [relative(dir, join(d, f)).split('\\').join('/')],
        )
      const folder: GladdocFiles = new Map(
        walk(dir).map((f) => [f, new Uint8Array(readFileSync(join(dir, f)))]),
      )
      const unzipped = unpackGladdoc(zip)
      expect([...folder.keys()].sort()).toEqual([...unzipped.keys()].sort())
      for (const [name, data] of unzipped)
        expect(Buffer.from(folder.get(name)!).equals(Buffer.from(data))).toBe(true)
      expect(Buffer.from(gladdocToDocx(folder)).equals(Buffer.from(gladdocToDocx(unzipped)))).toBe(
        true,
      )
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('the ZIP has the stored mimetype first, sorted entries, stored pictures and no kind entry', () => {
    const zip = packGladdoc(docxToGladdoc(fixture('06-images-inline.docx')))
    const names: [string, number][] = []
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength)
    for (let at = 0; view.getUint32(at, true) === 0x04034b50;) {
      const size = view.getUint32(at + 18, true)
      const n = view.getUint16(at + 26, true)
      names.push([strFromU8(zip.subarray(at + 30, at + 30 + n)), view.getUint16(at + 8, true)])
      at += 30 + n + view.getUint16(at + 28, true) + size
    }
    expect(names[0]).toEqual(['mimetype', 0])
    expect(strFromU8(unpackGladdoc(zip).get('mimetype')!)).toBe(GLADDOC_MIMETYPE)
    const rest = names.slice(1).map(([n]) => n)
    expect(rest).toEqual([...rest].sort())
    expect(rest).not.toContain('kind')
    for (const [n, method] of names) if (/^media\/.*\.(png|jpe?g)$/.test(n)) expect(method).toBe(0)
  })

  it('a ZIP that is not a .gladdoc is refused', () => {
    expect(() => unpackGladdoc(zipSync({ 'document.json': strToU8('{}') }))).toThrowError(
      GladdocError,
    )
    expect(() => docxToGladdoc(strToU8('not a zip'))).toThrowError(/docx|ZIP/)
  })
})

describe('line ends', () => {
  it('a package whose text entries have CRLF line ends decodes to the same docx and checks clean', () => {
    for (const name of ['02-lists.docx', '13-comments.docx', '06-images-inline.docx']) {
      const lf = docxToGladdoc(fixture(name))
      const crlf: GladdocFiles = new Map(
        [...lf].map(([k, v]) => [
          k,
          /\.(gdt|json|xml|txt|rels)$|^mimetype$/.test(k)
            ? strToU8(strFromU8(v).replace(/\n/g, '\r\n'))
            : v,
        ]),
      )
      expect(checkGladdoc(crlf), name).toEqual([])
      expect(gladdocToDocx(crlf), name).toEqual(gladdocToDocx(lf))
      // a save over them carries the ids and writes LF again
      const again = docxToGladdoc(gladdocToDocx(crlf), { previous: crlf })
      const texts = (f: GladdocFiles) =>
        Object.fromEntries([...f].map(([k, v]) => [k, strFromU8(v)]))
      expect(texts(again), name).toEqual(texts(lf))
    }
  })

  it('a conflict marker is found whatever the line ends', () => {
    const lf = docxToGladdoc(fixture('13-comments.docx'))
    const lines = text(lf, 'text/document.gdt').split('\n')
    lines.splice(5, 0, '<<<<<<< HEAD', lines[5]!, '=======', lines[5]!, '>>>>>>> other')
    const crlf = withText(lf, 'text/document.gdt', () => lines.join('\r\n'))
    expect(checkGladdoc(crlf).map((i) => [i.code, i.line])).toEqual([
      ['conflict', 6],
      ['conflict', 8],
      ['conflict', 10],
    ])
  })
})

describe('refusals', () => {
  const files = docxToGladdoc(fixture('13-comments.docx'))

  it('an unknown field in document.json is refused with its path', () => {
    const bad = withText(files, 'document.json', (s) =>
      s.replace('"format": "gladdoc",', '"format": "gladdoc",\n  "colour": "red",'),
    )
    expect(expectRefused(bad, 'field', 'document.json').message).toContain('"colour"')
    const deep = withText(files, 'document.json', (s) =>
      s.replace('"kind": "text",', '"kind": "text",\n      "shade": 1,'),
    )
    expect(expectRefused(deep, 'field', 'document.json').message).toMatch(/parts\[\d+\]\.shade/)
  })

  it('a newer schema is refused', () => {
    const bad = withText(files, 'document.json', (s) => s.replace('"schema": 1', '"schema": 2'))
    // the one newer-file error of every format, which the shell words (docs/format/README.md)
    const error = { code: 'newer_format', format: 'gladdoc', fileSchema: 2, appSchema: 1 }
    expect(() => gladdocToDocx(bad)).toThrow(expect.objectContaining(error))
    expect(() => checkGladdoc(bad)).toThrow(expect.objectContaining(error))
  })

  it('an entry that is not part of the document is warned about: a save leaves it out', () => {
    expect(checkGladdoc(files)).toEqual([])
    const noted = new Map(files).set('notes.txt', strToU8('to do'))
    noted.set('text/draft.gdt', strToU8('#gdt 1\n'))
    expect(checkGladdoc(noted)).toEqual([
      expect.objectContaining({ code: 'unknown-entry', path: 'notes.txt', severity: 'warning' }),
      expect.objectContaining({ code: 'unknown-entry', path: 'text/draft.gdt' }),
    ])
    const saved = docxToGladdoc(gladdocToDocx(noted), { previous: noted })
    expect(saved.has('notes.txt') || saved.has('text/draft.gdt')).toBe(false)
  })

  it("a minor newer than the reader's opens with unknown fields ignored, read-only", () => {
    expect(GLADDOC_MINOR).toBe(1)
    // the fixture has a title: minor 1, the one that added info
    expect(JSON.parse(text(files, 'document.json')).minor).toBe(1)
    expect(hasNewerMinor(files)).toBe(false)
    const newer = withText(files, 'document.json', (s) =>
      s
        .replace('"minor": 1,', '"minor": 2,\n  "colour": "red",')
        .replace('"kind": "text",', '"kind": "text",\n      "shade": 1,'),
    )
    expect(hasNewerMinor(newer)).toBe(true)
    // no error: the unknown fields are ignored; a warning says the file is read-only
    const issues = checkGladdoc(newer)
    expect(issues.filter((i) => i.severity === 'error')).toEqual([])
    expect(issues).toEqual([
      expect.objectContaining({
        code: 'newer-minor',
        severity: 'warning',
        path: 'document.json',
        message: expect.stringContaining('made by a newer GladOffice'),
      }),
    ])
    // it decodes to the document the fields it knows say, and a copy is written at minor 1
    expect(compareDocx(gladdocToDocx(newer), gladdocToDocx(files)).diffs).toEqual([])
    const copy = docxToGladdoc(gladdocToDocx(newer), { previous: newer })
    expect(JSON.parse(text(copy, 'document.json'))).toMatchObject({ schema: 1, minor: 1 })
    expect(text(copy, 'document.json')).not.toContain('colour')
    expect(hasNewerMinor(copy)).toBe(false)
  })

  it("an unknown field at the reader's own minor stays an error, and a newer schema is refused", () => {
    // minor 1 is this reader's minor; a file with no minor is minor 0, lower
    const bare = withText(files, 'document.json', (s) => s.replace('  "minor": 1,\n', ''))
    expect(hasNewerMinor(bare)).toBe(false)
    const bad = withText(bare, 'document.json', (s) =>
      s.replace('"format": "gladdoc",', '"format": "gladdoc",\n  "colour": "red",'),
    )
    expectRefused(bad, 'field', 'document.json')
    const major = withText(files, 'document.json', (s) =>
      s.replace('"schema": 1,\n  "minor": 1', '"schema": 2,\n  "minor": 1'),
    )
    expect(() => gladdocToDocx(major)).toThrow(/^This document was made with a newer GladOffice/)
    const odd = withText(files, 'document.json', (s) => s.replace('"minor": 1', '"minor": -1'))
    expect(expectRefused(odd, 'field', 'document.json').message).toContain('minor')
  })

  it('a file with conflict markers is refused with the file and line', () => {
    const bad = withText(files, 'text/document.gdt', (s) => {
      const l = s.split('\n')
      l.splice(
        5,
        0,
        '<<<<<<< HEAD',
        l[5]!,
        '=======',
        l[5]!.replace(/\| /, '| Changed '),
        '>>>>>>> other',
      )
      return l.join('\n')
    })
    expect(expectRefused(bad, 'conflict', 'text/document.gdt', 6).message).toContain('conflict')
  })

  it('an unknown attribute, run key or atom is refused with the file and line', () => {
    const line = (s: string) => s.split('\n').findIndex((l) => / p .*\| /.test(l))
    const at = line(text(files, 'text/document.gdt'))
    const edit = (f: (l: string) => string) =>
      withText(files, 'text/document.gdt', (s) =>
        s
          .split('\n')
          .map((l, i) => (i === at ? f(l) : l))
          .join('\n'),
      )
    expect(
      expectRefused(
        edit((l) => l.replace(' p ', ' p glow=1 ')),
        'syntax',
        'text/document.gdt',
        at + 1,
      ).message,
    ).toContain('glow')
    expect(
      expectRefused(
        edit((l) => l + '{glow=1}x'),
        'syntax',
        'text/document.gdt',
        at + 1,
      ).message,
    ).toContain('glow')
    expect(
      expectRefused(
        edit((l) => l + '⟦zz:1⟧'),
        'syntax',
        'text/document.gdt',
        at + 1,
      ).message,
    ).toContain('zz')
  })

  it('a missing raw entry and a changed picture are refused', () => {
    const raw =
      'raw/' + /(?:⟦x:| x=)([0-9a-f]{16})/.exec(text(files, 'text/document.gdt'))![1] + '.xml'
    const noRaw = new Map(files)
    noRaw.delete(raw)
    expect(expectRefused(noRaw, 'missing', 'text/document.gdt').message).toContain(raw)
    const pics = docxToGladdoc(fixture('06-images-inline.docx'))
    const media = [...pics.keys()].find((k) => k.startsWith('media/'))!
    const swapped = new Map([...pics, [media, new Uint8Array([1, 2, 3])]])
    expectRefused(swapped, 'media', media)
  })

  it('a block id used twice after a merge is a warning, and the reader gives it a new id', () => {
    const doc = text(files, 'text/document.gdt').split('\n')
    const blocks = doc.filter((l) => /^[0-9a-f]{8} p /.test(l))
    const dup = withText(files, 'text/document.gdt', (s) =>
      s.replace(blocks[1]!.slice(0, 8), blocks[0]!.slice(0, 8)),
    )
    const issues = checkGladdoc(dup)
    expect(issues.filter((i) => i.severity === 'error')).toEqual([])
    expect(issues.some((i) => i.code === 'duplicate-id')).toBe(true)
    const paraIds = strFromU8(unzipSync(gladdocToDocx(dup))['word/document.xml']!).match(
      /w14:paraId="[^"]+"/g,
    )!
    expect(new Set(paraIds).size).toBe(paraIds.length)
  })
})
