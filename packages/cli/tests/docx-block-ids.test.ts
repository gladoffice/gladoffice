// SPDX-License-Identifier: Apache-2.0
// docs/spec/agent-editors.md, Docs block ids: docs read lists each block's w14:paraId, ops target
// it, and a save gives every paragraph without one an id.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { run, tempDir } from './helpers'

const ID = /^[0-9A-F]{8}$/

function documentXml(path: string): string {
  return strFromU8(unzipSync(readFileSync(path))['word/document.xml']!)
}

/** gives the body's paragraphs the ids in order (the first paragraph of a table too) */
function setParaIds(path: string, ids: string[]): void {
  const files = unzipSync(readFileSync(path))
  let n = 0
  const xml = strFromU8(files['word/document.xml']!)
    .replace(/ w14:paraId="[^"]*"/g, '')
    .replace(/<w:p(?=[\s>/])/g, (tag) => (n < ids.length ? `${tag} w14:paraId="${ids[n++]}"` : tag))
    .replace(
      /<w:document\b(?![^>]*xmlns:w14)/,
      '<w:document xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml"',
    )
  files['word/document.xml'] = strToU8(xml)
  writeFileSync(path, zipSync(files))
}

async function docFrom(md: string): Promise<string> {
  const dir = tempDir()
  const src = join(dir, 'doc.md')
  writeFileSync(src, md)
  const out = join(dir, 'doc.docx')
  expect((await run(['convert', src, '--to', 'docx', '--out', out])).code).toBe(0)
  return out
}

interface Item {
  index: number
  id?: string
  type: string
  text: string
}

async function read(path: string): Promise<Item[]> {
  const r = await run(['docs', 'read', path, '--json'])
  expect(r.code, r.stdout + r.stderr).toBe(0)
  return r.json().detail.items as Item[]
}

async function apply(path: string, ops: unknown[]) {
  const file = join(tempDir(), 'ops.json')
  writeFileSync(file, JSON.stringify(ops))
  return run(['docs', 'apply', path, '--ops', file, '--json'])
}

describe('docs block ids', () => {
  it("docs read lists each block's w14:paraId as its id", async () => {
    const path = await docFrom(
      '# Report\n\nIntro text.\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\nAfter.\n',
    )
    setParaIds(path, [
      '1A2B3C4D',
      '2B3C4D5E',
      '3C4D5E6F',
      '4D5E6F70',
      '5E6F7081',
      '6F708192',
      '708192A3',
    ])
    const items = await read(path)
    expect(items.slice(0, 3).map((i) => [i.type, i.id])).toEqual([
      ['heading', '1A2B3C4D'],
      ['paragraph', '2B3C4D5E'],
      // a table is named by its first paragraph
      ['table', '3C4D5E6F'],
    ])
    expect(items[3]).toMatchObject({ type: 'paragraph', text: 'After.', id: '708192A3' })
  })

  it('an op targets a block by id after earlier ops moved its index', async () => {
    const path = await docFrom('# Report\n\nIntro text.\n\n## Findings\n\nAll good.\n')
    const before = await read(path)
    const findings = before.find((i) => i.text === 'All good.')!
    expect(findings.id).toMatch(ID)
    const r = await apply(path, [
      { op: 'insertContent', afterBlockIndex: -1, html: '<p>New first.</p><p>New second.</p>' },
      {
        op: 'findReplace',
        find: 'good',
        replace: 'fine',
        target: { id: findings.id!.toLowerCase() },
      },
    ])
    expect(r.code, r.stdout).toBe(0)
    const after = await read(path)
    const moved = after.find((i) => i.id === findings.id)!
    expect(moved).toMatchObject({ text: 'All fine.', index: findings.index + 2 })
    // the ids of the blocks that were there are unchanged
    for (const item of before)
      expect(after.find((i) => i.text === item.text)?.id ?? item.id).toBe(item.id)
  })

  it('an unknown id is refused with target_not_found', async () => {
    const path = await docFrom('# Report\n\nIntro text.\n')
    const r = await apply(path, [{ op: 'setFont', target: { id: '0000ABCD' }, bold: true }])
    expect(r.code).toBe(1)
    const failure = r.json().detail.failures[0]
    expect(failure).toMatchObject({ index: 0, code: 'target_not_found' })
    expect(failure.message).toContain('no block has id "0000ABCD"')
  })

  it('a save gives every body paragraph without a paraId a unique one below 0x80000000', async () => {
    const path = await docFrom(
      '# Report\n\nIntro text.\n\n- one\n- two\n\n| a | b |\n| - | - |\n| 1 | 2 |\n',
    )
    setParaIds(path, [])
    expect(documentXml(path)).not.toContain('w14:paraId')
    expect(
      (await apply(path, [{ op: 'setFont', target: { blockIndexes: [1] }, bold: true }])).code,
    ).toBe(0)
    const xml = documentXml(path)
    const paragraphs = xml.match(/<w:p(?=[\s>/])[^>]*>/g)!
    const ids = paragraphs.map((p) => / w14:paraId="([0-9A-F]{8})"/.exec(p)?.[1])
    expect(
      ids.every((id) => id !== undefined && parseInt(id, 16) > 0 && parseInt(id, 16) < 0x80000000),
    ).toBe(true)
    expect(new Set(ids).size).toBe(ids.length)
    expect((await read(path)).every((i) => ID.test(i.id ?? ''))).toBe(true)
  })

  it('a new block gets a fresh id on save and keeps it on the next save', async () => {
    const path = await docFrom('# Report\n\nIntro text.\n')
    const before = await read(path)
    expect((await apply(path, [{ op: 'insertContent', html: '<p>Added.</p>' }])).code).toBe(0)
    const added = (await read(path)).find((i) => i.text === 'Added.')!
    expect(added.id).toMatch(ID)
    expect(before.map((i) => i.id)).not.toContain(added.id)
    expect(
      (await apply(path, [{ op: 'setFont', target: { id: added.id }, italic: true }])).code,
    ).toBe(0)
    expect((await read(path)).find((i) => i.text === 'Added.')?.id).toBe(added.id)
  })

  it('a table keeps its id through table ops in separate batches', async () => {
    const path = await docFrom('# Report\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\nAfter.\n')
    const table = (await read(path)).find((i) => i.type === 'table')!
    expect(table.id).toMatch(ID)
    const target = { id: table.id }
    const fill = [{ op: 'setTableCellFormat', target, range: { row: 0, col: 0 }, fill: '#1F4E79' }]
    expect((await apply(path, fill)).code).toBe(0)
    const layout = [{ op: 'setTableLayout', target, autoFit: 'window', repeatHeaderRows: 1 }]
    const r = await apply(path, layout)
    expect(r.code, r.stdout).toBe(0)
    expect((await read(path)).find((i) => i.type === 'table')?.id).toBe(table.id)
  })

  it('addComment, insertFootnote, insertChart and insertPicture take a block id', async () => {
    const path = await docFrom('# Report\n\nIntro text.\n\nClosing words.\n')
    const items = await read(path)
    const intro = items.find((i) => i.text === 'Intro text.')!.id
    const closing = items.find((i) => i.text === 'Closing words.')!.id
    const png =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDK+mmyAAAAABJRU5ErkJggg=='
    const r = await apply(path, [
      {
        op: 'insertChart',
        kind: 'bar',
        categories: ['a'],
        series: [{ values: [1] }],
        afterBlockId: intro,
      },
      { op: 'insertPicture', url: png, width: '20px', altText: 'A dot', afterBlockId: intro },
      { op: 'addComment', blockId: closing, comment: 'Check this.' },
      { op: 'insertFootnote', blockId: closing, afterText: 'Closing', text: 'A note.' },
    ])
    expect(r.code, r.stdout).toBe(0)
    const after = await read(path)
    const at = after.findIndex((i) => i.id === intro)
    const [picture, chart] = after.slice(at + 1, at + 3) as Array<Item & Record<string, unknown>>
    expect(chart?.kind).toBe('chart')
    // docs read shows a picture's size, wrap and alt text
    expect(picture).toMatchObject({
      kind: 'image',
      picture: { widthPx: 20, heightPx: 20, wrap: 'inline', alt: 'A dot' },
    })
    const comments = await run(['docs', 'read', path, '--comments', '--json'])
    expect(comments.stdout).toContain('Check this.')
    const unknown = await apply(path, [{ op: 'addComment', blockId: '0000ABCD', comment: 'x' }])
    expect(unknown.json().detail.failures[0]).toMatchObject({ index: 0, code: 'target_not_found' })
  })

  it('setCoverPage gives the cover fresh ids, never those of the blocks it replaced', async () => {
    const path = await docFrom('Old title\n\nOld subtitle\n\n# Report\n\nIntro text.\n')
    const before = (await read(path)).map((i) => i.id)
    const r = await apply(path, [
      { op: 'deleteBlocks', target: { blockIndexes: [0, 1] } },
      { op: 'setCoverPage', preset: 'annual', title: 'Coastal', subtitle: 'Review' },
    ])
    expect(r.code, r.stdout).toBe(0)
    // setCoverPage says what it made
    expect(r.stdout).toMatch(/op #1 setCoverPage: the \\"annual\\" cover is blocks 0-\d+/)
    const after = await read(path)
    const cover = after.slice(
      0,
      after.findIndex((i) => i.text === 'Report'),
    )
    expect(cover.length).toBeGreaterThan(2)
    for (const block of cover) expect(before).not.toContain(block.id)
  })
})
