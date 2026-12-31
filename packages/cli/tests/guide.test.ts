// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { describe, expect, it } from 'vitest'
import { OP_DOCS } from '@gladoffice/pptx-ops/op-docs'
import { fingerprint, signatureFromSchema } from '../src/op-catalog'
import { SHEET_OP_GROUPS, sheetCatalog } from '../src/formats/xlsx-catalog'
import { SUPPORTED_DSL_OPS } from '../src/formats/xlsx-dsl'
import { REFUSED_DSL_OPS } from '../src/formats/xlsx-gateway-ops'
import { FILE_OPS } from '../src/formats/pptx-file-ops'
import { DESIGN_GUIDE } from '@gladoffice/artboard/agent/design-guide'
import {
  VIDEO_MOTION_GUIDE,
  VIDEO_RECIPES_GUIDE,
} from '@gladoffice/artboard/agent/video-motion-guide'
import { keyframesGuide } from '@gladoffice/artboard/agent/keyframes-guide'
import { FLY_THROUGH_GUIDE } from '@gladoffice/artboard/agent/fly-through-ops'
import { VIDEO_EXPLAINER_GUIDE } from '@gladoffice/artboard/agent/video-explainer-guide'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { run, tempDir } from './helpers'

describe('op catalogs', () => {
  it('lists every supported sheet op in exactly one group and every refused op as unavailable', () => {
    const grouped = Object.values(SHEET_OP_GROUPS).flat()
    expect([...grouped].sort()).toEqual([...SUPPORTED_DSL_OPS].sort())
    expect(new Set(grouped).size).toBe(grouped.length)
    const catalog = sheetCatalog()
    for (const op of SUPPORTED_DSL_OPS) {
      const entry = catalog.ops.find((e) => e.op === op)!
      expect(entry.available).toBeUndefined()
      expect(entry.schema?.properties?.op?.const).toBe(op)
      expect(entry.schema?.properties).not.toHaveProperty('sheetId')
    }
    for (const op of Object.keys(REFUSED_DSL_OPS)) {
      expect(catalog.ops.find((e) => e.op === op)).toMatchObject({ available: false })
    }
    expect(catalog.fingerprint).toMatch(/^[0-9a-f]{12}$/)
    expect(catalog.fingerprint).toBe(sheetCatalog().fingerprint)
  })

  it('lists the picture ops with a local file path for bytes', async () => {
    const one = (await run(['guide', 'slides', 'addPicture', '--json'])).json().detail
    expect(one).toMatchObject({ op: 'addPicture', group: 'insert' })
    expect(one.signature).toContain('bytes:path')
    const group = await run(['guide', 'slides', 'insert'])
    expect(group.stdout).toContain('### addPicture\n')
    expect(group.stdout).not.toContain('insert_web_image')
    expect(group.stdout).not.toContain('replace_image')
    // a video or sound takes a local file too (SL6)
    expect(group.stdout).toContain('### addMedia\n')
  })

  it('a slides group guide has the ops its catalogue lists and no other', async () => {
    const { groups } = (await run(['guide', 'slides', '--json'])).json().detail
    for (const { name, ops } of groups as { name: string; ops: string[] }[]) {
      const guide = (await run(['guide', 'slides', name])).stdout
      const shown = [...guide.matchAll(/^### (.+)$/gm)].map((m) => m[1]!)
      // these are the CLI's own, with no block in the engine's guide
      const own = ['importDesignMd', 'setDocumentInfo', 'writeTexts']
      const documented = ops.filter((op) => !own.includes(op))
      expect(shown.sort(), name).toEqual(documented.sort())
    }
  })

  it("the paint bucket's coordinates show their lower bound in the compact signature", async () => {
    const group = (await run(['guide', 'image', 'pixel'])).stdout
    const bucket = group.split('\n').find((line) => /^\s*bucket\b/.test(line))
    expect(bucket).toContain('x: n(≥0 px)')
    expect(bucket).toContain('y: n(≥0 px)')
  })

  it('renders signatures from a schema', () => {
    const sig = signatureFromSchema({
      type: 'object',
      properties: {
        op: { const: 'x' },
        range: { type: 'string' },
        count: { type: 'integer' },
        order: { enum: ['asc', 'desc'] },
        values: { type: 'array', items: { anyOf: [{ type: 'string' }, { type: 'null' }] } },
        on: { anyOf: [{ type: 'boolean' }, { type: 'null' }] },
        colors: { type: 'object', additionalProperties: { type: 'string' } },
      },
      required: ['op', 'range'],
    })
    expect(sig).toBe(
      '{range, count?: n, order?: asc|desc, values?: [string|null], on?: bool|null, colors?: {"<key>": string}}',
    )
    expect(fingerprint({ b: 1, a: [2] })).toBe(fingerprint({ a: [2], b: 1 }))
    // a number shows its range and the unit its description names
    const ranged = signatureFromSchema({
      type: 'object',
      properties: {
        gainDb: { type: 'number', minimum: -60, maximum: 12, description: 'dB, default 0' },
        from: { type: 'number', minimum: 0, description: 'start, seconds' },
        pan: { type: 'number', description: '-1 to 1 fraction, 0 = centre' },
        page: { anyOf: [{ type: 'integer', minimum: 0 }, { type: 'string' }] },
      },
    })
    expect(ranged).toBe(
      '{gainDb?: n(-60..12 dB), from?: n(≥0 seconds), pan?: n(-1..1 fraction), page?: n(≥0)|string}',
    )
  })

  it('prints the sheets guide from the schema, one group, or one op with its schema', async () => {
    const all = await run(['guide', 'sheets'])
    expect(all.code).toBe(0)
    for (const op of SUPPORTED_DSL_OPS) expect(all.stdout).toContain(`  ${op} `)
    expect(all.stdout).toContain('refreshPivot — not available headless')
    expect(all.stdout).toContain('format: {bold?: bool|null')
    const layout = await run(['guide', 'sheets', 'layout'])
    expect(layout.stdout).toContain('setFreeze')
    expect(layout.stdout).not.toContain('setCell')
    const one = await run(['guide', 'sheets', 'sortRange', '--json'])
    const d = one.json().detail
    expect(d.op).toBe('sortRange')
    expect(d.schema.properties.order.enum).toEqual(['asc', 'desc'])
    expect(d.schema.required).toEqual(['op', 'range', 'byColumn', 'order'])
    const copy = (await run(['guide', 'sheets', 'copyRange', '--json'])).json().detail
    expect(copy.schema.properties).toHaveProperty('sourceSheet')
    expect(copy.schema.required).not.toContain('sourceSheetId')
    expect(copy.schema.required).not.toContain('sheetId')
    const chart = (await run(['guide', 'sheets', 'editChart', '--json'])).json().detail
    expect(chart.schema.properties.seriesData.items.properties).toHaveProperty('sheet')
    const json = await run(['guide', 'sheets', '--json'])
    expect(json.json().detail.ops.length).toBe(sheetCatalog().ops.length)
    expect(json.json().detail.fingerprint).toBe(sheetCatalog().fingerprint)
    const typo = await run(['guide', 'sheets', 'set_cel', '--json'])
    expect(typo.code).toBe(1)
    expect(typo.json()).toMatchObject({
      code: 'invalid_argument',
      suggestion: 'did you mean setCell?',
    })
  })

  it('music and sheets guides return canonical entries for the former op names', async () => {
    for (const [domain, former, op] of [
      ['music', 'add_track', 'addTrack'],
      ['sheets', 'set_cell', 'setCell'],
    ] as const) {
      const result = await run(['guide', domain, former, '--json'])
      expect(result.code, result.stdout).toBe(0)
      expect(result.json().detail).toMatchObject({ op, aliases: [former] })
    }
  })

  it('exposes the slides ops as a catalog and prints a single op', async () => {
    const json = await run(['guide', 'slides', '--json'])
    const detail = json.json().detail
    // the app's callable ops and the picture ops that take a file in the CLI
    const callable = Object.entries(OP_DOCS)
      .filter(([n, d]) => (d.aiCallable !== false || FILE_OPS[n]) && !d.pending)
      .map(([n]) => n)
    // and a DESIGN.md, which the CLI turns into applyTheme (stylepick.md 8.1), and the file's
    // Info and texts, which slides apply writes (document-info.md, translate-document.md)
    expect(detail.ops.map((e: { op: string }) => e.op).sort()).toEqual(
      [...callable, 'importDesignMd', 'setDocumentInfo', 'writeTexts'].sort(),
    )
    const one = await run(['guide', 'slides', 'setText'])
    expect(one.code).toBe(0)
    expect(one.stdout).toContain(`  setText ${OP_DOCS.setText!.sig}`)
    expect(one.stdout).toContain(OP_DOCS.setText!.body.slice(0, 40))
  })

  it('no slides guide or op usage names edit_chart', async () => {
    // docs/spec/agent-editors.md, Slides charts and tables for outside agents
    for (const topic of [[], ['table'], ['insert'], ['setChart'], ['design'], ['spec']]) {
      const r = await run(['guide', 'slides', ...topic])
      expect(r.code).toBe(0)
      expect(r.stdout).not.toContain('edit_chart')
    }
    const table = await run(['guide', 'slides', 'table'])
    expect(table.stdout).toContain('### setChart')
    expect(table.stdout).toContain('fontSize')
    for (const [name, doc] of Object.entries(OP_DOCS)) {
      expect(`${name} ${doc.sig} ${doc.body}`).not.toContain('edit_chart')
    }
  })

  it('builds the docs catalog from the op registry and the tool schemas', async () => {
    const json = await run(['guide', 'docs', '--json'])
    expect(json.code).toBe(0)
    const detail = json.json().detail
    expect(detail.groups.map((g: { name: string }) => g.name)).toEqual([
      'block',
      'content',
      'references',
    ])
    const byName = new Map(detail.ops.map((e: { op: string }) => [e.op, e]))
    expect(byName.get('findReplace')).toMatchObject({ group: 'block', target: 'optional' })
    expect((byName.get('findReplace') as { keys: string[] }).keys).toContain('replace')
    expect((byName.get('setFont') as { signature: string }).signature).not.toContain('"setFont"')
    const hf = byName.get('setHeaderFooter') as { group: string; signature: string }
    expect(hf.group).toBe('content')
    expect(hf.signature.replace(/\s+/g, ' ')).toBe(
      '{ kind: header|footer, text?, view?: default|first|even, section?: n(≥0 0-based), linkToPrevious?: bool, off?: bool, image?, align?: left|center|right, font?: {} }',
    )
    expect(
      (byName.get('insertContent') as { schema: any }).schema.properties.afterBlockIndex
        .description,
    ).toContain('end of document')
    expect((byName.get('insertImage') as { schema: any }).schema.properties).toHaveProperty(
      'afterBlockIndex',
    )
    const text = await run(['guide', 'docs', 'content'])
    expect(text.stdout).toContain('insertChart {\n    kind: bar|line|pie,')
    expect(text.stdout).toContain('Only these tags are allowed')
    expect(text.stdout).not.toContain('setFont')
  })

  it('prints fingerprints for all domains', async () => {
    const fp = await run(['guide', '--fingerprint', '--json'])
    expect(fp.code).toBe(0)
    const { fingerprints } = fp.json().detail
    expect(Object.keys(fingerprints)).toEqual([
      'slides',
      'docs',
      'sheets',
      'design',
      'text',
      'music',
      // 3d only with the 3D switch on (guide-features.test.ts; model3d.test.ts turns it on)
      'svg',
      'audio',
      'subtitles',
      'image',
      'pdf',
    ])
    for (const v of Object.values(fingerprints)) expect(v).toMatch(/^[0-9a-f]{12}$/)
    const typo = await run(['guide', 'sheet', '--fingerprint', '--json'])
    expect(typo.code).toBe(1)
    expect(typo.json().code).toBe('invalid_argument')
  })
})

describe('guide navigation', () => {
  it('guide help points to the installed topics and explains the bundled language', async () => {
    const help = await run(['guide', '--help'])
    expect(help.stdout).toContain('Run `gladoffice guide` for the topics')
    expect(help.stdout).toContain('the package includes only English style data')
    const index = await run(['guide'])
    expect(index.stdout).toMatch(/^ {2}design: .*; also .*video-recipes.*keyframes/m)
    expect((await run(['guide', 'design', 'keyframes'])).stdout).toContain(keyframesGuide())
  })

  it('guide without a domain lists every domain with its groups', async () => {
    const r = await run(['guide'])
    expect(r.code).toBe(0)
    expect(r.stdout).not.toMatch(/paged documents|CAD drawings/)
    expect(r.stdout).toContain('docs: block, content')
    expect(r.stdout).toContain(
      'audio: edit, sound, level, repair, time, space, channels, labels, tracks',
    )
    expect(r.stdout).toContain('subtitles: cues, timing')
    expect(r.stdout).toMatch(/^ {2}slides: .*; also design, spec$/m)
    expect(r.stdout).toContain('"12pt"')
    expect(r.stdout).toContain('n(-60..12 dB)')
    expect(r.stdout).toMatch(/^ {2}export: what each file becomes/m)
  })

  it('the 3D guide is hidden with the 3D switch off', async () => {
    expect((await run(['guide'])).stdout).not.toMatch(/^ {2}3d:/m)
    const r = await run(['guide', '3d', '--json'])
    expect(r.code).toBe(1)
    expect(r.json().message).not.toContain('3d')
  })
})

describe('guides on the command line', () => {
  it('the Music and Audio render examples turn a score into a WAV and then an MP3', async () => {
    const cwd = tempDir()
    expect((await run(['music', 'create', '--out', 'song.gladmusic'], { cwd })).code).toBe(0)
    for (const domain of ['music', 'audio']) {
      const guide = await run(['guide', domain])
      const example = guide.stdout.match(/`gladoffice ((?:music|audio) render [^`]+)`/)![1]!
      const rendered = await run(example.split(' '), { cwd })
      expect(rendered.code, rendered.stderr).toBe(0)
    }
    expect(readFileSync(join(cwd, 'sound.mp3')).length).toBeGreaterThan(0)
  })

  it('name only commands the CLI has (no capabilities, search or image)', async () => {
    const { defaultRegistry } = await import('../src/cli')
    const registry = defaultRegistry()
    const guides: string[][] = [
      ['docs'],
      ['sheets'],
      ['slides'],
      ['design'],
      ['text'],
      ['music'],
      ['svg'],
      ['svg', 'bones'],
      ['audio'],
      ['subtitles'],
      ['slides', 'design'],
      ['slides', 'spec'],
      ['design', 'check'],
      ['design', 'design'],
      ['design', 'video-motion'],
      ['design', 'video-recipes'],
      ['design', 'fly-through-recipes'],
      ['design', 'keyframes'],
      ['design', 'video-explainer'],
    ]
    const missing: string[] = []
    for (const guide of guides) {
      const r = await run(['guide', ...guide, '--json'])
      const text = r.json().summary as string
      for (const m of text.matchAll(/`gladoffice ([a-z][\w-]*)/g))
        if (!registry.get(m[1]!)) missing.push(`guide ${guide.join(' ')}: gladoffice ${m[1]}`)
    }
    expect(missing).toEqual([])
  })
})

// docs/spec/ai.md, Design rules: the full design guide, read on demand for a new design
describe('the full design guide', () => {
  it('guide design design returns the full design guide', async () => {
    const r = await run(['guide', 'design', 'design', '--json'])
    expect(r.json().summary).toBe(DESIGN_GUIDE)
    expect((await run(['guide', 'design'])).stdout).toContain('`gladoffice guide design design`')
  })

  it('guide design video-motion returns the video motion guide', async () => {
    const r = await run(['guide', 'design', 'video-motion', '--json'])
    expect(r.json().summary).toBe(VIDEO_MOTION_GUIDE)
    expect((await run(['guide', 'design'])).stdout).toContain(
      '`gladoffice guide design video-motion`',
    )
  })

  it('guide design video-recipes returns the recipes guide', async () => {
    const r = await run(['guide', 'design', 'video-recipes', '--json'])
    expect(r.json().summary).toBe(VIDEO_RECIPES_GUIDE)
  })

  it('guide design fly-through-recipes returns the fly-through recipes', async () => {
    const r = await run(['guide', 'design', 'fly-through-recipes', '--json'])
    expect(r.json().summary).toBe(FLY_THROUGH_GUIDE)
    expect(FLY_THROUGH_GUIDE).toContain('Recipes:')
    // `guide design flyThrough` stays the op listing, which names the topic
    expect((await run(['guide', 'design', 'flyThrough'])).stdout).toContain('fly-through-recipes')
  })

  it('guide design video-explainer returns the explainer guide', async () => {
    const r = await run(['guide', 'design', 'video-explainer', '--json'])
    expect(r.json().summary).toBe(VIDEO_EXPLAINER_GUIDE)
  })

  it('guide design keyframes returns the keyframes reference', async () => {
    const r = await run(['guide', 'design', 'keyframes', '--json'])
    expect(r.json().summary).toBe(keyframesGuide())
    expect((await run(['guide', 'design'])).stdout).toContain('`gladoffice guide design keyframes`')
  })

  it('guide slides design points to the full design guide first', async () => {
    expect((await run(['guide', 'slides', 'design'])).stdout).toContain(
      'First read the full design guide, `gladoffice guide design design`',
    )
  })
})
