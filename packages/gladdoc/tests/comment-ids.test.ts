// SPDX-License-Identifier: Apache-2.0
// docs/spec/gladdoc.md, No document-global counters: a comment keeps its integer id through a
// round trip when no other comment has it (agents name comments by id).
import { readFileSync } from 'node:fs'
import { strFromU8, strToU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { docxToGladdoc, gladdocToDocx } from '../src/index'

const bytes = new Uint8Array(
  readFileSync(new URL('../../../fixtures/docs/13-comments.docx', import.meta.url)),
)

/** each comment's author and date, by its w:id; and the ids the body refers to */
function commentsOf(docx: Uint8Array) {
  const files = unzipSync(docx)
  const xml = strFromU8(files['word/comments.xml']!)
  const byId = new Map<string, string>()
  for (const m of xml.matchAll(/<w:comment\b[^>]*>/g)) {
    const tag = m[0]
    byId.set(/w:id="([^"]*)"/.exec(tag)![1]!, /w:date="([^"]*)"/.exec(tag)![1]!)
  }
  const refs = [
    ...strFromU8(files['word/document.xml']!).matchAll(/<w:commentReference w:id="([^"]*)"/g),
  ].map((m) => m[1]!)
  return { byId, refs, xml }
}

describe('comment ids', () => {
  it('a round trip keeps comment ids that are unique', () => {
    const before = commentsOf(bytes)
    const after = commentsOf(gladdocToDocx(docxToGladdoc(bytes)))
    // comment 1 is a reply with no reference: reference order alone would renumber it
    expect([...after.byId]).toEqual([...before.byId])
    expect(after.refs).toEqual(before.refs)
    expect(after.xml).not.toContain('xid')
  })

  it('comments sharing an id get new ones', () => {
    const files = docxToGladdoc(bytes)
    // two comment files claim the same integer, as after a merge
    for (const [name, data] of files)
      if (name.startsWith('comments/'))
        files.set(name, strToU8(strFromU8(data).replace(/ xid=\d+/, ' xid=3')))
    const after = commentsOf(gladdocToDocx(files))
    const ids = [...after.byId.keys()]
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.sort()).toEqual(['0', '1', '2', '3', '4'])
    expect(after.refs.every((r) => after.byId.has(r))).toBe(true)
  })
})
