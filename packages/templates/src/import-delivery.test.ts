// SPDX-License-Identifier: MIT
// tools/import-delivery.mjs imports Dot's deliveries (IMPORT.md); these are the rules of its
// pure core: delivery files and merge notes, SHA-256 checks, no overwrite, the author
// format, the delivery report's lists and the old-standard checks.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import {
  bakedHints,
  combineFragments,
  decoGaps,
  deliveredI18nSources,
  deliveredTranslation,
  finalVersions,
  groupDeliveryFiles,
  mergeFragment,
  normalizeAuthor,
  parseMergeNote,
  isReportFile,
  parseLabel,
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
  compareLabels,
  insertEntries,
  mergeRelayout,
  relayoutProblems,
  sameJson,
  summaryNamesDelivery,
  verifyRelayout,
  verifyTranslations,
} from '../tools/import-delivery-core.mjs'
import { authorProblem } from '../scripts/validate-core.mjs'
import { navStateProblems } from '../scripts/validate-rules.mjs'
import { readFamilies } from '../scripts/build-translations.mjs'
import { needsFont } from '../scripts/translations-core.mjs'
import { sourceHash } from '../scripts/translation-sources.mjs'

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
    expect(groups.map((g) => g.label)).toEqual(['012', '013'])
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
    ).toThrow(/two deliveries numbered 012/)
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

describe('delivery report files', () => {
  it('reads the delivery report and the final report of a consolidated package', () => {
    expect(isReportFile('交付报告-N01.txt')).toBe(true)
    expect(isReportFile('最终报告-O.md')).toBe(true)
    expect(isReportFile('checks.json')).toBe(false)
    expect(isReportFile('TODO-dot-excerpt.md')).toBe(false)
  })
})

describe('delivery labels (packages A to E, G, N and O)', () => {
  it('reads series labels A01, B01, C01, D01, E01, G01, N01 and O01 beside the numbered form and orders by series, then number', () => {
    const groups = groupDeliveryFiles([
      'gladoffice-templates-delta-B01-20261028-100000.zip',
      'gladoffice-templates-delta-A10-20261024-100000.zip',
      'gladoffice-templates-delta-A02-20261022-100000.zip.part001',
      'gladoffice-templates-delta-A02-20261022-100000-合并说明.txt',
      'gladoffice-templates-delta-019-20261021-090000.zip',
      'gladoffice-templates-delta-A1-x.zip',
      'gladoffice-templates-delta-C02-20261027-023303-safe.zip',
      'gladoffice-templates-delta-C01-20261025-093505.zip',
      'gladoffice-templates-delta-D01-20261029-120000.zip',
      'gladoffice-templates-delta-E01-20261031-120000.zip',
      'gladoffice-templates-delta-E02-20261101-120000.zip',
      'gladoffice-templates-delta-F01-x.zip',
      'gladoffice-templates-delta-N01-20261102-081639.zip',
      'gladoffice-templates-delta-O01-consolidated.zip',
      'gladoffice-templates-delta-G01-20261102-120000.zip',
    ])
    expect(groups.map((g) => g.label)).toEqual([
      '019',
      'A02',
      'A10',
      'B01',
      'C01',
      'C02',
      'D01',
      'E01',
      'E02',
      'G01',
      'N01',
      'O01',
    ])
    expect(groups.map((g) => g.series)).toEqual([
      '',
      'A',
      'A',
      'B',
      'C',
      'C',
      'D',
      'E',
      'E',
      'G',
      'N',
      'O',
    ])
    expect(groups[1].parts).toHaveLength(1)
    expect(groups[1].note).toMatch(/合并说明/)
    expect(['E01', 'D01', 'C01', 'B01', 'A02', '019', 'A01'].sort(compareLabels)).toEqual([
      '019',
      'A01',
      'A02',
      'B01',
      'C01',
      'D01',
      'E01',
    ])
  })

  it("checks summary.json's delivery label: A01 as a string with its series, a number for the old form", () => {
    expect(summaryNamesDelivery({ delivery: 'A01', series: 'A' }, 'A01')).toBe(true)
    // a consolidated package (O01-O20 replayed into one zip) is staged as delivery O01
    expect(
      summaryNamesDelivery(
        { delivery: 'O01-O20-consolidated', series: 'O', packageType: 'consolidated' },
        'O01',
      ),
    ).toBe(true)
    expect(summaryNamesDelivery({ delivery: 'O01-O20-consolidated', series: 'O' }, 'O01')).toBe(
      false,
    )
    expect(parseLabel('O01')).toEqual({ label: 'O01', series: 'O', seq: 1 })
    expect(summaryNamesDelivery({ delivery: 'A02', series: 'A' }, 'A01')).toBe(false)
    expect(summaryNamesDelivery({ delivery: 'A01', series: 'B' }, 'A01')).toBe(false)
    expect(summaryNamesDelivery({ delivery: 1 }, 'A01')).toBe(false)
    expect(summaryNamesDelivery({ delivery: 12 }, '012')).toBe(true)
    expect(summaryNamesDelivery({ delivery: '012' }, '012')).toBe(true)
    expect(summaryNamesDelivery({ delivery: 13 }, '012')).toBe(false)
    expect(summaryNamesDelivery({}, 'B01')).toBe(true)
    expect(summaryNamesDelivery({ delivery: 'C02', series: 'C' }, 'C02')).toBe(true)
    expect(summaryNamesDelivery({ delivery: 'D01', series: 'D' }, 'D01')).toBe(true)
    expect(summaryNamesDelivery({ delivery: 'D01', series: 'C' }, 'D01')).toBe(false)
    expect(summaryNamesDelivery({ delivery: 'E01', series: 'E' }, 'E01')).toBe(true)
    expect(summaryNamesDelivery({ delivery: 'E01', series: 'D' }, 'E01')).toBe(false)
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
      { label: '012', entries: { [`${T}poster-a.json`]: sha('1'), [`${IMG}a.webp`]: sha('2') } },
      {
        label: '013',
        entries: { [`${T}poster-a.json`]: sha('3'), [`${T}poster-b.json`]: sha('4') },
      },
      { label: 'A01', entries: { [`${T}poster-a.json`]: sha('5') } },
    ])
    expect(r.final).toEqual({
      [`${T}poster-a.json`]: { label: 'A01', sha: sha('5') },
      [`${IMG}a.webp`]: { label: '012', sha: sha('2') },
      [`${T}poster-b.json`]: { label: '013', sha: sha('4') },
    })
    expect(r.replaced).toEqual({ '013': [`${T}poster-a.json`], A01: [`${T}poster-a.json`] })
    expect([...r.later['012']]).toEqual([`${T}poster-a.json`])
    expect([...r.later.A01]).toEqual([])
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
    ['Opus 5.5 xhigh', 'Claude Opus 5.5 xhigh'],
    ['Claude Opus 5.5 xhigh', 'Claude Opus 5.5 xhigh'],
  ])('%s becomes %s, which the validator accepts', (from, to) => {
    expect(normalizeAuthor(from)).toBe(to)
    expect(authorProblem(to)).toBeNull()
  })

  it('leaves an author without a known effort for the validator to reject', () => {
    expect(authorProblem(normalizeAuthor('Some Model'))).not.toBeNull()
    expect(authorProblem(normalizeAuthor('Opus 5.5'))).not.toBeNull()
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

// a small template as the relayout tests see it: p1 is listed for relayout, p2 is not
const page = (id: string, x: number, extra: object = {}) => ({
  id,
  elements: [
    { id: `${id}-title`, type: 'text', role: 'title', text: `Title ${id}`, x, y: 10 },
    { id: `${id}-pic`, type: 'image', role: 'picture', src: 'asset:bowl.webp', x: 0, y: 0 },
  ],
  notes: `Notes ${id}`,
  ...extra,
})
const tpl = (pages: object[], extra: object = {}) => ({
  id: 'presentation-x-g1',
  category: 'presentation',
  palette: ['#112233'],
  looks: ['split-layout'],
  tags: ['a'],
  pages,
  ...extra,
})
const manifest = {
  'bowl.webp': { kind: 'photo' },
  'bowl-cut.webp': { kind: 'photo', method: 'cutout', derivedFrom: 'bowl.webp' },
}

describe('relaid templates: the rules Dot checks, checked again', () => {
  const base = tpl([page('p1', 10), page('p2', 10)])

  it('accepts a new layout of a listed page that keeps texts, notes, ids and pictures (or their cut-outs)', () => {
    const p1 = page('p1', 300)
    p1.elements[1].src = 'asset:bowl-cut.webp'
    p1.elements.push({ id: 'p1-blob', type: 'shape', deco: 'shape', x: 5, y: 5 } as never)
    const next = tpl([p1, page('p2', 10)], { looks: [], palette: ['#112233', '#445566'] })
    expect(relayoutProblems(base, next, ['p1'], manifest)).toEqual({
      problems: [],
      changed: ['p1'],
    })
  })

  it('rejects an unlisted page, a changed text, notes, a lost picture, another order or another field', () => {
    const p1 = page('p1', 300)
    p1.elements[0].text = 'Another title'
    p1.notes = 'other notes'
    p1.elements.pop()
    const next = tpl([p1, page('p2', 99)], { tags: ['b'] })
    const r = relayoutProblems(base, next, ['p1'], manifest)
    expect(r.changed).toEqual(['p1', 'p2'])
    expect(r.problems.join('\n')).toMatch(/field "tags" changed/)
    expect(r.problems.join('\n')).toMatch(
      /page p1: texts or text element ids changed \(changed or gone: p1-title\)/,
    )
    expect(r.problems.join('\n')).toMatch(/page p1: speaker notes changed/)
    expect(r.problems.join('\n')).toMatch(/page p1: pictures no longer shown .*: bowl.webp/)
    expect(r.problems.join('\n')).toMatch(/page p2 changed but is not in the relayout list/)
    expect(
      relayoutProblems(base, tpl([page('p2', 10), page('p1', 10)]), ['p1'], manifest).problems,
    ).toEqual(['page ids or their order changed'])
  })

  it('checks relaid files against relayout.json, summary.json, the ids list, the relayout list and the ledger', () => {
    const rel = `${T}presentation-x-g1.json`
    const info = {
      template: 'presentation-x-g1',
      baseSha256: sha('0'),
      sha256: sha('1'),
      pagesChanged: ['p1'],
    }
    const relayout = { [rel]: info }
    const summary = { relayout, relayoutTemplates: ['presentation-x-g1'] }
    const list = new Map([['presentation-x-g1', ['p1', 'p3']]])
    const entries = { [rel]: sha('1') }
    expect(
      verifyRelayout(entries, relayout, summary, ['presentation-x-g1'], list, { [rel]: sha('1') }),
    ).toEqual([])
    const bad = verifyRelayout(
      { [rel]: sha('2'), [`${T}poster-y-g2.json`]: sha('3') },
      { [rel]: { ...info, pagesChanged: ['p1', 'p2'] } },
      summary,
      ['presentation-x-g1'],
      list,
      { [rel]: sha('1') },
    ).join('\n')
    expect(bad).toMatch(/relayout.json and summary.json `relayout` differ/)
    expect(bad).toMatch(/presentation-x-g1.json: SHA-256 differs from relayout\/relayout.json/)
    expect(bad).toMatch(/pages p2 are not in the relayout list/)
    expect(bad).toMatch(/presentation-x-g1.json: SHA-256 differs from Dot's ledger/)
    expect(bad).toMatch(/poster-y-g2.json: delivered but not in relayout\/relayout.json/)
    expect(bad).toMatch(/notes\/relayout-ids.txt \(1\) and the relaid templates \(2\) differ/)
    // a later delivery of the batch redoes the template: the ledger has only the last version
    expect(
      verifyRelayout(
        entries,
        relayout,
        summary,
        ['presentation-x-g1'],
        list,
        { [rel]: sha('9') },
        new Set([rel]),
      ),
    ).toEqual([])
    expect(
      verifyRelayout(
        entries,
        relayout,
        summary,
        ['presentation-x-g1'],
        new Map(),
        undefined,
      ).join(),
    ).toMatch(/is not in the relayout list/)
  })
})

describe('relaid templates: three-way merge per page', () => {
  const text = (t: object) => `${JSON.stringify(t, null, 2)}\n`
  const base = tpl([page('p1', 10), page('p2', 10), page('p3', 10)])
  const theirs = tpl([page('p1', 400), page('p2', 10), page('p3', 10)], {
    looks: [],
    palette: ['#112233', '#445566'],
  })

  it("takes Dot's relaid pages, looks and palette where ours still equals the base and keeps ours elsewhere", () => {
    // ours changed p2 (not relaid) and its tags since the base, in its own one-space format
    const ours = tpl([page('p1', 10), page('p2', 77), page('p3', 10)], { tags: ['a', 'b'] })
    const oursText = `${JSON.stringify(ours, null, 1)}\n`
    const r = mergeRelayout({
      baseText: text(base),
      theirsText: text(theirs),
      oursText,
      pagesChanged: ['p1'],
    })
    expect(r.conflicts).toEqual([])
    expect(r.took).toEqual(['page p1', 'looks', 'palette'])
    const merged = JSON.parse(r.text!)
    expect(
      sameJson(merged, {
        ...ours,
        pages: [theirs.pages[0], ours.pages[1], ours.pages[2]],
        looks: [],
        palette: theirs.palette,
      }),
    ).toBe(true)
    // ours' formatting is kept: Dot's page is written in ours' one-space indentation
    expect(r.text).toBe(`${JSON.stringify(merged, null, 1)}\n`)
  })

  it('reports a conflict when ours changed a page Dot relaid, and writes nothing', () => {
    const ours = tpl([page('p1', 55), page('p2', 10), page('p3', 10)])
    const r = mergeRelayout({
      baseText: text(base),
      theirsText: text(theirs),
      oursText: text(ours),
      pagesChanged: ['p1'],
    })
    expect(r.text).toBeNull()
    expect(r.conflicts).toEqual(['page p1: changed on our side since the base'])
  })

  it("puts our motion back on Dot's page when ours changed the page only in its motion", () => {
    const anim = { effect: 'rise', duration: 600 }
    const p1 = page('p1', 10, { transition: { effect: 'ink-wipe', duration: 1200 } })
    ;(p1.elements[0] as Record<string, unknown>).animation = anim
    ;(p1.elements[1] as Record<string, unknown>).link = { page: 'p2' }
    const ours = tpl([p1, page('p2', 10), page('p3', 10)], { motion: { family: 'dye-cloth' } })
    const r = mergeRelayout({
      baseText: text(base),
      theirsText: text(theirs),
      oursText: text(ours),
      pagesChanged: ['p1'],
    })
    expect(r.conflicts).toEqual([])
    expect(r.took).toContain('page p1 (our motion kept)')
    const merged = JSON.parse(r.text!)
    expect(merged.motion).toEqual({ family: 'dye-cloth' })
    expect(merged.pages[0].transition).toEqual({ effect: 'ink-wipe', duration: 1200 })
    // Dot's layout, our motion on the same element
    expect(merged.pages[0].elements[0]).toEqual({
      ...(theirs.pages[0] as { elements: object[] }).elements[0],
      animation: anim,
    })
    expect(merged.pages[0].elements[1].link).toEqual({ page: 'p2' })
    // a change beyond motion is still a conflict
    const moved = page('p1', 55)
    ;(moved.elements[0] as Record<string, unknown>).animation = anim
    const r2 = mergeRelayout({
      baseText: text(base),
      theirsText: text(theirs),
      oursText: text(tpl([moved, page('p2', 10), page('p3', 10)])),
      pagesChanged: ['p1'],
    })
    expect(r2.text).toBeNull()
    expect(r2.conflicts).toEqual(['page p1: changed on our side since the base'])
  })

  it('reports a conflict on looks or palette changed on both sides, and accepts an equal change', () => {
    const ours = tpl([page('p1', 10), page('p2', 10), page('p3', 10)], {
      palette: ['#112233', '#ABCDEF'],
      looks: [],
    })
    const r = mergeRelayout({
      baseText: text(base),
      theirsText: text(theirs),
      oursText: text(ours),
      pagesChanged: ['p1'],
    })
    expect(r.conflicts).toEqual(['palette: changed on our side since the base'])
  })

  it("adds a field ours lacks and drops one Dot dropped, in ours' text", () => {
    const noLooks = { ...base } as Record<string, unknown>
    delete noLooks.looks
    const dotDropped = { ...theirs } as Record<string, unknown>
    delete dotDropped.looks
    const r = mergeRelayout({
      baseText: text(base),
      theirsText: text(dotDropped),
      oursText: text(base),
      pagesChanged: ['p1'],
    })
    expect(JSON.parse(r.text!)).not.toHaveProperty('looks')
    expect(r.text).toBe(text({ ...noLooks, palette: theirs.palette, pages: dotDropped.pages }))
    const back = mergeRelayout({
      baseText: text(noLooks),
      theirsText: text(theirs),
      oursText: text(noLooks),
      pagesChanged: ['p1'],
    })
    expect(JSON.parse(back.text!).looks).toEqual([])
  })
})

describe('manifest records placed by the import', () => {
  const manifestText = `${JSON.stringify(
    {
      version: 1,
      assets: {
        'a.webp': { kind: 'photo', width: 10 },
        'bowl.webp': { kind: 'photo', width: 20 },
        'c.webp': { kind: 'graphic', width: 30 },
      },
    },
    null,
    2,
  )}\n`

  it('puts each cut-out record right after its original (IMAGES.md §13) and other records at the end, changing no other line', () => {
    const cutB = {
      kind: 'photo',
      method: 'cutout',
      derivedFrom: 'bowl.webp',
      cutoutBox: { x: 1, y: 2, width: 3, height: 4 },
    }
    const cutA = { ...cutB, cutoutBox: { x: 0, y: 0, width: 5, height: 5 } }
    const out = insertEntries(manifestText, 'assets', {
      'bowl-cut-b.webp': cutB,
      'new.webp': { kind: 'photo' },
      'bowl-cut-a.webp': cutA,
    })
    expect(Object.keys(JSON.parse(out).assets)).toEqual([
      'a.webp',
      'bowl.webp',
      'bowl-cut-b.webp',
      'bowl-cut-a.webp',
      'c.webp',
      'new.webp',
    ])
    // the result is the file as JSON.stringify(…, 2) writes it: every old line kept
    expect(out).toBe(`${JSON.stringify(JSON.parse(out), null, 2)}\n`)
    const old = manifestText.split('\n')
    expect(old.every((l) => out.split('\n').includes(l))).toBe(true)
  })

  it('refuses a key that is already there', () => {
    expect(() => insertEntries(manifestText, 'assets', { 'a.webp': { kind: 'photo' } })).toThrow(
      /already/,
    )
  })

  it('adds keys to a top-level map (remakes) at the end', () => {
    const remakes = `{\n  "old-a": "new-a"\n}\n`
    expect(insertEntries(remakes, null, { 'old-b': 'new-b' })).toBe(
      `{\n  "old-a": "new-a",\n  "old-b": "new-b"\n}\n`,
    )
  })
})

describe("Dot's delivery report: packages A and B", () => {
  it('reads "未完全可换设计" with a bare template id or one with a reason', () => {
    const report = [
      '未完全可换设计（2 条）',
      'presentation-x-g1',
      '- presentation-y-g2\t纸纹画在配图里',
      '以上。',
      'presentation-z-g3',
    ].join('\n')
    expect(parseReportSections(report).notRestylable).toEqual([
      ['presentation-x-g1', ''],
      ['presentation-y-g2', '纸纹画在配图里'],
    ])
  })

  it('reads "未完全可换设计" after a long heading or an introductory sentence (D01, D02)', () => {
    const long = [
      '需要 Tom 抠图：无。',
      '未完全可换设计（对象内部的固有材质仍是栅格；原生文字、数据、页面色块、可编辑线和布局不因此变成图片）：',
      'presentation-x-g1\t插画内部材质不可逐项换色。',
      '配图主题：本次新图记录的prompt均含精确的“Subject:”，没有需补列的无Subject图片。',
    ].join('\n')
    expect(parseReportSections(long)).toEqual({
      subjects: [],
      notRestylable: [['presentation-x-g1', '插画内部材质不可逐项换色。']],
      cutouts: [],
    })
    const intro = [
      '需要 Tom 抠图',
      '无，限定于本次模板最终现用素材。',
      '特别披露三张：',
      'website-y-g2\thome/rope\trope-cut.webp',
      '',
      '未完全可换设计',
      '以下每行是模板ID与原因：',
      'website-y-g2\t图内材质可整体换图。',
      '证据：notes/g2/result.md。',
      'website-z-g3\tnot listed',
    ].join('\n')
    expect(parseReportSections(intro)).toEqual({
      subjects: [],
      notRestylable: [['website-y-g2', '图内材质可整体换图。']],
      cutouts: [],
    })
  })

  it('reads "需要 Tom 抠图": template, page, element and picture in any separator', () => {
    const report = [
      '需要 Tom 抠图（3 条）',
      'presentation-x-g1\tp3\tp3-pic\tbowl.webp\tlite 模型丢了碗沿',
      '- 模板 presentation-y-g2，页面 cover，元素 hero：tray.webp（破洞）',
      'kettle.webp | presentation-z-g3 | p2 | p2-img',
      '交付说明结束。',
      'presentation-w-g4\tp1\tx\tw.webp',
    ].join('\n')
    const ids = new Set([
      'presentation-x-g1',
      'presentation-y-g2',
      'presentation-z-g3',
      'presentation-w-g4',
    ])
    const cutouts = parseReportSections(report, { ids }).cutouts
    expect(cutouts[0].line).toBe('presentation-x-g1\tp3\tp3-pic\tbowl.webp\tlite 模型丢了碗沿')
    expect(
      cutouts.map(({ template, page, element, picture }) => ({ template, page, element, picture })),
    ).toEqual([
      { template: 'presentation-x-g1', page: 'p3', element: 'p3-pic', picture: 'bowl.webp' },
      { template: 'presentation-y-g2', page: 'cover', element: 'hero', picture: 'tray.webp' },
      { template: 'presentation-z-g3', page: 'p2', element: 'p2-img', picture: 'kettle.webp' },
    ])
  })
})

describe('translations delivered with new templates (package B)', () => {
  const rel = 'packages/templates/translations/fr/poster-a-g30001.json'

  it('accepts translation files of delivered templates that match summary.json and the ledger', () => {
    const entries = { [rel]: sha('1') }
    expect(
      verifyTranslations(entries, { translations: entries }, new Set(['poster-a-g30001']), entries),
    ).toEqual([])
  })

  it('rejects zh-TW, a template the batch does not deliver, a changed or unlisted file', () => {
    const tw = 'packages/templates/translations/zh-TW/poster-a-g30001.json'
    const other = 'packages/templates/translations/fr/poster-old-g1.json'
    const problems = verifyTranslations(
      { [rel]: sha('2'), [tw]: sha('3'), [other]: sha('4') },
      { translations: { [rel]: sha('1'), [other]: sha('4') } },
      new Set(['poster-a-g30001']),
      { [rel]: sha('1'), [other]: sha('4') },
    ).join('\n')
    expect(problems).toMatch(/fr\/poster-a-g30001.json: SHA-256 differs from summary.json/)
    expect(problems).toMatch(
      /zh-TW\/poster-a-g30001.json: not a translation file a delivery may write/,
    )
    expect(problems).toMatch(
      /poster-old-g1.json: a translation of a template the batch does not deliver/,
    )
    expect(problems).toMatch(/fr\/poster-a-g30001.json: SHA-256 differs from Dot's ledger/)
  })
})

describe('websites made before the nav-state rule (the nav step)', () => {
  // a delivered two-page site: plain topbar links, the active one underlined and marked by
  // a drawn line under it, as Dot's base had them
  const link = (id: string, x: number, page: string, active: boolean) => ({
    id,
    type: 'text',
    role: 'nav',
    x,
    y: 20,
    width: 80,
    height: 20,
    fontSize: 14,
    color: '#222222',
    text: id,
    link: { page },
    ...(active ? { underline: true, fontWeight: 700 } : {}),
  })
  const site = () => ({
    id: 'website-delivered-g30999',
    category: 'website',
    palette: ['#222222', '#c0392b', '#ffffff'],
    pages: ['home', 'work'].map((pid) => ({
      id: pid,
      elements: [
        {
          id: 'bg',
          type: 'shape',
          shape: 'rect',
          x: 0,
          y: 0,
          width: 1440,
          height: 900,
          fill: '#ffffff',
        },
        {
          id: 'top',
          type: 'group',
          x: 0,
          y: 0,
          width: 1440,
          height: 60,
          children: [
            link('nav-home', 100, 'home', pid === 'home'),
            link('nav-work', 200, 'work', pid === 'work'),
            {
              id: 'active-line',
              type: 'line',
              x: pid === 'home' ? 100 : 200,
              y: 42,
              width: 80,
              height: 0,
              stroke: '#c0392b',
              strokeWidth: 2,
            },
          ],
        },
      ],
    })),
  })

  it('gives every topbar link a nav state the validator accepts, active only on its own page', async () => {
    const { applyNavStates, readRaw } = await import('../tools/nav-states.mjs')
    const t = site()
    expect(navStateProblems(t).length).toBeGreaterThan(0)
    const out = readRaw(JSON.stringify(t))
    expect(applyNavStates(t, out)).toBeTruthy()
    expect(navStateProblems(out)).toEqual([])
    const top = (p: number) => out.pages[p].elements[1].children
    expect(top(0).find((e: any) => e.id === 'nav-home').navState.active).toBe(true)
    expect(top(0).find((e: any) => e.id === 'nav-work').navState.active).toBeUndefined()
    expect(top(1).find((e: any) => e.id === 'nav-work').navState.active).toBe(true)
    expect(top(0).some((e: any) => e.id === 'active-line')).toBe(false)
  })
})

describe("Dot's translations of new templates (the translations step)", () => {
  const families = readFamilies()
  const template = {
    id: 'presentation-tea-g30999',
    pages: [
      {
        id: 'p1',
        elements: [
          { id: 'title', type: 'text', text: '三个问题', fontFamily: 'Noto Sans SC' },
          { id: 'count', type: 'text', text: '3', fontFamily: 'Noto Sans SC' },
          { id: 'note', type: 'text', text: '茶', fontFamily: 'Noto Sans SC' },
        ],
      },
    ],
  }

  it('gives a text a hosted family that draws it where the one named cannot, as apply does', () => {
    const tr = {
      texts: { 'p1/title': 'Tres preguntas', 'p1/count': '3', 'p1/note': 'Té' },
      fonts: { 'p1/note': 'Lora' },
      sizes: { 'p1/title': 40 },
    }
    const r = deliveredTranslation(template, tr, 'es', 'zh', families)!
    expect(r.hold).toBeUndefined()
    const fonts = r.translation.fonts
    expect(Object.keys(fonts).sort()).toEqual(['p1/count', 'p1/note', 'p1/title'])
    // Dot's own choice stays where it draws the text
    expect(fonts['p1/note']).toBe('Lora')
    for (const [key, text] of Object.entries(tr.texts))
      expect(needsFont(fonts[key], text, 'es', families), key).toBe(false)
    expect(r.translation.texts).toEqual(tr.texts)
    expect(r.translation.sizes).toEqual(tr.sizes)
  })

  it('leaves a translation whose fonts already draw every text unchanged', () => {
    const tr = {
      texts: { 'p1/title': 'Tres preguntas' },
      fonts: { 'p1/title': 'Noto Sans' },
      source: { 'p1/title': sourceHash('三个问题') },
    }
    expect(deliveredTranslation(template, tr, 'es', 'zh', families)).toBeNull()
  })

  it("import from a Dot delivery records the delivery's English source", () => {
    // a delivery without hashes: the delivered template's text is what Dot translated
    const tr = {
      texts: { 'p1/title': 'Tres preguntas' },
      fonts: { 'p1/title': 'Noto Sans' },
      name: 'Tres preguntas',
    }
    const r = deliveredTranslation(
      { ...template, name: 'Three questions' },
      tr,
      'es',
      'zh',
      families,
    )!
    expect(r.translation).toEqual({
      ...tr,
      source: {
        'p1/title': sourceHash('三个问题'),
        'p1/note': sourceHash('茶'),
        name: sourceHash('Three questions'),
      },
    })
    expect(Object.keys(r.translation).at(-1)).toBe('source')
    // a delivery that brings its hashes keeps them
    const own = {
      ...tr,
      texts: { ...tr.texts, 'p1/note': 'Té' },
      source: { 'p1/title': 'abcd0123' },
    }
    expect(deliveredTranslation(template, own, 'es', 'zh', families)!.translation.source).toEqual({
      'p1/title': 'abcd0123',
    })
  })

  it('holds back a file without texts and a file in the template’s own language', () => {
    const meta = { name: '三个问题', tags: ['茶'], description: '…' }
    expect(deliveredTranslation(template, meta, 'es', 'zh', families)?.hold).toMatch(/no texts/)
    const own = { texts: { 'p1/title': '三个问题。' } }
    expect(deliveredTranslation(template, own, 'zh', 'zh', families)?.hold).toMatch(
      /template's own language/,
    )
  })
})

describe("the source hashes of a delivered template's i18n (the translations step)", () => {
  const english = { name: 'Three Questions', description: 'A tea talk.', tags: ['tea', 'talk'] }
  const hashes = (t: { name: string; description: string; tags: string[] }) => ({
    name: sourceHash(t.name),
    description: sourceHash(t.description),
    tags: sourceHash(t.tags.join('\n')),
  })
  const delivered = (i18n: Record<string, object>) => ({
    id: 'poster-tea-g30998',
    ...english,
    i18n,
  })

  it("import from a Dot delivery records the English of the template's i18n", () => {
    const fr = { name: 'Trois questions', description: 'Un thé.', tags: ['thé', 'causerie'] }
    const zh = { name: '三个问题', description: '茶话。', tags: ['茶', '谈话'] }
    // a new template: Dot's hashes are kept, an entry without them gets the delivered English;
    // the English entry and a pending one record none
    const fresh = delivered({
      fr,
      zh: { ...zh, source: { name: 'abcd0123' } },
      en: english,
      it: { name: 'EN: Three Questions', tags: ['EN: tea'] },
    })
    expect(deliveredI18nSources(fresh)).toEqual({ fr: hashes(english) })
    expect(deliveredI18nSources(delivered({ zh: { ...zh, source: hashes(english) } }))).toEqual({})

    // a relaid template whose i18n Dot did not bring hashes for: ours stay for the values
    // Dot left as they were, a value Dot changed gets the delivered English
    const ours = delivered({
      fr: { ...fr, source: { name: 'feed0001', description: 'feed0002', tags: 'feed0003' } },
      zh: { ...zh, source: { name: 'feed0004' } },
    })
    const relaid = delivered({ fr: { ...fr, name: 'Trois questions de thé' }, zh })
    expect(deliveredI18nSources(relaid, ours)).toEqual({
      fr: { name: sourceHash('Three Questions'), description: 'feed0002', tags: 'feed0003' },
      zh: {
        name: 'feed0004',
        description: sourceHash('A tea talk.'),
        tags: sourceHash('tea\ntalk'),
      },
    })
  })
})

it('checks the package budget before unpacking a template delta', () => {
  const dir = mkdtempSync(join(tmpdir(), 'template-delta-'))
  try {
    const file = join(dir, 'gladoffice-templates-delta-013-sample.zip')
    const parts = Object.fromEntries(
      Array.from({ length: 10_001 }, (_, i) => [`notes/${i}.txt`, new Uint8Array()]),
    )
    writeFileSync(file, zipSync(parts, { level: 0 }))
    const result = spawnSync(
      process.execPath,
      [
        join(__dirname, '../tools/import-delivery.mjs'),
        file,
        '--work',
        join(dir, 'work'),
        '--until',
        'unpack',
      ],
      { encoding: 'utf8' },
    )
    expect(result.status).toBe(1)
    expect(result.stderr + result.stdout).toMatch(/10001 parts exceeds/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
