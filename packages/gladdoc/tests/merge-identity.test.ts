// SPDX-License-Identifier: Apache-2.0
// docs/spec/gladdoc.md, Merges: what a clean git merge of two branches leaves behind. Notes
// two branches add get their own ids, a reference whose note or comment a merge removed is
// named by the check, and commentsIds.xml follows its comments.
import { readdirSync, readFileSync } from 'node:fs'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { checkGladdoc, docxToGladdoc, gladdocToDocx, type GladdocFiles } from '../src/index'

const fixture = (name: string) =>
  new Uint8Array(readFileSync(new URL(`../../../fixtures/docs/${name}`, import.meta.url)))

/** the docx with its parts changed */
function edit(docx: Uint8Array, change: Record<string, (xml: string) => string>): Uint8Array {
  const z = unzipSync(docx)
  for (const [part, f] of Object.entries(change)) z[part] = strToU8(f(strFromU8(z[part]!)))
  return zipSync(z)
}

/** the docx with one more paragraph `text` (last, or `first`), ending in a footnote `note` */
const withNote = (docx: Uint8Array, text: string, note: string, id = 99, first = false) =>
  edit(docx, {
    'word/document.xml': (s) => {
      const p = `<w:p><w:r><w:t>${text}</w:t></w:r><w:r><w:rPr><w:rStyle w:val="FootnoteReference"/></w:rPr><w:footnoteReference w:id="${id}"/></w:r></w:p>`
      return first ? s.replace(/(<w:body>)/, `$1${p}`) : s.replace(/(<w:sectPr\b)/, `${p}$1`)
    },
    'word/footnotes.xml': (s) =>
      s.replace(
        '</w:footnotes>',
        `<w:footnote w:id="${id}"><w:p><w:r><w:footnoteRef/></w:r><w:r><w:t xml:space="preserve"> ${note}</w:t></w:r></w:p></w:footnote></w:footnotes>`,
      ),
  })

const notes = (f: GladdocFiles) => [...f.keys()].filter((k) => k.startsWith('footnotes/')).sort()
const added = (f: GladdocFiles, base: GladdocFiles) => notes(f).filter((k) => !base.has(k))
const text = (b: Uint8Array | undefined) => strFromU8(b ?? new Uint8Array())

describe('note identities', () => {
  const base = docxToGladdoc(fixture('12-footnotes-endnotes.docx'))
  const opened = gladdocToDocx(base)

  it('two branches that each add an identical note add two notes', () => {
    const a = docxToGladdoc(withNote(opened, 'First claim.', 'Ibid.'), { previous: base })
    const b = docxToGladdoc(withNote(opened, 'Second claim.', 'Ibid.'), { previous: base })
    expect(added(a, base)).toHaveLength(1)
    expect(added(b, base)).toHaveLength(1)
    expect(added(a, base)).not.toEqual(added(b, base))
  })

  it('a note whose text is edited keeps its id', () => {
    const one = docxToGladdoc(withNote(opened, 'Claim.', 'Original note.'), { previous: base })
    const edited = docxToGladdoc(withNote(opened, 'Claim.', 'Edited note.'), { previous: one })
    expect(notes(edited)).toEqual(notes(one))
    expect(text(edited.get(added(one, base)[0]!))).toContain('Edited note.')
  })

  it('a note deleted and another added elsewhere do not share an id', () => {
    const one = docxToGladdoc(withNote(opened, 'Claim.', 'Original note.'), { previous: base })
    const gone = added(one, base)[0]!
    const other = docxToGladdoc(withNote(opened, 'Lead.', 'Another note.', 97, true), {
      previous: one,
    })
    expect(other.has(gone)).toBe(false)
    expect(added(other, base)).toHaveLength(1)
  })

  it('a saved note keeps its id on the next save, and two importers still agree', () => {
    const a = docxToGladdoc(withNote(withNote(opened, 'One.', 'Ibid.', 98), 'Two.', 'Ibid.'), {
      previous: base,
    })
    expect(added(a, base)).toHaveLength(2)
    expect(docxToGladdoc(gladdocToDocx(a), { previous: a })).toEqual(a)
    // without a previous version the ids come from the text, as before
    const fresh = withNote(opened, 'One.', 'Ibid.')
    expect(notes(docxToGladdoc(fresh))).toEqual(notes(docxToGladdoc(fresh)))
  })
})

describe('note identities in every fixture', () => {
  it('a save over the previous version keeps every note file', () => {
    const dir = new URL('../../../fixtures/docs/', import.meta.url)
    for (const name of readdirSync(dir).filter((n) => n.endsWith('.docx'))) {
      const first = docxToGladdoc(fixture(name))
      const second = docxToGladdoc(gladdocToDocx(first), { previous: first })
      const kept = (f: GladdocFiles) => [...f.keys()].filter((k) => /^(foot|end)notes\//.test(k))
      expect(kept(second), name).toEqual(kept(first))
    }
  })
})

describe('references a merge left without their container', () => {
  it('a footnote reference whose note is gone is a warning with its line', () => {
    const files = new Map(docxToGladdoc(fixture('12-footnotes-endnotes.docx')))
    // a note, not a separator (those keep their integer as xid)
    const gone = notes(files).find((k) => !/ xid=/.test(text(files.get(k))))!
    files.delete(gone)
    const id = gone.slice('footnotes/'.length, -'.gdt'.length)
    const issues = checkGladdoc(files)
    expect(issues.filter((i) => i.severity === 'error')).toEqual([])
    const lines = text(files.get('text/document.gdt')).split('\n')
    expect(issues).toContainEqual(
      expect.objectContaining({
        code: 'dangling-ref',
        severity: 'warning',
        path: 'text/document.gdt',
        line: lines.findIndex((l) => l.includes(id)) + 1,
      }),
    )
  })

  it("the warning's line is the reference's, not an earlier line that mentions the id", () => {
    const files = new Map(docxToGladdoc(fixture('12-footnotes-endnotes.docx')))
    const gone = notes(files).find((k) => !/ xid=/.test(text(files.get(k))))!
    files.delete(gone)
    const id = gone.slice('footnotes/'.length, -'.gdt'.length)
    const lines = text(files.get('text/document.gdt')).split('\n')
    lines.splice(lines.indexOf('#body') + 1, 0, `0badc0de p | see note ${id}`)
    files.set('text/document.gdt', strToU8(lines.join('\n')))
    expect(checkGladdoc(files)).toContainEqual(
      expect.objectContaining({
        code: 'dangling-ref',
        path: 'text/document.gdt',
        line: lines.findIndex((l) => l.includes(`⟦fn:${id}⟧`)) + 1,
      }),
    )
  })

  it('a comment range whose comment is gone is a warning', () => {
    const files = new Map(docxToGladdoc(fixture('13-comments.docx')))
    const gone = [...files.keys()].find((k) => k.startsWith('comments/'))!
    files.delete(gone)
    const id = gone.slice('comments/'.length, -'.gdt'.length)
    const issues = checkGladdoc(files)
    expect(issues.filter((i) => i.severity === 'error')).toEqual([])
    expect(issues).toContainEqual(
      expect.objectContaining({
        code: 'dangling-ref',
        severity: 'warning',
        message: expect.stringContaining(id),
      }),
    )
    // an intact document has none
    const intact = checkGladdoc(docxToGladdoc(fixture('13-comments.docx')))
    expect(intact.filter((i) => i.code === 'dangling-ref')).toEqual([])
  })
})

describe('the true time of a comment', () => {
  const MS = 'http://schemas.microsoft.com/office'
  const PARTS = ['commentsIds', 'commentsExtensible']
  /** each comment of the fixture with a time, as Docs writes it; `durable` is Word's way */
  function withTimes(durable = (para: string) => para): Uint8Array {
    const z = unzipSync(
      edit(fixture('13-comments.docx'), {
        'word/_rels/document.xml.rels': (s) =>
          s.replace(
            '</Relationships>',
            `<Relationship Id="rId20" Type="${MS}/2016/09/relationships/commentsIds" Target="commentsIds.xml"/>` +
              `<Relationship Id="rId21" Type="${MS}/2018/08/relationships/commentsExtensible" Target="commentsExtensible.xml"/></Relationships>`,
          ),
        '[Content_Types].xml': (s) =>
          s.replace(
            '</Types>',
            PARTS.map(
              (n) =>
                `<Override PartName="/word/${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${n}+xml"/>`,
            ).join('') + '</Types>',
          ),
      }),
    )
    const paras = [1, 2, 3, 4, 5].map((n) => `0000000${n}`)
    z['word/commentsIds.xml'] = strToU8(
      `<w16cid:commentsIds xmlns:w16cid="${MS}/word/2016/wordml/cid">${paras.map((id) => `<w16cid:commentId w16cid:paraId="${id}" w16cid:durableId="${durable(id)}"/>`).join('')}</w16cid:commentsIds>`,
    )
    z['word/commentsExtensible.xml'] = strToU8(
      `<w16cex:commentsExtensible xmlns:w16cex="${MS}/word/2018/wordml/cex">${paras.map((id) => `<w16cex:commentExtensible w16cex:durableId="${durable(id)}" w16cex:dateUtc="2026-12-24T01:00:0${id.at(-1)}Z"/>`).join('')}</w16cex:commentsExtensible>`,
    )
    return zipSync(z)
  }
  /** the author of each comment -> its time */
  function times(docx: Uint8Array) {
    const part = (n: string) => strFromU8(unzipSync(docx)[`word/${n}.xml`] ?? new Uint8Array())
    const pairs = (xml: string, tag: RegExp) =>
      new Map([...xml.matchAll(tag)].map((m) => [m[1]!, m[2]!]))
    const ids = pairs(part('commentsIds'), /paraId="([^"]*)" w16cid:durableId="([^"]*)"/g)
    const utc = pairs(part('commentsExtensible'), /durableId="([^"]*)" w16cex:dateUtc="([^"]*)"/g)
    return [
      ...part('comments').matchAll(/<w:comment\b[^>]*w:author="([^"]*)"[^>]*>(.*?)<\/w:comment>/gs),
    ].map((m) => {
      const id = [...m[2]!.matchAll(/w14:paraId="([^"]*)"/g)].at(-1)![1]!
      return [m[1], utc.get(ids.get(id.toUpperCase()) ?? '')]
    })
  }

  it('stands on the comment, in no part that two branches would both add', () => {
    const docx = withTimes()
    const files = docxToGladdoc(docx)
    const all = [...files].map(([name, bytes]) => `${name}\n${text(bytes)}`).join('\n')
    expect(all).not.toMatch(/commentsIds|commentsExtensible/)
    expect(all.match(/ w16du:dateUtc=/g)).toHaveLength(5)
    const back = gladdocToDocx(files)
    expect(times(back).map(([, time]) => time)).not.toContain(undefined)
    expect(times(back).sort()).toEqual(times(docx).sort())
    const { 'word/_rels/document.xml.rels': rels, '[Content_Types].xml': types } = unzipSync(back)
    for (const n of PARTS) {
      expect(text(rels).split(`relationships/${n}" Target="${n}.xml"`)).toHaveLength(2)
      expect(text(types).split(`PartName="/word/${n}.xml"`)).toHaveLength(2)
    }
    expect(docxToGladdoc(back, { previous: files })).toEqual(files)
  })

  it('is passed over by a Word that does not know it, when an older reader leaves it there', () => {
    const { parts } = JSON.parse(text(docxToGladdoc(withTimes()).get('document.json')))
    const root = parts.find((part: { dir?: string }) => part.dir === 'comments').root
    const attrs = new Map<string, string>(root.attrs)
    expect(attrs.get('xmlns:w16du')).toBe(`${MS}/word/2023/wordml/word16du`)
    expect(attrs.get('mc:Ignorable')!.split(' ')).toContain('w16du')
  })

  it.each([
    ['without the ids', 'commentsIds', () => null],
    ['without the times', 'commentsExtensible', () => null],
    [
      'with a time of no comment',
      'comments',
      (xml: string) => xml.replaceAll('00000001', '000000F1'),
    ],
  ])('a file %s keeps the parts it has', (_name, name, change) => {
    const z = unzipSync(withTimes())
    const changed = change(strFromU8(z[`word/${name}.xml`]!))
    if (changed) z[`word/${name}.xml`] = strToU8(changed)
    else delete z[`word/${name}.xml`]
    const files = docxToGladdoc(zipSync(z))
    const back = unzipSync(gladdocToDocx(files))
    for (const n of PARTS) expect(Boolean(back[`word/${n}.xml`])).toBe(Boolean(z[`word/${n}.xml`]))
    expect(docxToGladdoc(zipSync(back), { previous: files })).toEqual(files)
  })

  it("stays in Word's two parts, with the durable ids Word gave the comments", () => {
    const docx = withTimes((para) => `5${para.slice(1)}`)
    const files = docxToGladdoc(docx)
    expect([...files.keys()]).toContain('parts/word/commentsIds.xml')
    const back = gladdocToDocx(files)
    expect(times(back).sort()).toEqual(times(docx).sort())
    expect(text(unzipSync(back)['word/commentsIds.xml'])).toContain('durableId="50000001"')
  })
})

describe('commentsIds.xml', () => {
  const W16CID = 'http://schemas.microsoft.com/office/word/2016/wordml/cid'
  const docx = edit(fixture('13-comments.docx'), {
    'word/_rels/document.xml.rels': (s) =>
      s.replace(
        '</Relationships>',
        '<Relationship Id="rId20" Type="http://schemas.microsoft.com/office/2016/09/relationships/commentsIds" Target="commentsIds.xml"/></Relationships>',
      ),
    '[Content_Types].xml': (s) =>
      s.replace(
        '</Types>',
        '<Override PartName="/word/commentsIds.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.commentsIds+xml"/></Types>',
      ),
  })
  const z = unzipSync(docx)
  z['word/commentsIds.xml'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w16cid:commentsIds xmlns:w16cid="${W16CID}">` +
      [1, 2, 3, 4, 5]
        .map(
          (n) => `<w16cid:commentId w16cid:paraId="0000000${n}" w16cid:durableId="1000000${n}"/>`,
        )
        .join('') +
      '</w16cid:commentsIds>',
  )
  const withIds = zipSync(z)

  /** durableId -> the author of the comment whose last paragraph it names */
  function durableAuthors(d: Uint8Array): Map<string, string> {
    const parts = unzipSync(d)
    const byPara = new Map<string, string>()
    for (const m of strFromU8(parts['word/comments.xml']!).matchAll(
      /<w:comment\b[^>]*w:author="([^"]*)"[^>]*>(.*?)<\/w:comment>/gs,
    )) {
      const ids = [...m[2]!.matchAll(/w14:paraId="([^"]*)"/g)]
      byPara.set(ids.at(-1)![1]!.toUpperCase(), m[1]!)
    }
    const out = new Map<string, string>()
    for (const m of strFromU8(parts['word/commentsIds.xml']!).matchAll(
      /w16cid:paraId="([^"]*)" w16cid:durableId="([^"]*)"/g,
    ))
      out.set(m[2]!, byPara.get(m[1]!.toUpperCase()) ?? '(none)')
    return out
  }

  it('names each comment by its last paragraph after a round trip and a save', () => {
    const before = durableAuthors(withIds)
    expect([...before.values()]).not.toContain('(none)')
    const files = docxToGladdoc(withIds)
    expect(durableAuthors(gladdocToDocx(files))).toEqual(before)
    const again = docxToGladdoc(gladdocToDocx(files), { previous: files })
    expect(again).toEqual(files)
    expect(durableAuthors(gladdocToDocx(again))).toEqual(before)
  })
})
