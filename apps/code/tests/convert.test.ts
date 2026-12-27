// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { encodeText, type EditorContext, type OfficeFile } from '@gladoffice/platform'
import { convertText } from '../src/convert/data'
import { ConvertError } from '../src/convert/error'
import { codeSaveFormats } from '../src/save-formats'
import { mountEditor } from '../src/index'

const value = {
  name: 'GladOffice',
  version: 1.5,
  tags: ['docs', 'sheets'],
  owner: { name: 'Tom', active: true },
}

describe('data conversions', () => {
  it('JSON and YAML keep large integer IDs in both directions', async () => {
    const json = '{"ids":[9007199254740993,-9223372036854775807]}'
    const yaml = await convertText(json, 'json', 'yaml')
    expect(yaml).toBe('ids:\n  - 9007199254740993\n  - -9223372036854775807\n')
    expect((await convertText(yaml, 'yaml', 'json')).replace(/\s/g, '')).toBe(json)
  })

  it('CSV leaves missing constructor fields empty', async () => {
    expect(await convertText('[{"constructor":"A"},{"id":1}]', 'json', 'csv')).toBe(
      'constructor,id\nA,\n,1\n',
    )
  })

  it('XML reads constructor as a child name', async () => {
    expect(
      JSON.parse(await convertText('<type><constructor>A</constructor></type>', 'xml', 'json')),
    ).toEqual({ type: { constructor: 'A' } })
  })

  it('XML keeps line breaks and tabs of attributes and carriage returns of text', async () => {
    const data = { row: { '@label': 'a\tb\nc\rd', cell: 'x\ry' } }
    const xml = await convertText(JSON.stringify(data), 'json', 'xml')
    expect(JSON.parse(await convertText(xml, 'xml', 'json'))).toEqual(data)
  })

  it('JSON, YAML and TOML convert into each other and back', async () => {
    const json = `${JSON.stringify(value, null, 2)}\n`
    const yaml = await convertText(json, 'json', 'yaml')
    expect(yaml).toContain('name: GladOffice')
    expect(yaml).toContain('  - docs')
    const toml = await convertText(yaml, 'yaml', 'toml')
    expect(toml).toContain('name = "GladOffice"')
    expect(toml).toContain('[owner]')
    expect(JSON.parse(await convertText(toml, 'toml', 'json'))).toEqual(value)
    expect(await convertText(await convertText(json, 'json', 'toml'), 'toml', 'json')).toBe(json)
    // JSON out is indented by two spaces; TOML leaves null out
    expect(await convertText('{"a":null,"b":[1,null]}', 'json', 'toml')).toBe('b = [ 1 ]\n')
  })

  it('XML maps attributes, text and repeated elements, and back', async () => {
    const xml =
      '<?xml version="1.0"?><!-- dropped --><library open="yes"><book id="1">Alpha</book>' +
      '<book id="2"><title>Beta</title></book><city>Paris</city></library>'
    const json = JSON.parse(await convertText(xml, 'xml', 'json'))
    expect(json).toEqual({
      library: {
        '@open': 'yes',
        book: [
          { '@id': '1', '#text': 'Alpha' },
          { '@id': '2', title: 'Beta' },
        ],
        city: 'Paris',
      },
    })
    const back = await convertText(JSON.stringify(json), 'json', 'xml')
    expect(back).toBe(
      '<?xml version="1.0" encoding="UTF-8"?>\n' +
        '<library open="yes">\n' +
        '  <book id="1">Alpha</book>\n' +
        '  <book id="2">\n    <title>Beta</title>\n  </book>\n' +
        '  <city>Paris</city>\n' +
        '</library>\n',
    )
    // anything but one key is wrapped in <root>; array items repeat (item at the top)
    expect(await convertText('[1, "a & b"]', 'json', 'xml')).toBe(
      '<?xml version="1.0" encoding="UTF-8"?>\n<root>\n  <item>1</item>\n  <item>a &amp; b</item>\n</root>\n',
    )
    await expect(convertText('<a><b></a>', 'xml', 'json')).rejects.toMatchObject({ code: 'parse' })
  })

  it('a list of records becomes CSV with the union of keys, and CSV becomes typed records', async () => {
    const records = [
      { id: 1, name: 'Ann' },
      { id: 2, city: 'Oslo, Norway', tags: ['x'] },
    ]
    expect(await convertText(JSON.stringify(records), 'json', 'csv')).toBe(
      'id,name,city,tags\n1,Ann,,\n2,,"Oslo, Norway","[""x""]"\n',
    )
    // an object whose only list is the records
    expect(await convertText('{"total":2,"rows":[{"a":1},{"a":2}]}', 'json', 'csv')).toBe(
      'a\n1\n2\n',
    )
    const csv = 'id,name,active,zip,note\n1,"Ann ""A""",true,007,\n2.5,Bob,false,123,"two\nlines"\n'
    expect(JSON.parse(await convertText(csv, 'csv', 'json'))).toEqual([
      { id: 1, name: 'Ann "A"', active: true, zip: '007', note: null },
      { id: 2.5, name: 'Bob', active: false, zip: 123, note: 'two\nlines' },
    ])
    expect(JSON.parse(await convertText('a\tb\n1\tx\n', 'tsv', 'json'))).toEqual([{ a: 1, b: 'x' }])
  })

  it('CSV numbers that would not write back the same stay text', async () => {
    const csv = 'name,postcode,fee,n,big\nA,01067,980.00,-0.5,1e3\n'
    expect(JSON.parse(await convertText(csv, 'csv', 'json'))).toEqual([
      { name: 'A', postcode: '01067', fee: '980.00', n: -0.5, big: '1e3' },
    ])
  })

  it('data that does not fit CSV or TOML is refused with a reason', async () => {
    await expect(convertText('{"a":1}', 'json', 'csv')).rejects.toMatchObject({
      code: 'csvRecords',
    })
    await expect(convertText('[1,2]', 'json', 'csv')).rejects.toMatchObject({ code: 'csvRecords' })
    await expect(convertText('[1,2]', 'json', 'toml')).rejects.toMatchObject({ code: 'tomlObject' })
    await expect(convertText('{"a b":1}', 'json', 'xml')).rejects.toMatchObject({ code: 'xmlName' })
    // the parser's message names the line
    const broken = await convertText('a: [1,\nb: : x', 'yaml', 'json').catch((error) => error)
    expect(broken).toMatchObject({ code: 'parse' })
    expect(String(broken.message)).toMatch(/line/i)
  })

  it('every other Save As pair writes the target format with the same data', async () => {
    const xml = (body: string) => `<?xml version="1.0" encoding="UTF-8"?>\n${body}`
    const records = '- a: 1\n  b: x\n- a: 2\n  b: y\n'
    const recordsXml = xml(
      '<root>\n  <item>\n    <a>1</a>\n    <b>x</b>\n  </item>\n' +
        '  <item>\n    <a>2</a>\n    <b>y</b>\n  </item>\n</root>\n',
    )
    // YAML to XML and CSV
    expect(await convertText('library:\n  book: A\n  n: 2\n', 'yaml', 'xml')).toBe(
      xml('<library>\n  <book>A</book>\n  <n>2</n>\n</library>\n'),
    )
    expect(await convertText(records, 'yaml', 'csv')).toBe('a,b\n1,x\n2,y\n')
    // TOML to YAML and XML
    expect(await convertText('name = "G"\n[owner]\nactive = true\n', 'toml', 'yaml')).toBe(
      'name: G\nowner:\n  active: true\n',
    )
    expect(await convertText('[library]\nbook = "A"\n', 'toml', 'xml')).toBe(
      xml('<library>\n  <book>A</book>\n</library>\n'),
    )
    // XML to YAML: XML text has no types, so numbers stay strings
    expect(await convertText('<library><book>A</book><n>2</n></library>', 'xml', 'yaml')).toBe(
      'library:\n  book: A\n  n: "2"\n',
    )
    // CSV and TSV to YAML and XML: typed records, a root of items
    expect(await convertText('a,b\n1,x\n2,y\n', 'csv', 'yaml')).toBe(records)
    expect(await convertText('a,b\n1,x\n2,y\n', 'csv', 'xml')).toBe(recordsXml)
    expect(await convertText('a\tb\n1\tx\n2\ty\n', 'tsv', 'yaml')).toBe(records)
    expect(await convertText('a\tb\n1\tx\n2\ty\n', 'tsv', 'xml')).toBe(recordsXml)
    // TSV out: tab-separated, a cell holding a tab quoted (CLI parity, 2026-12-06)
    expect(await convertText('[{"a": 1, "b": "x\\ty"}]', 'json', 'tsv')).toBe('a\tb\n1\t"x\ty"\n')
    expect(await convertText('a,b\n1,x\n', 'csv', 'tsv')).toBe('a\tb\n1\tx\n')
  })

  it('CSV and TSV swap delimiters cell by cell, as text', async () => {
    // duplicate headers, a big integer and empty cells stay as they are
    expect(await convertText('Cost,Cost,id\n1,2,9007199254740993\n,"x\ty",\n', 'csv', 'tsv')).toBe(
      'Cost\tCost\tid\n1\t2\t9007199254740993\n\t"x\ty"\t\n',
    )
    // a header-only file keeps its header
    expect(await convertText('a\tb\n', 'tsv', 'csv')).toBe('a,b\n')
    expect(await convertText('"a,b"\tc\n', 'tsv', 'csv')).toBe('"a,b",c\n')
  })

  it('CSV and TSV keep a final quoted empty record', async () => {
    const source = 'label\r\n""'
    expect(JSON.parse(await convertText(source, 'csv', 'json'))).toEqual([{ label: null }])
    expect(await convertText(source, 'tsv', 'csv')).toBe('label\n\n')
  })

  it('swapping CSV and TSV leaves an empty file empty', async () => {
    expect(await convertText('', 'csv', 'tsv')).toBe('')
    expect(await convertText('\n', 'tsv', 'csv')).toBe('\n')
  })

  it('a header row naming a column twice is refused with the name', async () => {
    for (const to of ['json', 'yaml', 'xml'] as const) {
      const error = await convertText('Cost,id,Cost,id,x\n1,2,3,4,5\n', 'csv', to).catch(
        (e: unknown) => e,
      )
      expect(error, to).toBeInstanceOf(ConvertError)
      expect((error as ConvertError).code).toBe('parse')
      expect((error as Error).message).toContain('"Cost", "id"')
    }
  })

  it('a column with values but an empty header cell is refused; an empty one is left out', async () => {
    for (const to of ['json', 'yaml', 'xml'] as const) {
      const error = await convertText('a,,\n1,2,3\n', 'csv', to).catch((e: unknown) => e)
      expect(error, to).toBeInstanceOf(ConvertError)
      expect((error as ConvertError).code).toBe('parse')
      expect((error as Error).message).toContain('2, 3')
    }
    // a row wider than the header has a value with no name too
    await expect(
      convertText('name,email\nAda,ada@example.com,London\n', 'csv', 'json'),
    ).rejects.toThrow('column 3')
    expect(JSON.parse(await convertText('a,,\n1,,\n4\n', 'csv', 'json'))).toEqual([
      { a: 1 },
      { a: 4 },
    ])
  })

  it('SRT becomes WebVTT and back', async () => {
    const srt =
      '1\r\n00:00:01,000 --> 00:00:02,500\r\n<i>Hello</i> <font color="red">there</font>\r\n\r\n' +
      '2\r\n00:00:03,000 --> 00:00:04,000\r\nTwo\r\nlines\r\n'
    const vtt = await convertText(srt, 'srt', 'vtt')
    expect(vtt).toBe(
      'WEBVTT\n\n00:00:01.000 --> 00:00:02.500\n<i>Hello</i> there\n\n00:00:03.000 --> 00:00:04.000\nTwo\nlines\n',
    )
    expect(await convertText(vtt, 'vtt', 'srt')).toBe(
      '1\n00:00:01,000 --> 00:00:02,500\n<i>Hello</i> there\n\n2\n00:00:03,000 --> 00:00:04,000\nTwo\nlines\n',
    )
    const withExtras =
      'WEBVTT - title\n\nNOTE a comment\n\nintro\n01:02.000 --> 01:03.000 align:start line:0\n<v Ann>Hi <b>you</b> &amp; me\n'
    expect(await convertText(withExtras, 'vtt', 'srt')).toBe(
      '1\n00:01:02,000 --> 00:01:03,000\nHi <b>you</b> & me\n',
    )
  })

  it('Save As writes the matrix subtitles as the CLI convert does', async () => {
    // the CLI's conversion matrix checks the same files for the same output
    const fixture = (name: string) =>
      readFileSync(resolve(__dirname, '../../../e2e/fixtures/conversion-matrix', name), 'utf8')
    expect(await convertText(fixture('matrix.srt'), 'srt', 'vtt')).toBe(
      'WEBVTT\n\n00:00:01.000 --> 00:00:03.500\n<i>Conversion Matrix</i> &amp; subtitles\n\n' +
        '00:00:04.000 --> 00:01:02.250\nSecond cue,\ntwo lines\n',
    )
    expect(await convertText(fixture('matrix.vtt'), 'vtt', 'srt')).toBe(
      '1\n00:00:01,000 --> 00:00:03,500\n<b>Conversion Matrix</b> & subtitles\n\n' +
        '2\n01:00:04,000 --> 01:00:06,000\nPast an hour\n',
    )
  })
})

function context(file: OfficeFile): EditorContext {
  return {
    file,
    lang: 'en',
    platform: {} as EditorContext['platform'],
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    request: vi.fn(),
    exportFile: vi.fn(async () => true),
  }
}
const file = (name: string, text: string): OfficeFile => ({
  id: 'f1',
  name,
  bytes: encodeText(text, 'utf-8', false),
  mimeType: 'text/plain',
  lastModified: 1,
})

afterEach(() => document.body.replaceChildren())

describe('Save As in Code & Text', () => {
  it('only JSON to YAML is a lossless conversion; every other one writes a copy', () => {
    const copies = (name: string) =>
      codeSaveFormats(name)!
        .filter((format) => format.export)
        .map((format) => format.id)
    expect(copies('a.json')).toEqual(['toml', 'xml', 'csv', 'tsv'])
    expect(copies('a.yml')).toEqual(['json', 'toml', 'xml', 'csv', 'tsv'])
    expect(copies('a.toml')).toEqual(['json', 'yaml', 'xml'])
    expect(copies('a.xml')).toEqual(['json', 'yaml'])
    expect(copies('a.csv')).toEqual(['json', 'yaml', 'xml', 'tsv'])
    expect(copies('a.tsv')).toEqual(['json', 'yaml', 'xml', 'csv'])
    expect(copies('a.srt')).toEqual(['vtt'])
    expect(copies('a.vtt')).toEqual(['srt'])
  })

  it("Save As offers the conversions of the open file's format", async () => {
    const ids = (name: string) => codeSaveFormats(name)?.map((format) => format.id)
    expect(ids('a.json')).toEqual(['json', 'yaml', 'toml', 'xml', 'csv', 'tsv'])
    expect(ids('a.yml')).toEqual(['yaml', 'json', 'toml', 'xml', 'csv', 'tsv'])
    expect(codeSaveFormats('a.yml')![0]!.extensions[0]).toBe('yml')
    expect(ids('a.toml')).toEqual(['toml', 'json', 'yaml', 'xml'])
    expect(ids('a.xml')).toEqual(['xml', 'json', 'yaml'])
    expect(ids('a.CSV')).toEqual(['csv', 'json', 'yaml', 'xml', 'tsv'])
    expect(ids('a.tsv')).toEqual(['tsv', 'json', 'yaml', 'xml', 'csv'])
    expect(ids('a.srt')).toEqual(['srt', 'vtt'])
    expect(ids('a.vtt')).toEqual(['vtt', 'srt'])
    expect(ids('a.txt')).toBeUndefined()

    const host = document.body.appendChild(document.createElement('div'))
    const handle = await mountEditor(host, context(file('data.json', '{"a": [1, 2]}')))
    expect(handle.saveFormats?.().map((format) => format.id)).toEqual(ids('data.json'))
    const yaml = await handle.save({ format: 'yaml' })
    expect(yaml.name).toBe('data.yaml')
    expect(new TextDecoder().decode(yaml.bytes)).toBe('a:\n  - 1\n  - 2\n')
    // the own format saves as before
    expect((await handle.save({ format: 'json' })).name).toBe('data.json')
    // nothing is written when it cannot be made, and the status line says why
    await expect(handle.save({ format: 'csv' })).rejects.toThrow(/Not saved as CSV/)
    flushSync()
    expect(host.querySelector('.code-failure')?.textContent).toContain('CSV needs a list')
    handle.dispose()
  })

  it('the YAML and TOML libraries load only on a conversion', () => {
    const source = (path: string) =>
      readFileSync(resolve(import.meta.dirname, '../src', path), 'utf8')
    const staticImport = /^\s*import\b[^(]*from\s+'(yaml|smol-toml|\.\/convert[^']*)'/m
    for (const path of ['mount.svelte.ts', 'save-formats.ts', 'CodeEditor.svelte', 'index.ts'])
      expect(source(path), path).not.toMatch(staticImport)
    expect(source('mount.svelte.ts')).toContain("import('./convert/data')")
    const data = source('convert/data.ts')
    expect(data).not.toMatch(/^import .* from '(yaml|smol-toml)'/m)
    expect(data).toContain("import('yaml')")
    expect(data).toContain("import('smol-toml')")
    // the reasons' English and wording load with the conversion, not in Code's first open
    expect(source('strings.ts')).not.toMatch(/CSV needs|convertReason/)
  })

  it('a conversion error reads in the dictionary’s language, else English', async () => {
    const { convertReason } = await import('../src/convert/data')
    const { ConvertError } = await import('../src/convert/error')
    const { default: de } = await import('../src/i18n/de')
    const error = new ConvertError('xmlName', { name: '1a' })
    expect(convertReason(error)).toBe('“1a” cannot be an XML name.')
    expect(convertReason(error, { ...de, convertXmlName: 'X {name}' })).toBe('X 1a')
    expect(convertReason(new Error('bad line 2'))).toBe('bad line 2')
  })
})
