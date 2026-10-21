// SPDX-License-Identifier: MIT
// tools/import-delivery.mjs imports Dot's deliveries (IMPORT.md); these are the rules of its
// pure core: delivery files and merge notes, SHA-256 checks, no overwrite, the author
// format, the delivery report's lists and the old-standard checks.
import { describe, expect, it } from 'vitest'
import {
  bakedHints,
  combineFragments,
  decoGaps,
  finalVersions,
  groupDeliveryFiles,
  mergeFragment,
  normalizeAuthor,
  parseMergeNote,
  parseReportSections,
  paletteGaps,
  completedPalette,
  pathLines,
  planCopy,
  rewriteAuthor,
  rolesSample,
  uniqueElementIds,
  ledgerKeyDigest,
  verifyEntries,
  verifyKeys,
} from '../tools/import-delivery-core.mjs'
import { authorProblem } from '../scripts/validate-core.mjs'

const T = 'packages/templates/templates/'
const IMG = 'packages/templates/assets/img/'
const sha = (c: string) => c.repeat(64)

describe('delivery files', () => {
  it('groups whole zips, parts and merge notes by delivery number', () => {
    const z = 'gladoffice-templates-delta-013-20261020-200000.zip'
    const groups = groupDeliveryFiles([
      `${z}.part002`,
      'gladoffice-templates-delta-012-20261020-190000.zip',
      `${z}.part001`,
      'gladoffice-templates-delta-013-20261020-200000-合并说明.txt',
      'README.txt',
    ])
    expect(groups.map((g) => g.seq)).toEqual([12, 13])
    expect(groups[0].whole).toBe(true)
    expect(groups[1].whole).toBe(false)
    expect(groups[1].parts).toEqual([`${z}.part001`, `${z}.part002`])
    expect(groups[1].note).toMatch(/合并说明/)
  })

  it('refuses two deliveries with the same number', () => {
    expect(() =>
      groupDeliveryFiles([
        'gladoffice-templates-delta-012-20261020-190000.zip',
        'gladoffice-templates-delta-012-20261021-090000.zip',
      ]),
    ).toThrow(/two deliveries numbered 12/)
  })

  it('reads sizes and SHA-256 from a merge note', () => {
    const note = [
      'GladOffice 模板包 gladoffice-templates-delta-013-x',
      '完整文件大小：1200 字节',
      `SHA-256：${sha('a')}`,
      '',
      '分段 SHA-256：',
      `gladoffice-templates-delta-013-x.zip.part001 ${sha('b')}  (1000 字节)`,
      `gladoffice-templates-delta-013-x.zip.part002 ${sha('c')}  (200 字节)`,
    ].join('\n')
    expect(parseMergeNote(note)).toEqual({
      size: 1200,
      sha256: sha('a'),
      parts: [
        { name: 'gladoffice-templates-delta-013-x.zip.part001', sha256: sha('b'), size: 1000 },
        { name: 'gladoffice-templates-delta-013-x.zip.part002', sha256: sha('c'), size: 200 },
      ],
    })
  })
})

describe('verifying a delivery', () => {
  const files = { [`${T}poster-a.json`]: sha('1'), [`${IMG}a.webp`]: sha('2') }

  it('accepts files that match summary.json and the ledger', () => {
    expect(verifyEntries(files, { files, templates: ['poster-a'] }, files)).toEqual([])
  })

  it('reports a changed, missing, unlisted or out-of-bounds file', () => {
    const entries = {
      [`${T}poster-a.json`]: sha('9'),
      'packages/templates/src/index.json': sha('3'),
    }
    const problems = verifyEntries(entries, { files, templates: ['poster-a'] }, files)
    expect(problems.join('\n')).toMatch(/poster-a.json: SHA-256 differs from summary.json/)
    expect(problems.join('\n')).toMatch(/src\/index.json: not a path a delivery may write/)
    expect(problems.join('\n')).toMatch(/a.webp: in summary.json but not delivered/)
    expect(problems.join('\n')).toMatch(/SHA-256 differs from Dot's ledger/)
  })

  it('checks a file a later delivery of the batch replaces against its summary only', () => {
    const later = new Set([`${T}poster-a.json`])
    const ledger = { [`${T}poster-a.json`]: sha('8'), [`${IMG}a.webp`]: sha('2') }
    expect(verifyEntries(files, { files, templates: ['poster-a'] }, ledger, later)).toEqual([])
    expect(verifyEntries(files, { files, templates: ['poster-a'] }, ledger).join()).toMatch(
      /poster-a.json: SHA-256 differs from Dot's ledger/,
    )
  })

  it('checks manifest keys against the ledger as Dot hashes them (Python json.dumps, sorted keys)', () => {
    // sha256 of '{"a": [1, 2.5, "\\u00e9\\ud83d\\ude00"], "b": null, "c": true}'
    const value = { c: true, a: [1, 2.5, 'é😀'], b: null }
    expect(ledgerKeyDigest(value)).toBe(
      '723f24bcc5440fc563a55ef382473c17c503448f7e354bccf300c1281be96c34',
    )
    const rel = 'packages/templates/assets/manifest.json'
    const fragment = { field: 'assets', entries: { 'x.webp': value, 'y.webp': { kind: 'photo' } } }
    const keys = { [`${rel}#x.webp`]: ledgerKeyDigest(value) }
    expect(verifyKeys({ [rel]: fragment }, keys)).toEqual([
      `${rel}#y.webp: missing in Dot's ledger`,
    ])
    expect(verifyKeys({ [rel]: fragment }, { ...keys, [`${rel}#y.webp`]: sha('1') })).toEqual([
      `${rel}#y.webp: differs from Dot's ledger`,
    ])
  })

  it('reports template ids that differ from summary.json', () => {
    expect(verifyEntries(files, { files, templates: ['poster-b'] }).join()).toMatch(/differ/)
  })
})

describe('copying without overwriting', () => {
  it('copies new files, skips identical ones and reports collisions', () => {
    const have: Record<string, string> = {
      [`${IMG}same.webp`]: sha('2'),
      [`${T}poster-x.json`]: sha('0'),
    }
    const plan = planCopy(
      {
        [`${T}poster-a.json`]: sha('1'),
        [`${IMG}same.webp`]: sha('2'),
        [`${T}poster-x.json`]: sha('3'),
      },
      (rel) => have[rel] ?? null,
    )
    expect(plan).toEqual({
      new: [`${T}poster-a.json`],
      same: [`${IMG}same.webp`],
      collision: [`${T}poster-x.json`],
    })
  })

  it('adds manifest entries by key and writes nothing when a key collides', () => {
    const doc = { version: 1, assets: { 'a.webp': { kind: 'photo' } } }
    expect(
      mergeFragment(doc, { field: 'assets', entries: { 'b.webp': { kind: 'graphic' } } }),
    ).toEqual({
      added: ['b.webp'],
      same: [],
      collisions: [],
    })
    expect(Object.keys(doc.assets)).toEqual(['a.webp', 'b.webp'])
    const r = mergeFragment(doc, {
      field: 'assets',
      entries: { 'a.webp': { kind: 'illustration' }, 'c.webp': { kind: 'photo' } },
    })
    expect(r.collisions).toEqual(['a.webp'])
    expect(Object.keys(doc.assets)).toEqual(['a.webp', 'b.webp'])
  })
})

describe('deliveries of one batch in order', () => {
  it('keeps the last version of a file and lists what each delivery replaces', () => {
    const r = finalVersions([
      { seq: 12, entries: { [`${T}poster-a.json`]: sha('1'), [`${IMG}a.webp`]: sha('2') } },
      { seq: 13, entries: { [`${T}poster-a.json`]: sha('3'), [`${T}poster-b.json`]: sha('4') } },
      { seq: 14, entries: { [`${T}poster-a.json`]: sha('5') } },
    ])
    expect(r.final).toEqual({
      [`${T}poster-a.json`]: { seq: 14, sha: sha('5') },
      [`${IMG}a.webp`]: { seq: 12, sha: sha('2') },
      [`${T}poster-b.json`]: { seq: 13, sha: sha('4') },
    })
    expect(r.replaced).toEqual({ 13: [`${T}poster-a.json`], 14: [`${T}poster-a.json`] })
    expect([...r.later[12]]).toEqual([`${T}poster-a.json`])
    expect([...r.later[14]]).toEqual([])
  })

  it('merges json-additions key by key, a later delivery overriding an earlier one', () => {
    const rel = 'packages/templates/assets/manifest.json'
    const combined = combineFragments([
      { [rel]: { field: 'assets', entries: { 'a.webp': { v: 1 }, 'b.webp': { v: 1 } } } },
      { [rel]: { field: 'assets', entries: { 'a.webp': { v: 2 } } } },
    ])
    expect(combined).toEqual({
      [rel]: { field: 'assets', entries: { 'a.webp': { v: 2 }, 'b.webp': { v: 1 } } },
    })
    expect(() =>
      combineFragments([
        { [rel]: { field: 'assets', entries: {} } },
        { [rel]: { field: null, entries: {} } },
      ]),
    ).toThrow(/field/)
  })
})

describe('author format', () => {
  it.each([
    ['GPT-6 Astra xhigh', 'GPT 6 Astra xhigh'],
    ['gpt-6-astra xhigh', 'GPT 6 Astra xhigh'],
    ['GPT-6 Astra (configured xhigh)', 'GPT 6 Astra xhigh'],
    ['GPT-6 Astra; copy reviewed by GPT-6.1 Sol', 'GPT 6 Astra xhigh'],
    ['GPT-6.1 Sol max', 'GPT 6.1 Sol max'],
    ['GPT 6 Astra xhigh', 'GPT 6 Astra xhigh'],
    ['Opus 5.5 xhigh', 'Opus 5.5 xhigh'],
  ])('%s becomes %s, which the validator accepts', (from, to) => {
    expect(normalizeAuthor(from)).toBe(to)
    expect(authorProblem(to)).toBeNull()
  })

  it('leaves an author without a known effort for the validator to reject', () => {
    expect(authorProblem(normalizeAuthor('Some Model'))).not.toBeNull()
  })

  it('rewrites only the author in the template text', () => {
    const text =
      '{\n  "id": "poster-a",\n  "category": "poster",\n  "author": "GPT-6 Astra xhigh",\n  "name": "A"\n}\n'
    expect(rewriteAuthor(text, 'GPT 6 Astra xhigh')).toBe(
      text.replace('GPT-6 Astra', 'GPT 6 Astra'),
    )
  })
})

describe('unique element ids', () => {
  it('renames later repeats on a page to <id>-2, <id>-3, skipping taken names, and changes only ids', () => {
    const t = {
      id: 'poster-a',
      pages: [
        {
          id: 'p1',
          elements: [
            { id: 'h', type: 'text', text: 'the "id": "h" text' },
            { id: 'card', type: 'group', children: [{ id: 'h', type: 'text' }, { id: 'b' }] },
            { id: 'card', type: 'group', children: [{ id: 'h', type: 'text' }, { id: 'b' }] },
            { id: 'h-2', type: 'shape' },
          ],
        },
        { id: 'p2', elements: [{ id: 'h' }, { id: 'b' }] },
      ],
    }
    const text = JSON.stringify(t, null, 1)
    const r = uniqueElementIds(text)
    const out = JSON.parse(r.text)
    const ids = (els: any[]): string[] =>
      els.flatMap((e) => [e.id, ...(e.children ? ids(e.children) : [])])
    expect(ids(out.pages[0].elements)).toEqual([
      'h',
      'card',
      'h-3',
      'b',
      'card-2',
      'h-4',
      'b-2',
      'h-2',
    ])
    expect(ids(out.pages[1].elements)).toEqual(['h', 'b'])
    expect(out.pages[0].elements[0].text).toBe('the "id": "h" text')
    expect(r.renamed).toBe(4)
    expect(r.text.split('\n').length).toBe(text.split('\n').length)
    expect(uniqueElementIds(r.text)).toEqual({ text: r.text, renamed: 0 })
  })
})

describe("Dot's delivery report", () => {
  it('reads the picture subjects and the templates that are not fully restylable', () => {
    const report = [
      '交付报告 012',
      '本批 2 个模板按新要求做。',
      '配图主题（2 条）',
      'b140-g9001-01.webp\t港口夜景、灯笼',
      '- b140-g9002-01\tbakery counter, bread',
      '',
      '未完全可换风格（1 条）',
      'poster-harbour-night-g9001\t背景配图里画了纸纹和边框',
      'poster-unknown-g1\tnot delivered',
      '以上。',
    ].join('\n')
    const r = parseReportSections(report, {
      ids: new Set(['poster-harbour-night-g9001']),
      assets: new Set(['b140-g9001-01.webp', 'b140-g9002-01.webp']),
    })
    expect(r.subjects).toEqual([
      ['b140-g9001-01.webp', '港口夜景、灯笼'],
      ['b140-g9002-01.webp', 'bakery counter, bread'],
    ])
    expect(r.notRestylable).toEqual([['poster-harbour-night-g9001', '背景配图里画了纸纹和边框']])
  })

  it('reads past the count line under a heading, as in 017 ("共138条。每行：…")', () => {
    const report = [
      '配图主题',
      '共0条。每行：资产名<TAB>平实主题词。',
      '',
      '未完全可换风格',
      '共2条。每行：模板ID<TAB>具体原因。',
      'poster-a-g1\tPaper grain is part of the picture.',
      'poster-b-g2\t纸纹在配图里。',
    ].join('\n')
    expect(parseReportSections(report).notRestylable).toEqual([
      ['poster-a-g1', 'Paper grain is part of the picture.'],
      ['poster-b-g2', '纸纹在配图里。'],
    ])
  })
})

describe('palette (AUTHORING.md, Restylable templates rule 4)', () => {
  it('lists the fill, stroke and text colours missing from the palette, pictures exempt', () => {
    const t = {
      palette: ['#112233', '#FFEEDD'],
      pages: [
        {
          background: '#ffeedd',
          elements: [
            { id: 'a', type: 'text', color: '#FFFFFF', runs: [{ color: '#445566cc' }] },
            {
              id: 'b',
              type: 'shape',
              fill: { stops: [{ color: '#112233' }, { color: '#778899' }] },
              stroke: '#ffffff',
            },
            { id: 'c', type: 'image', fill: '#abcdef' },
            { id: 'g', type: 'group', children: [{ id: 'd', type: 'shape', fill: 'transparent' }] },
          ],
        },
      ],
    }
    expect(paletteGaps(t)).toEqual(['#FFFFFF', '#445566', '#778899'])
  })

  it('completes a palette past six colours', () => {
    const colours = ['#111111', '#222222', '#333333', '#444444', '#555555', '#666666']
    const t = {
      palette: colours,
      pages: [
        {
          elements: ['#777777', '#888888', '#999999', '#111111'].map((fill, i) => ({
            id: `e${i}`,
            type: 'shape',
            fill,
          })),
        },
      ],
    }
    expect(completedPalette(t)).toEqual([...colours, '#777777', '#888888', '#999999'])
    expect(completedPalette({ ...t, palette: completedPalette(t)! })).toBeNull()
  })
})

describe('old-standard checks', () => {
  const el = (o: Record<string, unknown>) => ({
    x: 0,
    y: 0,
    width: 10,
    height: 10,
    rotation: 0,
    opacity: 1,
    ...o,
  })
  const template = (elements: unknown[]) => ({ pages: [{ id: 'p1', elements }] })

  it('lists hand-drawn lines drawn as paths, not plain curves or native lines', () => {
    const wobble = 'M0 50 C5 40 10 60 15 48 S25 40 30 55 S45 42 50 50 S70 44 80 52 S95 46 100 50'
    const t = template([
      el({ id: 'wobble', type: 'shape', path: wobble, stroke: '#111111', fill: 'transparent' }),
      el({
        id: 'curve',
        type: 'shape',
        path: 'M0 50 C25 0 25 100 50 50 S75 0 100 50',
        stroke: '#111111',
        fill: 'transparent',
      }),
      el({
        id: 'native',
        type: 'shape',
        path: wobble,
        stroke: '#111111',
        fill: 'transparent',
        strokeKind: 'hand-drawn',
      }),
      el({ id: 'blob', type: 'shape', path: `${wobble} Z`, stroke: '#111111', fill: '#ffffff' }),
    ])
    expect(pathLines(t)).toEqual([{ page: 1, id: 'wobble' }])
  })

  it('lists decoration left without a kind, not content or what a kinded group covers', () => {
    const t = template([
      el({ id: 'title', type: 'text', role: 'title' }),
      el({ id: 'bar', type: 'shape', deco: 'accent' }),
      el({ id: 'blob', type: 'shape' }),
      el({
        id: 'g',
        type: 'group',
        deco: 'ornament',
        ornamentKind: 'corner',
        children: [el({ id: 'leaf', type: 'shape' })],
      }),
      el({ id: 'card', type: 'group', children: [el({ id: 'name', type: 'text', role: 'name' })] }),
    ])
    expect(decoGaps(t)).toEqual([{ page: 1, id: 'blob' }])
  })

  it('hints at decoration painted into a picture, ignoring negated sentences', () => {
    expect(
      bakedHints('Subject: a harbour at night. Warm paper grain, a decorative border of shells.'),
    ).toEqual(['paper grain', 'decorative border'])
    expect(bakedHints('Subject: bread. No ornaments, no decorative border, no lettering.')).toEqual(
      [],
    )
  })

  it('samples about 2 % of a delivery for the roles review, spread over categories, the same every run', () => {
    const ts = Array.from({ length: 1400 }, (_, i) => ({
      id: `t${String(i).padStart(4, '0')}`,
      category: ['presentation', 'website', 'mobile-app', 'poster'][i % 4],
    }))
    const a = rolesSample(ts)
    expect(a).toHaveLength(28)
    expect(new Set(a).size).toBe(28)
    expect(rolesSample([...ts].reverse())).toEqual(a)
    const cats = new Set(a.map((id) => ts.find((t) => t.id === id)!.category))
    expect(cats.size).toBe(4)
  })
})
