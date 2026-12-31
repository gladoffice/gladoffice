// SPDX-License-Identifier: Apache-2.0
// docs/spec/document-accessibility.md, Part E: `sheet check` lists what the Sheets editor's Check
// Accessibility finds, and `setAltText` settles it.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { expect, it } from 'vitest'
import { run, tempDir } from './helpers'

const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDK+mmyAAAAABJRU5ErkJggg=='

interface Issue {
  code: string
  accessibility?: true
  path: string
  message: string
  ids?: string[]
}

it('sheet check lists pictures, charts and sheet names, and setAltText settles them', async () => {
  const dir = tempDir()
  const [data, book, ops] = ['sales.json', 'sales.xlsx', 'ops.json'].map((f) => join(dir, f))
  writeFileSync(join(dir, 'lake.png'), Buffer.from(PNG, 'base64'))
  writeFileSync(
    data!,
    JSON.stringify([
      ['region', 'q1'],
      ['North', 120],
      ['South', 80],
    ]),
  )
  const ok = async (...args: string[]) => {
    const res = await run([...args, '--json'])
    expect(res.code, res.stdout + res.stderr).toBe(0)
    return res.json().detail
  }
  const apply = (list: unknown[]) => {
    writeFileSync(ops!, JSON.stringify(list))
    return ok('sheet', 'apply', book!, '--ops', ops!)
  }
  const issues = async (): Promise<Issue[]> =>
    ((await ok('sheet', 'check', book!)).issues as Issue[]).filter((i) => i.accessibility)
  await ok('create', '--type', 'xlsx', '--from', data!, '--out', book!)
  await apply([{ op: 'addSheet', name: 'Sheet2' }])
  await apply([
    { op: 'addChart', chartType: 'column', dataRange: 'A1:B3', title: 'Sales' },
    { op: 'addImage', path: join(dir, 'lake.png'), anchorCell: 'E20' },
  ])
  const found = await issues()
  expect(found.map((i) => i.code).sort()).toEqual([
    'missing_alt_text',
    'missing_alt_text',
    'sheet_name',
  ])
  const idOf = (kind: string) => found.find((i) => i.message.includes(kind))!.ids![0]
  const chart = idOf('chart')
  let picture = idOf('picture')
  await apply([
    { op: 'setAltText', visualId: chart, text: 'Sales by "region"' },
    { op: 'setAltText', visualId: picture, decorative: true },
  ])
  expect((await issues()).map((i) => i.code)).toEqual(['sheet_name'])
  const drawing = strFromU8(unzipSync(readFileSync(book!))['xl/drawings/drawing1.xml']!)
  expect(drawing).toContain('descr="Sales by &quot;region&quot;"')
  expect(drawing).toContain('adec:decorative')
  // a picture moved by a copy keeps what it had
  await apply([
    { op: 'addImage', path: `visual:${picture}`, anchorCell: 'H20' },
    { op: 'deleteVisual', visualId: picture },
  ])
  expect((await issues()).map((i) => i.code)).toEqual(['sheet_name'])
  // a text ends the decorative mark
  const { visuals } = (await ok('sheet', 'read', book!)).features
  picture = visuals.find((v: { kind: string }) => v.kind === 'image').id
  await apply([{ op: 'setAltText', visualId: picture, text: 'A lake' }])
  expect(strFromU8(unzipSync(readFileSync(book!))['xl/drawings/drawing1.xml']!)).not.toContain(
    'adec:decorative',
  )
  // in a group, the group is described
  const files = unzipSync(readFileSync(book!))
  const name = 'xl/drawings/drawing1.xml'
  files[name] = strToU8(
    strFromU8(files[name]!)
      .replaceAll(/ descr="A lake"/g, '')
      .replace(
        /<xdr:pic>[\s\S]*<\/xdr:pic>/,
        (pic) =>
          '<xdr:grpSp><xdr:nvGrpSpPr><xdr:cNvPr id="90" name="Group"/><xdr:cNvGrpSpPr/></xdr:nvGrpSpPr><xdr:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="9525" cy="9525"/><a:chOff x="0" y="0"/><a:chExt cx="9525" cy="9525"/></a:xfrm></xdr:grpSpPr>' +
          pic.replace(/<a:ext cx="\d+" cy="\d+"\/>/, '<a:ext cx="9525" cy="9525"/>') +
          '</xdr:grpSp>',
      ),
  )
  writeFileSync(book!, zipSync(files))
  // our reader knows the group itself only by its placement
  expect((await issues()).find((i) => i.code === 'missing_alt_text')).not.toHaveProperty('ids')
  files[name] = strToU8(
    strFromU8(files[name]!).replace(
      /<xdr:twoCellAnchor[^>]*>(?=(?:(?!<\/xdr:twoCellAnchor>)[\s\S])*<xdr:grpSp>)/,
      '<xdr:twoCellAnchor editAs="oneCell">',
    ),
  )
  writeFileSync(book!, zipSync(files))
  const [grouped] = (await issues()).filter((i) => i.ids)
  expect(grouped?.ids?.[0]).toMatch(/^v1-90-/)
  await apply([{ op: 'setAltText', visualId: grouped!.ids![0], text: 'A lake\nin May' }])
  expect((await issues()).map((i) => i.code)).toEqual(['sheet_name'])
  expect(strFromU8(unzipSync(readFileSync(book!))[name]!)).toContain('descr="A lake&#10;in May"')
  const both = [{ op: 'setAltText', visualId: grouped!.ids![0], text: 'A', decorative: true }]
  writeFileSync(ops!, JSON.stringify(both))
  const refused = await run(['sheet', 'apply', book!, '--ops', ops!, '--json'])
  expect(refused.code).not.toBe(0)
  expect(refused.stdout).toMatch(/not both/)
})

it('sheet check names cells hard to read and negative numbers that only red marks', async () => {
  const dir = tempDir()
  const [data, book, ops] = ['sales.json', 'sales.xlsx', 'ops.json'].map((f) => join(dir, f))
  writeFileSync(
    data!,
    JSON.stringify([
      ['Region', 'Q1'],
      ['North', -120],
      ['South', 80],
    ]),
  )
  const ok = async (...args: string[]) => {
    const res = await run([...args, '--json'])
    expect(res.code, res.stdout + res.stderr).toBe(0)
    return res.json().detail
  }
  const colours = async () =>
    ((await ok('sheet', 'check', book!)).issues as Issue[])
      .filter(({ code }) => code === 'low_contrast' || code === 'red_negatives')
      .map(({ code, path }) => [code, path.split('!')[1]])
  await ok('create', '--type', 'xlsx', '--from', data!, '--out', book!)
  expect(await colours()).toEqual([])
  const format = (range: string, look: object) => ({ op: 'formatRange', range, format: look })
  writeFileSync(
    ops!,
    JSON.stringify([
      format('A2:A3', { fontColor: '#CCCCCC' }),
      format('B2:B3', { numberFormat: '#,##0;[Red]#,##0' }),
    ]),
  )
  await ok('sheet', 'apply', book!, '--ops', ops!)
  expect(await colours()).toEqual([
    ['low_contrast', 'A2'],
    ['red_negatives', 'B2'],
  ])
  // a conditional format over a whole column paints its cells; what is no range is passed over
  const files = unzipSync(readFileSync(book!))
  const sheet = 'xl/worksheets/sheet1.xml'
  const rule = (ref: string) =>
    `<conditionalFormatting sqref="${ref}"><cfRule type="duplicateValues" priority="1"/></conditionalFormatting>`
  files[sheet] = strToU8(
    strFromU8(files[sheet]!).replace('</sheetData>', `</sheetData>${rule('A:A')}${rule('#REF!')}`),
  )
  writeFileSync(book!, zipSync(files))
  expect(await colours()).toEqual([['red_negatives', 'B2']])
})
