// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { run } from './helpers'

async function search(query: string) {
  const result = await run(['guide', 'search', query, '--json'])
  expect(result.code, result.stdout).toBe(0)
  return result.json().detail
}

it('finds the PDF watermark op in English and Chinese and opens its guide', async () => {
  for (const query of ['watermark', '水印', 'filigrane']) {
    const { matches } = await search(query)
    expect(matches).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          domain: 'pdf',
          group: 'decoration',
          op: 'pdf_watermark_add',
          summary: expect.stringMatching(/^[^\n]+$/),
          guide: 'guide("pdf", "pdf_watermark_add")',
        }),
      ]),
    )
  }
  const entry = await run(['guide', 'pdf', 'pdf_watermark_add', '--json'])
  expect(entry.code, entry.stdout).toBe(0)
  expect(entry.json().detail).toMatchObject({ op: 'pdf_watermark_add', group: 'decoration' })
  expect(entry.json().detail.available).not.toBe(false)

  const { matches } = await search('watermark')
  expect(matches).toContainEqual(
    expect.objectContaining({ group: 'content', op: null, guide: 'guide("docs", "content")' }),
  )
  expect(matches).not.toContainEqual(expect.objectContaining({ op: 'insertContent' }))
  const plain = await run(['guide', 'search', 'watermark'])
  expect(plain.stdout).toContain('guide("pdf", "pdf_watermark_add")')
  expect(plain.stdout).not.toContain('matches:')
})

it('finds both Sheets AutoFit ops first', async () => {
  const { matches } = await search('autofit')
  expect(matches.slice(0, 2)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ domain: 'sheets', op: 'autofitRowHeight' }),
      expect.objectContaining({ domain: 'sheets', op: 'autofitColWidth' }),
    ]),
  )
})

it('ranks name and group prefixes before guide text and returns at most ten matches', async () => {
  const { matches } = await search('AdD')
  expect(matches).toHaveLength(10)
  expect(matches.every((match: { op: string }) => match.op.toLowerCase().startsWith('add'))).toBe(
    true,
  )
  expect((await search('decorat')).matches[0]).toMatchObject({
    domain: 'pdf',
    group: 'decoration',
  })
})

it('finds fields, examples and long topics', async () => {
  expect((await search('counterclockwise degrees')).matches).toContainEqual(
    expect.objectContaining({ op: 'pdf_pages_rotate' }),
  )
  expect((await search('Lovelace')).matches).toContainEqual(
    expect.objectContaining({ op: 'pdf_fields_set' }),
  )
  expect((await search('single-shot explainer')).matches).toContainEqual(
    expect.objectContaining({
      domain: 'design',
      op: null,
      guide: 'guide("design", "video-explainer")',
    }),
  )
  expect((await search('调色板')).matches).toContainEqual(
    expect.objectContaining({ domain: 'design' }),
  )
})

it('the PDF guide names OCR once and guide search finds the OCR route', async () => {
  const ocrSentence = /Text recognition \(OCR\)/g
  const overview = await run(['guide', 'pdf'])
  expect(overview.stdout.match(ocrSentence)).toHaveLength(1)
  const group = await run(['guide', 'pdf', 'forms'])
  expect(group.stdout).not.toMatch(ocrSentence)
  const { matches } = await search('ocr scanned pdf')
  // the op itself first, then the route topic
  expect(matches.slice(0, 2)).toMatchObject([
    { domain: 'pdf', op: 'pdf_ocr' },
    { domain: 'pdf', guide: 'guide("pdf", "ocr")' },
  ])
  const topic = await run(['guide', 'pdf', 'ocr'])
  expect(topic.stdout).toContain('{"op":"pdf_ocr"}')
  expect(topic.stdout).not.toContain('live_tab_execute')
})

it('returns an empty result with a hint to run guide without arguments', async () => {
  expect(await search('gladofficexylophonenever')).toEqual({
    matches: [],
    hint: expect.stringContaining('guide()'),
  })
  const result = await run(['guide', 'search', 'gladofficexylophonenever'])
  expect(result.stdout).toContain('guide()')
})

it('finds the 3D model ops of a design by "3D model"', async () => {
  for (const query of ['3D model', 'glb']) {
    const { matches } = await search(query)
    expect(matches, query).toContainEqual(expect.objectContaining({ op: 'addModel3d' }))
  }
}, 300_000)

it('track changes finds how to make tracked changes, not only how to accept them', async () => {
  const { matches } = await search('track changes')
  expect(matches[0]).toMatchObject({
    domain: 'docs',
    op: null,
    guide: 'guide("docs", "track-changes")',
  })
  expect(matches[0].summary).toContain('--track --author')
  const topic = await run(['guide', 'docs', 'track-changes'])
  expect(topic.stdout).toContain('"track": true')
  expect(topic.stdout).toContain('acceptChanges')
  const docs = await run(['guide', 'docs'])
  // the docs guide says how to make tracked changes and that headings can be numbered
  expect(docs.stdout).toContain('--track --author')
  expect(docs.stdout).toContain('"headings":true')
})

it('ranks addModel3d among the first matches of "3d"', async () => {
  const { matches } = await search('3d')
  expect(matches.slice(0, 3).map((m: { op: string | null }) => m.op)).toContain('addModel3d')
}, 300_000)

it('guide search finds a command by its summary', async () => {
  const { matches } = await search('mail merge')
  expect(matches[0]).toMatchObject({
    domain: 'command',
    op: null,
    guide: 'gladoffice merge --help',
  })
  expect(matches[0].summary).toMatch(/placeholders/)
})

it('guide search finds a command by its options', async () => {
  for (const query of ['tsv', 'merge on-missing']) {
    const { matches } = await search(query)
    const merges = matches.filter((m: { guide: string }) => m.guide === 'gladoffice merge --help')
    expect(merges, query).toHaveLength(1)
    expect(merges[0]).toMatchObject({
      domain: 'command',
      summary: expect.stringMatching(/placeholders/),
    })
    // the summary stays the command's own line, not its options
    expect(merges[0].summary, query).not.toMatch(/\n|tsv/i)
  }
})
