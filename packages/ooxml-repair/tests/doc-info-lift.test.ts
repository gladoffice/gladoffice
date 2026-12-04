// SPDX-License-Identifier: Apache-2.0
// Info in the git-friendly packages (docs/format/gladdoc.md, Info): the core.xml metadata
// lifted into `info` only when it reads back exactly, and written back first in the part.
import { describe, expect, it } from 'vitest'
import { parseXml, serializeXml } from '@gladoffice/gladformat'
import { liftCoreInfo, putCoreInfo, storedDocInfo } from '../src/doc-info-lift'

const NS =
  'xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ' +
  'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/"'
const core = (kids: string) => parseXml(`<cp:coreProperties ${NS}>${kids}</cp:coreProperties>`)
const kids = (root: ReturnType<typeof core>) => root.kids.map((k) => serializeXml(k)).join('')

describe('the core.xml metadata in info', () => {
  it('lifts what reads back exactly and leaves the rest in the part', () => {
    const root = core(
      '<dc:subject>Plans</dc:subject><dc:title>Open plan</dc:title>' +
        '<dc:creator>Jane Doe; Ann Lee</dc:creator><cp:keywords>a, b</cp:keywords>' +
        '<dc:description>About</dc:description><dc:language>en_US</dc:language>' +
        '<dcterms:created>2020-01-01T00:00:00Z</dcterms:created>',
    )
    expect(liftCoreInfo(root)).toEqual({
      title: 'Open plan',
      description: 'About',
      authors: [{ name: 'Jane Doe' }, { name: 'Ann Lee' }],
    })
    // commas would come back as "; ", and en_US is not a BCP 47 tag
    expect(kids(root)).toBe(
      '<dc:subject>Plans</dc:subject><cp:keywords>a, b</cp:keywords>' +
        '<dc:language>en_US</dc:language><dcterms:created>2020-01-01T00:00:00Z</dcterms:created>',
    )
  })

  it('leaves an element with attributes, a second element and an empty one', () => {
    const root = core(
      '<dc:title xml:lang="en">A</dc:title><dc:creator>B</dc:creator><dc:creator>C</dc:creator>' +
        '<dc:description/>',
    )
    const before = kids(root)
    expect(liftCoreInfo(root)).toEqual({})
    expect(kids(root)).toBe(before)
  })

  it('writes the metadata back first, in field order, with the part prefixes', () => {
    const root = parseXml(
      '<p:coreProperties xmlns:p="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ' +
        'xmlns:d="http://purl.org/dc/elements/1.1/"><d:subject>S</d:subject><d:title>Old</d:title></p:coreProperties>',
    )
    putCoreInfo(root, {
      title: 'T',
      keywords: ['x', 'y'],
      authors: [{ name: 'Jane', role: 'editor' }],
      license: 'MIT',
      language: ['fr', 'en'],
    })
    expect(kids(root)).toBe(
      '<d:title>T</d:title><d:creator>Jane</d:creator><p:keywords>x; y</p:keywords>' +
        '<d:language>fr</d:language><d:subject>S</d:subject>',
    )
    // a part that does not declare the namespace gets the declaration
    const bare = parseXml(
      '<coreProperties xmlns="http://schemas.openxmlformats.org/package/2006/metadata/core-properties"/>',
    )
    putCoreInfo(bare, { title: 'T', keywords: ['k'] })
    expect(serializeXml(bare)).toBe(
      '<coreProperties xmlns="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ' +
        'xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>T</dc:title><keywords>k</keywords></coreProperties>',
    )
  })

  it('lifting and writing back give the same part, apart from the order', () => {
    const root = core(
      '<dc:subject>S</dc:subject><dc:creator>Jane Doe</dc:creator><dc:title>T &amp; U</dc:title>',
    )
    const info = liftCoreInfo(root)
    putCoreInfo(root, info)
    expect(kids(root)).toBe(
      '<dc:title>T &amp; U</dc:title><dc:creator>Jane Doe</dc:creator><dc:subject>S</dc:subject>',
    )
  })

  it("the stored Info is info over core.xml's values, with Office's own fields", () => {
    const app = parseXml(
      '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Company>Acme</Company></Properties>',
    )
    const root = core(
      '<dc:subject>S</dc:subject><cp:keywords>a, b</cp:keywords><dc:title>Old</dc:title>',
    )
    expect(
      storedDocInfo({ title: 'New', authors: [{ name: 'Jane', role: 'editor' }] }, root, app),
    ).toEqual({
      title: 'New',
      keywords: ['a', 'b'],
      authors: [{ name: 'Jane', role: 'editor' }],
      subject: 'S',
      company: 'Acme',
    })
    expect(storedDocInfo(undefined, undefined, undefined)).toEqual({})
  })

  it('a save keeps the richer values where Office says the same', () => {
    const rich = {
      title: 'Old',
      keywords: ['north, south', 'plan'],
      authors: [{ name: 'Jane', role: 'editor' }],
      license: 'MIT',
      language: ['fr', 'en'],
    }
    const root = core(
      '<dc:title>New</dc:title><dc:creator>Jane</dc:creator>' +
        '<cp:keywords>north, south; plan</cp:keywords><dc:language>fr</dc:language>',
    )
    // a keyword that holds a comma reads back from the rich list, so it is lifted too
    expect(liftCoreInfo(root, rich)).toEqual({
      title: 'New',
      keywords: ['north, south', 'plan'],
      authors: [{ name: 'Jane', role: 'editor' }],
      license: 'MIT',
      language: ['fr', 'en'],
    })
    expect(root.kids).toEqual([])
    // Office changed the author: the role goes
    expect(liftCoreInfo(core('<dc:creator>Ann</dc:creator>'), rich)).toEqual({
      authors: [{ name: 'Ann' }],
      license: 'MIT',
    })
    // no part: only what Office cannot hold
    expect(liftCoreInfo(undefined, rich)).toEqual({ license: 'MIT' })
  })

  it('an Info given as set is written as it is, whatever Office holds', () => {
    const given = {
      keywords: ['Paris, France', 'x'],
      authors: [{ name: 'Ann' }, { name: 'Bob', role: 'editor' }],
      license: 'CC-BY-4.0',
      language: ['fr', 'en'],
      subject: 'Plans',
    }
    const root = core(
      '<dc:title>Old</dc:title><cp:keywords>Paris; France; x</cp:keywords>' +
        '<dc:creator>Ann;Bob</dc:creator><dc:language>fr</dc:language>' +
        '<cp:keywords>y</cp:keywords><dc:subject>Plans</dc:subject>',
    )
    // the given fields replace Office's, which go from the part (the reader writes them
    // back); a field it does not give is lifted as usual; Office's own fields stay
    expect(liftCoreInfo(root, given, true)).toEqual({
      title: 'Old',
      keywords: ['Paris, France', 'x'],
      authors: [{ name: 'Ann' }, { name: 'Bob', role: 'editor' }],
      license: 'CC-BY-4.0',
      language: ['fr', 'en'],
    })
    expect(kids(root)).toBe('<dc:subject>Plans</dc:subject>')
  })

  it('a given Info leaves what Office already holds as it is when it cannot lift it', () => {
    // only the description changed; the title (xml:lang) and en_US (not BCP 47) are inherited
    const root = core(
      '<dc:title xml:lang="en-GB">Plan</dc:title><dc:description>New</dc:description>' +
        '<dc:language>en_US</dc:language>',
    )
    const given = { title: 'Plan', description: 'New', language: ['en_US'] }
    expect(liftCoreInfo(root, given, true)).toEqual({ description: 'New' })
    expect(kids(root)).toBe(
      '<dc:title xml:lang="en-GB">Plan</dc:title><dc:language>en_US</dc:language>',
    )
  })

  it('a given field Office does not hold yet is checked, and refused when malformed', () => {
    expect(() => liftCoreInfo(core(''), { language: ['en_US'] }, true)).toThrow(
      /Info: language\[0\] is not valid/,
    )
    expect(() => liftCoreInfo(undefined, { title: 'a\u0001' }, true)).toThrow(
      /Info: title is not valid/,
    )
  })

  it('a given field that splits to what the part holds is unchanged, and not checked', () => {
    // 101 comma-separated keywords: over the limit, and joined with "; " by the dialog
    const many = Array.from({ length: 101 }, (_, i) => `k${i}`)
    const held = `<cp:keywords>${many.join(',')}</cp:keywords>`
    const root = core(`${held}<dc:description>Old</dc:description>`)
    const given = { keywords: many, description: 'New' }
    expect(liftCoreInfo(root, given, true)).toEqual({ description: 'New' })
    expect(kids(root)).toBe(held)
  })

  it('a CR is written back as a character reference and reads back the same', () => {
    const root = core('')
    putCoreInfo(root, { description: 'one\r\ntwo' })
    const xml = serializeXml(root)
    expect(xml).toContain('one&#13;\ntwo')
    expect(liftCoreInfo(parseXml(xml))).toEqual({ description: 'one\r\ntwo' })
  })

  it('an author whose name holds ";" keeps the name and role on a resave', () => {
    const rich = { authors: [{ name: 'Doe;Jane', role: 'editor' }] }
    for (const given of [false, true]) {
      const root = core('<dc:creator>Doe;Jane</dc:creator>')
      expect(liftCoreInfo(root, rich, given), String(given)).toEqual(rich)
      expect(root.kids).toEqual([])
    }
  })

  it('a part that binds dc to another namespace gets a free prefix', () => {
    const root = parseXml(
      '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ' +
        'xmlns:dc="urn:other" xmlns:dc1="urn:other2"><dc:thing>x</dc:thing></cp:coreProperties>',
    )
    putCoreInfo(root, { title: 'T' })
    const xml = serializeXml(root)
    expect(xml.match(/xmlns:dc=/g)).toHaveLength(1)
    expect(xml).toContain('xmlns:dc2="http://purl.org/dc/elements/1.1/"')
    expect(kids(root)).toBe('<dc2:title>T</dc2:title><dc:thing>x</dc:thing>')
  })
})
