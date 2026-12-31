// SPDX-License-Identifier: Apache-2.0
// docs/spec/gladdoc.md, Engine, and docs/spec/agent-editors.md, Docs block ids: a paragraph
// the editor regenerates keeps its w14:paraId, so a .gladdoc block (and a comment anchor, an
// agent's target) survives an edit; a save gives every body paragraph without one an id.
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'

import { assignParaIds } from '../src/glad/para-id'
import { generateTableModelXml, parseDocx, saveDocx as save } from '../src/index'
import { buildDocx } from './helpers/build-docx'

const saveDocx: typeof save = (parsed, blocks, options) =>
  save(parsed, blocks, { ...options, paraIds: true })

const W14 = 'xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml"'
const para = (id: string, text: string) =>
  `<w:p w14:paraId="${id}"><w:r><w:t>${text}</w:t></w:r></w:p>`
const BODY = para('1A2B3C4D', 'first') + para('2B3C4D5E', 'second')

async function documentXml(bytes: Uint8Array): Promise<string> {
  return (await JSZip.loadAsync(bytes)).file('word/document.xml')!.async('string')
}

async function paraIds(bytes: Uint8Array): Promise<string[]> {
  const xml = await documentXml(bytes)
  return [...xml.matchAll(/<w:p\b[^>]*?w14:paraId="([0-9A-F]{8})"/g)].map((m) => m[1]!)
}

const edited = (text: string, docxIndex?: number) => ({
  kind: 'generated' as const,
  ...(docxIndex === undefined ? {} : { docxIndex }),
  block: { type: 'paragraph' as const, runs: [{ text }] },
})

const isWordId = (id: string) =>
  /^[0-9A-F]{8}$/.test(id) && parseInt(id, 16) > 0 && parseInt(id, 16) < 0x80000000

describe('w14:paraId', () => {
  it('an edited paragraph keeps its w14:paraId', async () => {
    const parsed = await parseDocx(await buildDocx({ bodyXml: BODY, docRootExtraAttrs: W14 }))
    const saved = await saveDocx(parsed, [
      { kind: 'original', docxIndex: 0 },
      edited('second, edited', 1),
    ])
    expect(await paraIds(saved)).toEqual(['1A2B3C4D', '2B3C4D5E'])
  })

  it('a paragraph split in two keeps the id once; the other half gets a new one', async () => {
    const parsed = await parseDocx(await buildDocx({ bodyXml: BODY, docRootExtraAttrs: W14 }))
    const split = await saveDocx(parsed, [
      { kind: 'original', docxIndex: 0 },
      edited('sec', 1),
      edited('ond', 1),
    ])
    const ids = await paraIds(split)
    expect(ids.slice(0, 2)).toEqual(['1A2B3C4D', '2B3C4D5E'])
    expect(ids).toHaveLength(3)
    expect(isWordId(ids[2]!)).toBe(true)
  })

  it('assigns paragraph ids on a changed save and declares w14 in mc:Ignorable', async () => {
    const body =
      '<w:p><w:r><w:t>one</w:t></w:r></w:p><w:p/>' +
      '<w:tbl><w:tblGrid><w:gridCol w:w="2000"/></w:tblGrid><w:tr><w:tc><w:p><w:r><w:t>cell</w:t></w:r></w:p></w:tc></w:tr></w:tbl>' +
      '<w:p><w:r><w:t>three</w:t></w:r></w:p>'
    const parsed = await parseDocx(await buildDocx({ bodyXml: body }))
    const finalBlocks = parsed.blocks
      .filter((b) => !b.hidden)
      .map((b) => ({ kind: 'original' as const, docxIndex: b.docxIndex! }))
    const saved = await saveDocx(parsed, [...finalBlocks, edited('new')])
    const xml = await documentXml(saved)
    const root = /<w:document\b[^>]*>/.exec(xml)![0]
    expect(root).toContain(W14)
    expect(root).toContain('xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"')
    expect(/mc:Ignorable="([^"]*)"/.exec(root)![1]!.split(' ')).toContain('w14')
    const ids = await paraIds(saved)
    // one, the empty one, the cell, three, new
    expect(ids).toHaveLength(5)
    expect(ids.every(isWordId)).toBe(true)
    expect(new Set(ids).size).toBe(5)
    // the same save gives the same bytes
    const again = await saveDocx(parsed, [...finalBlocks, edited('new')])
    expect(await paraIds(again)).toEqual(ids)
    // a saved id is kept on the next save
    const reparsed = await parseDocx(saved)
    const next = await saveDocx(reparsed, [
      ...reparsed.blocks
        .filter((b) => !b.hidden)
        .map((b) => ({ kind: 'original' as const, docxIndex: b.docxIndex! })),
      edited('another'),
    ])
    expect((await paraIds(next)).slice(0, 5)).toEqual(ids)
  })

  it('a regenerated table keeps the id of its first paragraph', async () => {
    const table =
      '<w:tbl><w:tblGrid><w:gridCol w:w="2000"/></w:tblGrid><w:tr><w:tc>' +
      para('3C4D5E6F', 'cell') +
      '</w:tc></w:tr></w:tbl>'
    const parsed = await parseDocx(
      await buildDocx({ bodyXml: BODY + table, docRootExtraAttrs: W14 }),
    )
    const model = parsed.blocks.find((b) => b.docxIndex === 2)!.table!
    const saved = await saveDocx(parsed, [
      { kind: 'original', docxIndex: 0 },
      { kind: 'original', docxIndex: 1 },
      { kind: 'xml', xml: generateTableModelXml({ ...model, fill: '1F4E79' }), docxIndex: 2 },
    ])
    expect(await paraIds(saved)).toEqual(['1A2B3C4D', '2B3C4D5E', '3C4D5E6F'])
  })

  it('a new paragraph never gets the id of a paragraph the save removed', async () => {
    // first saved without ids, so the ids are the derived ones a new paragraph in the same place could get
    const parsed = await parseDocx(await buildDocx({ bodyXml: '<w:p/><w:p/>' }))
    const first = await saveDocx(parsed, [edited('one', 0), edited('two', 1)])
    const before = await paraIds(first)
    const reparsed = await parseDocx(first)
    const saved = await saveDocx(reparsed, [edited('cover'), edited('cover two')])
    const after = await paraIds(saved)
    expect(after).toHaveLength(2)
    for (const id of after) expect(before).not.toContain(id)
  })

  it('a new paragraph in the place of one deleted earlier gets an id of its own', async () => {
    const parsed = await parseDocx(await buildDocx({ bodyXml: BODY, docRootExtraAttrs: W14 }))
    const kept = [0, 1].map((docxIndex) => ({ kind: 'original' as const, docxIndex }))
    const first = await saveDocx(parsed, [...kept, edited('first try')])
    const without = await saveDocx(await parseDocx(first), kept)
    const second = await saveDocx(await parseDocx(without), [...kept, edited('second try')])
    expect((await paraIds(second))[2]).not.toBe((await paraIds(first))[2])
  })

  it('a table with other words in the place of a deleted one gets another id', async () => {
    const id = async (name: string) => {
      const cells = ['Name', name].map((text) => `<w:tc>${para('', text)}</w:tc>`).join('')
      const xml = `<w:document ${W14}><w:body><w:tbl><w:tr>${cells}</w:tr></w:tbl></w:body></w:document>`
      return /w14:paraId="([0-9A-F]{8})"/.exec(
        await assignParaIds(xml.replaceAll(' w14:paraId=""', '')),
      )![1]
    }
    expect(await id('Alice')).not.toBe(await id('Bob'))
    expect(await id('Alice')).toBe(await id('Alice'))
  })

  it('a save gives every copy of a duplicated id after the first a new one', async () => {
    const body = BODY + para('1A2B3C4D', 'copy') + para('1A2B3C4D', 'another copy')
    const parsed = await parseDocx(await buildDocx({ bodyXml: body, docRootExtraAttrs: W14 }))
    const saved = await saveDocx(parsed, [
      { kind: 'original', docxIndex: 0 },
      edited('second, edited', 1),
      { kind: 'original', docxIndex: 2 },
      { kind: 'original', docxIndex: 3 },
    ])
    const ids = await paraIds(saved)
    expect(ids.slice(0, 2)).toEqual(['1A2B3C4D', '2B3C4D5E'])
    expect(new Set(ids).size).toBe(4)
    expect(ids.every(isWordId)).toBe(true)
  })

  it("a new paragraph id is none of the headers' and footers' ids", async () => {
    const save = async (part?: 'header1' | 'footer2', id?: string) => {
      const root = part === 'header1' ? 'w:hdr' : 'w:ftr'
      const xml = `<${root} xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ${W14}>${para(id!, 'story')}</${root}>`
      const kind = part?.slice(0, 6)
      const parsed = await parseDocx(
        await buildDocx({
          bodyXml: BODY,
          docRootExtraAttrs: W14,
          ...(part
            ? {
                extraParts: [
                  {
                    path: `word/${part}.xml`,
                    xml,
                    contentType: `application/vnd.openxmlformats-officedocument.wordprocessingml.${kind}+xml`,
                  },
                ],
              }
            : {}),
        }),
      )
      return paraIds(
        await saveDocx(parsed, [{ kind: 'original', docxIndex: 0 }, edited('new'), edited('next')]),
      )
    }
    const plain = await save()
    const fresh = plain.slice(1)
    expect(fresh).toHaveLength(2)
    // the ids a save gives are repeatable, so a header holding them must push them aside
    const withHeader = await save('header1', fresh[0])
    const withFooter = await save('footer2', fresh[1])
    expect(withHeader).not.toContain(fresh[0])
    expect(withFooter).not.toContain(fresh[1])
    expect(withHeader.every(isWordId)).toBe(true)
  })

  it('a part without w14 gets it declared and the edited paragraph keeps its id', async () => {
    const parsed = await parseDocx(await buildDocx({ bodyXml: BODY }))
    const saved = await saveDocx(parsed, [
      { kind: 'original', docxIndex: 0 },
      edited('second, edited', 1),
    ])
    expect(await paraIds(saved)).toEqual(['1A2B3C4D', '2B3C4D5E'])
  })

  it('an unchanged save keeps the original bytes and adds no ids', async () => {
    const bytes = await buildDocx({ bodyXml: '<w:p><w:r><w:t>one</w:t></w:r></w:p>' })
    const parsed = await parseDocx(bytes)
    const saved = await saveDocx(
      parsed,
      parsed.blocks
        .filter((b) => !b.hidden)
        .map((b) => ({ kind: 'original' as const, docxIndex: b.docxIndex! })),
    )
    expect(saved).toBe(parsed.internal.originalBytes)
    expect(await paraIds(saved)).toEqual([])
  })

  it('a table with a nested one is known by all its words', async () => {
    const p = (text: string) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`
    const table = (...cells: string[]) =>
      `<w:tbl><w:tr>${cells.map((cell) => `<w:tc>${cell}</w:tc>`).join('')}</w:tr></w:tbl>`
    const first = async (body: string) =>
      /w14:paraId="(\w+)"/.exec(
        await assignParaIds(`<w:document><w:body>${body}</w:body></w:document>`),
      )![1]
    for (const lead of [table(p('in')) + p(''), p('x') + table(p('in'))])
      for (const tag of ['<w:tbl>', '<w:tbl xmlns:w="w">']) {
        const of = (name: string) => first(table(lead, p(name)).replace('<w:tbl>', tag))
        expect(await of('Alice')).not.toBe(await of('Bob'))
      }
    // what follows the table is no part of it
    const nested = table(table(p('in')) + p(''), p('Alice'))
    expect(await first(nested + p('one'))).toBe(await first(nested + p('two')))
  })

  it('a paragraph id is added beside a single-quoted mc:Ignorable', async () => {
    const parsed = await parseDocx(
      await buildDocx({
        bodyXml: '<w:p><w:r><w:t>a</w:t></w:r></w:p>',
        docRootExtraAttrs:
          'xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml" ' +
          "xmlns:mc='http://schemas.openxmlformats.org/markup-compatibility/2006' " +
          "mc:Ignorable='w14'",
      }),
    )
    const saved = await saveDocx(parsed, [edited('b')])
    expect((await documentXml(saved)).match(/mc:Ignorable=/g)).toHaveLength(1)
  })
})
