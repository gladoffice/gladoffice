// SPDX-License-Identifier: Apache-2.0
// SVG drawings from the command line and over MCP (docs/spec/svg-editor.md, AI: Outside agents).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { PNG } from 'pngjs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { applySvgOps } from '@gladoffice/svg/agent-ops'
import { boneWorldMatrices, poseAt } from '@gladoffice/svg/bones/pose'
import { applyMatrix } from '@gladoffice/svg/model/geometry'
import { createBlankProject } from '@gladoffice/svg/model/factories'
import type { Project } from '@gladoffice/svg/model/types'
import { defaultRegistry } from '../src/cli'
import { ensureDom } from '../src/dom'
import { svgTracer } from '../src/formats/svg-trace'
import { createContext, disposeContext, type McpContext } from '../src/mcp/run'
import { createMcpServer } from '../src/mcp/server'
import { run, tempDir } from './helpers'

const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' }
/** a rigged library asset with swatches (the asset checker's fixture) */
const PERSON_ASSET = join(
  __dirname,
  '../../../tools/svg-assets/tests/fixtures/people-walker-jacket-flat-cut.svg',
)
const cli = (argv: string[], cwd: string) => run([...argv, '--json'], { cwd, env })

function writeOps(dir: string, ops: unknown[], name = 'ops.json') {
  const path = join(dir, name)
  writeFileSync(path, JSON.stringify(ops))
  return path
}

/** a cream picture */
function blank(width: number, height: number) {
  const png = new PNG({ width, height })
  for (let i = 0; i < png.data.length; i += 4) png.data.set([250, 245, 230, 255], i)
  return png
}

/** Track and key ids are random: numbered in order, so two runs of a batch compare. */
function stable(project: Project): Project {
  return {
    ...project,
    tracks: project.tracks.map((track, t) => ({
      ...track,
      id: `t${t}`,
      keyframes: track.keyframes.map((key, k) => ({ ...key, id: `t${t}k${k}` })),
    })),
  }
}

/** The file as the SVG editor opens it. */
function opened(path: string) {
  return readSvgFile(readFileSync(path, 'utf8'), path)
}

const SHAPES = [
  { op: 'addRect', id: 'card', x: 100, y: 100, width: 200, height: 120, fill: '#2255aa' },
  { op: 'addEllipse', id: 'dot', cx: 500, cy: 300, rx: 20, ry: 20 },
  { op: 'setStyle', ids: ['dot'], fill: '#ff8800', opacity: 0.5 },
  { op: 'align', ids: ['card', 'dot'], to: 'top' },
  { op: 'setTiming', duration: 2000 },
  {
    op: 'setKeys',
    node: 'dot',
    property: 'x',
    keys: [
      { time: 0, value: 480 },
      { time: 2000, value: 600, easing: 'easeInOutQuad' },
    ],
  },
]

const LEG = [
  { op: 'addRect', id: 'thighPart', x: 395, y: 300, width: 10, height: 80 },
  { op: 'addRect', id: 'shinPart', x: 395, y: 380, width: 10, height: 80 },
  { op: 'addBone', id: 'hip', name: 'Hip', from: { x: 400, y: 300 } },
  { op: 'addBone', id: 'thigh', parent: 'hip', from: { x: 400, y: 300 }, to: { x: 400, y: 380 } },
  { op: 'addBone', id: 'shin', parent: 'thigh', from: { x: 400, y: 380 }, to: { x: 400, y: 460 } },
  { op: 'attach', ids: ['thighPart'], bone: 'thigh' },
  { op: 'attach', ids: ['shinPart'], bone: 'shin' },
  { op: 'addIk', bone: 'shin', id: 'legIk', target: 'foot' },
  { op: 'setTiming', duration: 1000 },
  {
    op: 'setKeys',
    bone: 'foot',
    property: 'x',
    keys: [
      { time: 0, value: 400 },
      { time: 500, value: 440, easing: 'easeInOutQuad' },
      { time: 1000, value: 400 },
    ],
  },
  {
    op: 'setKeys',
    bone: 'foot',
    property: 'y',
    keys: [
      { time: 0, value: 460 },
      { time: 500, value: 420 },
      { time: 1000, value: 460 },
    ],
  },
]

// the editor's file module creates its XML serializer at load: after the DOM is there
let readSvgFile: typeof import('@gladoffice/svg/io/svg-file').readSvgFile
let serializeSvgFile: typeof import('@gladoffice/svg/io/svg-file').serializeSvgFile
beforeAll(async () => {
  await ensureDom()
  ;({ readSvgFile, serializeSvgFile } = await import('@gladoffice/svg/io/svg-file'))
})

describe('svg command', () => {
  it('the CLI and the app apply the same ops to the same result', async () => {
    const dir = tempDir()
    const project: Project = { ...createBlankProject(), width: 800, height: 600 }
    const file = join(dir, 'drawing.svg')
    writeFileSync(file, serializeSvgFile(project))

    const app = await applySvgOps(project, SHAPES)
    if ('failure' in app) throw new Error(app.failure.error)

    const r = await cli(['svg', 'apply', file, '--ops', writeOps(dir, SHAPES)], dir)
    expect(r.code, r.stdout).toBe(0)
    expect(r.json().detail).toMatchObject({
      ops: SHAPES.length,
      created: ['card', 'dot'],
      changes: { added: ['card', 'dot'], tracks: 1, artboard: true },
    })
    const saved = opened(file)
    expect(saved.fromMetadata).toBe(true)
    expect(stable(saved.project)).toEqual(stable(app.project))
  })

  it('svg apply keeps the bytes of an embedded font', async () => {
    const dir = tempDir()
    const file = join(dir, 'font.svg')
    const css =
      '@font-face{font-family:"F";src:url("data:font/woff2;base64,d09GMgABAAAAAAAB+/8=") format("woff2")}'
    writeFileSync(
      file,
      `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><defs><style>${css}</style></defs><text font-family="F">a</text></svg>`,
    )
    const r = await cli(['svg', 'apply', file, '--ops', writeOps(dir, [SHAPES[0]])], dir)
    expect(r.code, r.stdout).toBe(0)
    const saved = readFileSync(file, 'utf8')
    expect(saved).toContain('card')
    expect(saved.replace(/<metadata>[^]*<\/metadata>/, '')).toContain(css)
  })

  it('a rejected op names its index and usage and changes nothing', async () => {
    const dir = tempDir()
    const file = join(dir, 'drawing.svg')
    expect(
      (await cli(['svg', 'create', '--out', file, '--width', '400', '--height', '300'], dir)).code,
    ).toBe(0)
    const before = readFileSync(file)
    const bad = await cli(
      [
        'svg',
        'apply',
        file,
        '--ops',
        writeOps(dir, [
          { op: 'addRect', id: 'a', x: 0, y: 0, width: 10, height: 10 },
          { op: 'addRect', id: 'b', x: 0, y: 0, widht: 10, height: 10 },
        ]),
      ],
      dir,
    )
    expect(bad.code).not.toBe(0)
    const error = bad.json()
    expect(error.detail.failures[0]).toMatchObject({
      index: 1,
      op: 'addRect',
      code: 'unknown_field',
      field: 'widht',
      did_you_mean: 'width',
      usage: expect.stringContaining('Usage: addRect'),
    })
    expect(error.detail.batch).toMatchObject({ total: 2, applied: 0, failed: 1 })
    expect(error.suggestion).toContain('op 1')
    expect(readFileSync(file).equals(before)).toBe(true)
    // an unknown layer in read is refused with the ids to use
    const read = await cli(['svg', 'read', file, '--ids', 'nope'], dir)
    expect(read.json().code).toBe('target_not_found')
  })

  it("svg apply reads a picture file into an image's href", async () => {
    const dir = tempDir()
    const file = join(dir, 'drawing.svg')
    expect(
      (await cli(['svg', 'create', '--out', file, '--width', '400', '--height', '300'], dir)).code,
    ).toBe(0)
    // a 1×1 PNG, named relative to the working directory
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==',
      'base64',
    )
    writeFileSync(join(dir, 'dot.png'), png)
    const image = { op: 'addImage', id: 'pic', href: 'dot.png', x: 0, y: 0, width: 10, height: 10 }
    const r = await cli(['svg', 'apply', file, '--ops', writeOps(dir, [image])], dir)
    expect(r.code, r.stdout).toBe(0)
    expect(readFileSync(file, 'utf8')).toContain(`data:image/png;base64,${png.toString('base64')}`)
    // a missing file rejects its op
    const missing = { ...image, id: 'gone', href: 'nope.png' }
    const bad = await cli(['svg', 'apply', file, '--ops', writeOps(dir, [missing])], dir)
    expect(bad.json().detail.failures[0]).toMatchObject({ index: 0, code: 'file_not_found' })
  })

  it('svg apply warns when addIk ignores rotation keys of its chain', async () => {
    const dir = tempDir()
    const file = join(dir, 'leg.svg')
    expect(
      (await cli(['svg', 'create', '--out', file, '--width', '800', '--height', '600'], dir)).code,
    ).toBe(0)
    const ops = [
      ...LEG.slice(0, 5),
      {
        op: 'setKeys',
        bone: 'shin',
        property: 'rotation',
        keys: [
          { time: 0, value: 0 },
          { time: 500, value: 20 },
        ],
      },
      LEG[7],
    ]
    const r = await cli(['svg', 'apply', file, '--ops', writeOps(dir, ops)], dir)
    expect(r.code, r.stdout).toBe(0)
    expect(r.json().warnings).toEqual([
      expect.objectContaining({
        code: 'ik_ignores_keys',
        message: expect.stringContaining('shin rotation'),
      }),
    ])
  })

  it('svg apply never writes over a drawing of a newer version; another path gets the result', async () => {
    const dir = tempDir()
    const file = join(dir, 'drawing.svg')
    expect(
      (await cli(['svg', 'create', '--out', file, '--width', '100', '--height', '100'], dir)).code,
    ).toBe(0)
    const fresh = readFileSync(file, 'utf8')
    const ops = join(dir, 'ops.json')
    writeFileSync(ops, JSON.stringify([{ op: 'setArtboard', width: 200, height: 200 }]))
    for (const [what, text] of [
      // a newer minor read from its model, and one whose model this version cannot read
      ['model', fresh.replace('"schema": 1,', '"schema": 1,\n  "minor": 9,')],
      [
        'markup',
        fresh
          .replace('"schema": 1,', '"schema": 1,\n  "minor": 9,')
          .replace('"nodes": {', '"nodes": "in a later layout",\n  "laterNodes": {'),
      ],
      // a newer major is not read at all
      ['major', fresh.replace('"schema": 1', '"schema": 3')],
    ] as const) {
      writeFileSync(file, text)
      const r = await cli(['svg', 'apply', file, '--ops', ops], dir)
      expect(r.code, what).not.toBe(0)
      expect(r.json().code, what).toBe(what === 'major' ? 'newer_format' : 'unsupported')
      expect(readFileSync(file, 'utf8'), what).toBe(text)
      if (what === 'major') continue
      const copy = join(dir, `copy-${what}.svg`)
      const saved = await cli(['svg', 'apply', file, '--ops', ops, '--out', copy], dir)
      expect(saved.code, `${what}: ${saved.stdout}`).toBe(0)
    }
  })

  it('svg apply traceImage traces an embedded picture into one group per colour', async () => {
    const dir = tempDir()
    const file = join(dir, 'logo.svg')
    expect(
      (await cli(['svg', 'create', '--out', file, '--width', '200', '--height', '200'], dir)).code,
    ).toBe(0)
    // a 40 × 40 PNG: red left half, blue right half
    const png = new PNG({ width: 40, height: 40 })
    for (let i = 0; i < 40 * 40; i++)
      png.data.set(i % 40 < 20 ? [255, 0, 0, 255] : [0, 0, 255, 255], i * 4)
    const href = `data:image/png;base64,${PNG.sync.write(png).toString('base64')}`
    const add = [{ op: 'addImage', id: 'pic', href, x: 0, y: 0, width: 200, height: 200 }]
    expect((await cli(['svg', 'apply', file, '--ops', writeOps(dir, add)], dir)).code).toBe(0)
    const trace = [{ op: 'traceImage', image: 'pic', preset: 'flat' }]
    const r = await cli(['svg', 'apply', file, '--ops', writeOps(dir, trace, 'trace.json')], dir)
    expect(r.code, r.stdout + r.stderr).toBe(0)
    const [id] = r.json().detail.created as string[]
    const { project } = opened(file)
    const group = project.nodes[id!]
    expect(group).toMatchObject({ type: 'group', name: 'Traced image' })
    const colours = (group as { children: string[] }).children.map((c) => project.nodes[c]!.name)
    expect(colours.sort()).toEqual(['#0000ff', '#ff0000'])
    expect(project.nodes.pic!.visible).toBe(false)
    // the dialog's settings reach the tracer: a strict palette gives its own colours
    const palette = { colors: ['#ee0000', '#0000ee'], strict: true }
    const strict = [{ op: 'traceImage', image: 'pic', quality: 'low', palette }]
    const p = await cli(['svg', 'apply', file, '--ops', writeOps(dir, strict, 'strict.json')], dir)
    expect(p.code, p.stdout + p.stderr).toBe(0)
    const [again] = p.json().detail.created as string[]
    const traced = opened(file).project
    const names = (traced.nodes[again!] as { children: string[] }).children.map(
      (c) => traced.nodes[c]!.name,
    )
    expect(names.sort()).toEqual(['#0000ee', '#ee0000'])
    // a layer that is not an image is refused with the op's index
    const bad = await cli(
      ['svg', 'apply', file, '--ops', writeOps(dir, [{ op: 'traceImage', image: id }], 'bad.json')],
      dir,
    )
    expect(bad.code).not.toBe(0)
    expect(bad.json().message).toContain('is not an image layer')
  })

  it('svg apply traceImage keepText turns a line into text in its font and traces the rest', async () => {
    const dir = tempDir()
    const picture = join(dir, 'sign.png')
    writeFileSync(picture, PNG.sync.write(blank(400, 200)))
    const made = [
      { op: 'text', text: 'Garden Party', x: 40, y: 60, font: 'Lato', size: 48, color: '#142878' },
    ]
    for (const argv of [
      ['image', 'apply', picture, '--ops', writeOps(dir, made)],
      ['svg', 'create', '--out', join(dir, 'sign.svg'), '--width', '800', '--height', '400'],
    ]) {
      const r = await cli(argv, dir)
      expect(r.code, r.stdout + r.stderr).toBe(0)
    }
    const file = join(dir, 'sign.svg')
    const href = `data:image/png;base64,${readFileSync(picture).toString('base64')}`
    const add = [{ op: 'addImage', id: 'pic', href, x: 0, y: 0, width: 800, height: 400 }]
    expect((await cli(['svg', 'apply', file, '--ops', writeOps(dir, add)], dir)).code).toBe(0)
    const trace = [{ op: 'traceImage', image: 'pic', keepText: true }]
    const r = await cli(['svg', 'apply', file, '--ops', writeOps(dir, trace)], dir)
    expect(r.code, r.stdout + r.stderr).toBe(0)
    const { nodes } = opened(file).project
    const texts = Object.values(nodes).filter((node) => node.type === 'text')
    expect(texts).toMatchObject([{ text: 'Garden Party', fontFamily: 'Lato', fontWeight: 400 }])
    // 48 px in a picture drawn at twice its size
    expect(Math.abs(texts[0]!.fontSize - 96)).toBeLessThan(1)
    expect(Math.abs(texts[0]!.transform.x - 80)).toBeLessThan(3)
    expect(texts[0]!.fill).toEqual({ kind: 'solid', color: '#142878' })
    // no letter is left in the trace: the ground alone
    const [group] = r.json().detail.created as string[]
    const colours = (nodes[group!] as { children: string[] }).children.map((c) => nodes[c]!.type)
    expect(colours).toEqual(['group', 'text'])
  }, 300_000)

  it('traceImage keepText traces on without the language data and says why', async () => {
    const dir = tempDir()
    const file = join(dir, 'sign.svg')
    await cli(['svg', 'create', '--out', file, '--width', '40', '--height', '20'], dir)
    const href = `data:image/png;base64,${PNG.sync.write(blank(40, 20)).toString('base64')}`
    const add = [{ op: 'addImage', id: 'pic', href, x: 0, y: 0, width: 40, height: 20 }]
    expect((await cli(['svg', 'apply', file, '--ops', writeOps(dir, add)], dir)).code).toBe(0)
    const trace = [{ op: 'traceImage', image: 'pic', keepText: true }]
    const r = await run(['svg', 'apply', file, '--ops', writeOps(dir, trace), '--json'], {
      cwd: dir,
      env: { ...env, GLADOFFICE_TESSDATA_DIR: tempDir() },
    })
    expect(r.code, r.stdout + r.stderr).toBe(0)
    expect(r.stdout).toContain('no_text_kept')
    expect(r.stdout).toContain('could not be read (the OCR language data eng')
  }, 120_000)

  it('a trace without keepText is of the whole picture, scaled down once', async () => {
    const href = `data:image/png;base64,${PNG.sync.write(blank(3000, 2000)).toString('base64')}`
    const tracer = svgTracer(undefined as never, { env } as never)
    const box = { width: 300, height: 200 }
    expect(await tracer(href, { preset: 'auto' }, box)).toMatchObject({ width: 1600, height: 1067 })
  }, 120_000)

  it("svg apply runs an asset's motions and swatches, an anchor and a Lottie import headless", async () => {
    const dir = tempDir()
    const person = join(dir, 'person.svg')
    writeFileSync(person, readFileSync(PERSON_ASSET))
    const read = await cli(['svg', 'read', person], dir)
    expect(read.json().detail).toMatchObject({
      motions: expect.arrayContaining(['walk']),
      swatches: expect.arrayContaining([expect.objectContaining({ id: 'skin' })]),
    })
    const ops = [
      { op: 'applyMotion', motion: 'walk' },
      { op: 'applyMotion', motion: 'wave', at: 500, mask: 'upperBody', crossfade: 300 },
      { op: 'setSwatch', swatch: 'skin', color: '#7fa0e9' },
    ]
    const r = await cli(['svg', 'apply', person, '--ops', writeOps(dir, ops)], dir)
    expect(r.code, r.stdout + r.stderr).toBe(0)
    const app = await applySvgOps(opened(PERSON_ASSET).project, ops)
    if ('failure' in app) throw new Error(app.failure.error)
    const saved = opened(person).project
    expect(saved.swatches).toEqual(app.project.swatches)
    expect(stable(saved).tracks.map((t) => [t.boneId, t.property, t.keyframes.length])).toEqual(
      stable(app.project).tracks.map((t) => [t.boneId, t.property, t.keyframes.length]),
    )

    // a Lottie file by its path replaces the drawing; the anchor moves without moving the layer
    const { exportLottie } = await import('@gladoffice/svg/io/lottie-export')
    const lottie = exportLottie({ ...createBlankProject(), width: 320, height: 240 }).lottie
    writeFileSync(join(dir, 'intro.json'), JSON.stringify(lottie))
    const file = join(dir, 'drawing.svg')
    expect(
      (await cli(['svg', 'create', '--out', file, '--width', '10', '--height', '10'], dir)).code,
    ).toBe(0)
    const more = [
      { op: 'importLottie', file: 'intro.json' },
      { op: 'addRect', id: 'arm', x: 100, y: 100, width: 80, height: 20 },
      { op: 'transform', ids: ['arm'], ax: 0, ay: 10, rotation: 30 },
    ]
    const imported = await cli(
      ['svg', 'apply', file, '--ops', writeOps(dir, more, 'more.json')],
      dir,
    )
    expect(imported.code, imported.stdout + imported.stderr).toBe(0)
    const drawing = opened(file).project
    expect(drawing).toMatchObject({ width: 320, height: 240 })
    expect(drawing.nodes.arm!.transform).toMatchObject({ x: 100, y: 100, anchorX: 0, anchorY: 10 })
    const missing = await cli(
      [
        'svg',
        'apply',
        file,
        '--ops',
        writeOps(dir, [{ op: 'importLottie', file: 'none.json' }], 'x.json'),
      ],
      dir,
    )
    expect(missing.code).not.toBe(0)
    expect(missing.json().message).toContain('none.json')
  })

  it("svg apply replaceMarkup replaces the drawing headless, as Code mode's Apply does", async () => {
    const dir = tempDir()
    const file = join(dir, 'drawing.svg')
    expect(
      (await cli(['svg', 'create', '--out', file, '--width', '10', '--height', '10'], dir)).code,
    ).toBe(0)
    const markup =
      '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="48"><rect width="10" height="10"/></svg>'
    const ops = writeOps(dir, [{ op: 'replaceMarkup', markup }])
    const r = await cli(['svg', 'apply', file, '--ops', ops], dir)
    expect(r.code, r.stdout + r.stderr).toBe(0)
    const drawing = opened(file).project
    expect(drawing).toMatchObject({ width: 64, height: 48 })
    expect(Object.keys(drawing.nodes)).toHaveLength(1)
  })

  it('svg apply importVector replaces the drawing with a page of an .ai', async () => {
    const dir = tempDir()
    const lib = await import('pdf-lib')
    const doc = await lib.PDFDocument.create()
    for (const colour of ['1 0 0', '0 0 1']) {
      const page = doc.addPage([120, 80])
      page.node.addContentStream(
        doc.context.register(doc.context.flateStream(`${colour} rg 10 10 50 30 re f`)),
      )
    }
    writeFileSync(join(dir, 'logo.ai'), await doc.save())
    const file = join(dir, 'drawing.svg')
    expect(
      (await cli(['svg', 'create', '--out', file, '--width', '10', '--height', '10'], dir)).code,
    ).toBe(0)
    const ops = [{ op: 'importVector', file: 'logo.ai', page: 2 }]
    const r = await cli(['svg', 'apply', file, '--ops', writeOps(dir, ops, 'v.json')], dir)
    expect(r.code, r.stdout + r.stderr).toBe(0)
    expect(opened(file).project).toMatchObject({ width: 120, height: 80 })
    expect(readFileSync(file, 'utf8')).toContain('#0000ff')
    const missing = await cli(
      [
        'svg',
        'apply',
        file,
        '--ops',
        writeOps(dir, [{ op: 'importVector', file: 'none.ai' }], 'm.json'),
      ],
      dir,
    )
    expect(missing.code).not.toBe(0)
    expect(missing.json().message).toContain('none.ai')
  })

  it('svg apply best-effort keeps the valid ops beside a missing Lottie file and a bad palette', async () => {
    const dir = tempDir()
    const file = join(dir, 'drawing.svg')
    expect(
      (await cli(['svg', 'create', '--out', file, '--width', '40', '--height', '40'], dir)).code,
    ).toBe(0)
    const png = new PNG({ width: 4, height: 4 })
    png.data.fill(255)
    const href = `data:image/png;base64,${PNG.sync.write(png).toString('base64')}`
    const add = [{ op: 'addImage', id: 'pic', href, x: 0, y: 0, width: 4, height: 4 }]
    expect((await cli(['svg', 'apply', file, '--ops', writeOps(dir, add)], dir)).code).toBe(0)
    const ops = [
      { op: 'importLottie', file: 'none.json' },
      { op: 'traceImage', image: 'pic', palette: { colors: ['red'] } },
      { op: 'addRect', id: 'card', x: 1, y: 1, width: 10, height: 10 },
    ]
    const r = await cli(
      ['svg', 'apply', file, '--ops', writeOps(dir, ops, 'mixed.json'), '--mode', 'best-effort'],
      dir,
    )
    expect(r.code, r.stdout + r.stderr).toBe(0)
    const failures = r.json().detail.failures as { index: number; message: string }[]
    expect(failures.map((f) => f.index)).toEqual([0, 1])
    expect(failures[0]!.message).toContain('none.json')
    expect(opened(file).project.nodes.card).toBeDefined()
  })

  it('svg create writes a blank drawing that the editor opens', async () => {
    const dir = tempDir()
    const file = join(dir, 'poster.svg')
    const r = await cli(
      [
        'svg',
        'create',
        '--out',
        file,
        '--width',
        '1080',
        '--height',
        '1350',
        '--background',
        '#fdf6e3',
      ],
      dir,
    )
    expect(r.code, r.stdout).toBe(0)
    expect(r.json().detail).toMatchObject({ width: 1080, height: 1350, background: '#fdf6e3' })
    const text = readFileSync(file, 'utf8')
    expect(text.startsWith('<svg')).toBe(true)
    const { project, fromMetadata } = opened(file)
    expect(fromMetadata).toBe(true)
    expect(project).toMatchObject({
      name: 'poster',
      width: 1080,
      height: 1350,
      background: '#fdf6e3',
      rootIds: [],
      tracks: [],
    })
    // no overwrite without --force, and a bad size or colour is refused
    expect(
      (await cli(['svg', 'create', '--out', file, '--width', '10', '--height', '10'], dir)).json()
        .code,
    ).toBe('output_exists')
    const red = await cli(
      [
        'svg',
        'create',
        '--out',
        join(dir, 'x.svg'),
        '--width',
        '10',
        '--height',
        '10',
        '--background',
        'red',
      ],
      dir,
    )
    expect(red.json().code).toBe('invalid_argument')
    const zero = await cli(
      ['svg', 'create', '--out', join(dir, 'y.svg'), '--width', '0', '--height', '10'],
      dir,
    )
    expect(zero.json().code).toBe('invalid_argument')
    // info describes the drawing
    const info = await cli(['info', file], dir)
    expect(info.json().detail).toMatchObject({
      format: 'svg',
      width: 1080,
      layers: 0,
      editor_model: true,
    })
  })

  it("guide svg lists the op groups and a group's fields", async () => {
    const dir = tempDir()
    const all = await run(['guide', 'svg'], { cwd: dir, env })
    expect(all.code).toBe(0)
    for (const group of ['Shapes', 'Style', 'Arrange', 'Path', 'Animate', 'Bones', 'Document'])
      expect(all.stdout).toContain(`${group} (`)
    expect(all.stdout).toContain('addRect {')
    expect(all.stdout).toContain('Repeated reads of an unchanged plain SVG return the same IDs.')
    expect(all.stdout).toContain('`gladoffice guide svg <group>`')
    // a group in the compact form: a signature per op, its note, how-to lines, examples
    const bones = await run(['guide', 'svg', 'bones'], { cwd: dir, env })
    expect(bones.stdout).toContain('  addIk {')
    expect(bones.stdout).not.toMatch(/fields \{"/)
    expect(bones.stdout).toContain('How to rig')
    expect(bones.stdout).toContain('{"op":"addIk","bone":"shin","id":"legIk","target":"foot"}')
    expect(bones.stdout).toContain('is a bone')
    expect(bones.stdout).not.toContain('addRect')
    const style = (await run(['guide', 'svg', 'style'], { cwd: dir, env })).stdout
    for (const field of ['cap?: butt|round|square', 'join?: miter|round|bevel', 'dash?: [n'])
      expect(style).toContain(field)
    const animate = (await run(['guide', 'svg', 'animate'], { cwd: dir, env })).stdout
    expect(animate.match(/easeOutElastic/g)).toHaveLength(1)
    let total = 0
    for (const group of ['shapes', 'style', 'arrange', 'path', 'animate', 'bones', 'document'])
      total += (await run(['guide', 'svg', group], { cwd: dir, env })).stdout.length
    // the raw JSON Schema form was about 37 KB; 24,000 until rectangle radii and ellipse arcs
    // (shape handles) and addShape with the gallery's ids (Basic shapes) met in build 26:
    // 25,375 together; 27,280 with the parity ops (applyMotion, setSwatch, importLottie,
    // transform's anchor, the Trace image dialog's settings; 2026-12-07); 27,631 with
    // applyMotion's blending fields (svg-asset-library.md, 10, Blending); 28,101 with
    // setEasing (the curve editor's op), mask, releaseMask, setMaskMode and offsetPath's corners;
    // 29,385 with importVector (svg-editor.md, Import of .ai and PDF)
    expect(total).toBeLessThan(29_500)
    const json = await cli(['guide', 'svg', '--json'], dir)
    expect(json.json().detail.domain).toBe('svg')
    expect(json.json().detail.fingerprint).toMatch(/^[0-9a-f]{12}$/)
    const typo = await cli(['guide', 'svg', 'bone'], dir)
    expect(typo.json().suggestion).toContain('bones')
  })

  it('a plain SVG from another tool is imported, edited and saved', async () => {
    const dir = tempDir()
    const file = join(dir, 'logo.svg')
    writeFileSync(
      file,
      '<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="50mm" height="25mm" viewBox="0 0 200 100"><rect id="box" x="10" y="10" width="50" height="40" fill="#ff0000"/><circle id="sun" cx="150" cy="50" r="30" fill="#ffcc00"/><image href="https://x.example/a.png" width="5" height="5"/></svg>',
    )
    const read = await cli(['svg', 'read', file], dir)
    expect(read.code, read.stdout).toBe(0)
    const outline = read.json().detail
    expect(outline.imported).toBe(true)
    expect(outline.artboard).toMatchObject({ width: 200, height: 100 })
    const ids = outline.layers.map((layer: { id: string }) => layer.id)
    expect(ids).toHaveLength(3)
    const r = await cli(
      [
        'svg',
        'apply',
        file,
        '--ops',
        writeOps(dir, [{ op: 'setStyle', ids: [ids[0]], fill: '#00aa00' }]),
      ],
      dir,
    )
    expect(r.code, r.stdout).toBe(0)
    expect(r.json().detail).toMatchObject({ imported: true, changes: { changed: [ids[0]] } })
    const saved = opened(file)
    expect(saved.fromMetadata).toBe(true)
    expect(saved.project.nodes[ids[0]]!.fill).toEqual({ kind: 'solid', color: '#00aa00' })
    const text = readFileSync(file, 'utf8')
    expect(text).toContain('#00aa00')
    // its own size and its picture's address stay (io/svg-save-keeps.test.ts)
    expect(text).toContain(' width="50mm" height="25mm" viewBox="0 0 200 100"')
    expect(text).toContain(' href="https://x.example/a.png"')
    // a file that is not an SVG is refused
    writeFileSync(join(dir, 'not.svg'), 'hello')
    expect((await cli(['svg', 'read', 'not.svg'], dir)).json().code).toBe('invalid_file')
  })
})

describe('svg over MCP', () => {
  let ctx: McpContext
  let client: Client
  let dir: string

  beforeAll(async () => {
    dir = tempDir()
    ctx = createContext({ cwd: dir, env, log: () => {} })
    const server = await createMcpServer(ctx, { registry: defaultRegistry() })
    const [a, b] = InMemoryTransport.createLinkedPair()
    await server.connect(a)
    client = new Client({ name: 'test', version: '0' })
    await client.connect(b)
  })

  afterAll(async () => {
    await client.close()
    disposeContext(ctx)
  })

  const call = async (name: string, args: Record<string, unknown>) => {
    const r = await client.callTool({ name, arguments: args })
    const content = r.content as { type: string; text?: string }[]
    const text = content.find((c) => c.type === 'text')?.text ?? ''
    return { isError: r.isError === true, text, json: () => JSON.parse(text) }
  }
  const ok = async (name: string, args: Record<string, unknown>) => {
    const r = await call(name, args)
    expect(r.isError, `${name}: ${r.text}`).toBe(false)
    return r.json()
  }

  it('svg_apply styles a plain SVG using a layer ID from svg_read', async () => {
    const file = join(dir, 'plain.svg')
    const out = join(dir, 'styled.svg')
    writeFileSync(
      file,
      '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="60"><rect width="20" height="20"/><circle id="import-1" cx="40" cy="30" r="10" fill="#ffff00"/></svg>',
    )
    const before = (await ok('svg_read', { file })).detail.layers
    expect((await ok('svg_read', { file })).detail.layers).toEqual(before)
    expect(before[1].id).toBe('import-1')
    await ok('svg_apply', {
      file,
      out,
      ops: [{ op: 'setStyle', ids: [before[0].id], fill: '#ff0000' }],
    })
    const after = opened(out).project
    expect(after.nodes[before[0].id]?.fill).toMatchObject({ color: '#ff0000' })
    expect((await ok('svg_read', { file: out })).detail.layers[1]).toEqual(before[1])
  })

  it('svg_apply recolours a shape that a stylesheet rule named by its place', async () => {
    const file = join(dir, 'chart.svg')
    writeFileSync(
      file,
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 90 90"><style>.bars rect{fill:#4682b4}' +
        '.bars > rect:hover{fill:orange}</style><g class="bars"><rect id="a" width="9" height="9"/>' +
        '<rect id="b" x="20" width="9" height="9"/></g></svg>',
    )
    await ok('svg_apply', { file, ops: [{ op: 'setStyle', ids: ['b'], fill: '#ff0000' }] })
    const saved = readFileSync(file, 'utf8')
    const tag = (id: string) => saved.match(/<rect[^>]*>/g)?.find((t) => t.includes(`id="${id}"`))
    expect(tag('a')).toContain('fill="#4682b4"')
    expect(tag('b')).toContain('fill="#ff0000"')
    expect(saved).not.toContain('.bars rect{')
    expect(saved).toContain('rect:hover{fill:orange}')
  })

  it('svg_apply rigs a two-bone leg with IK and keys it', async () => {
    expect(client.getInstructions()).toContain('svg_read → guide("svg", <group>) → svg_apply')
    const file = join(dir, 'leg.svg')
    await ok('svg_create', { out: file, width: 800, height: 600 })
    const guide = await call('guide', { domain: 'svg', topic: 'bones' })
    expect(guide.text).toContain('addIk')
    const applied = await ok('svg_apply', { file, ops: LEG })
    expect(applied.detail.created).toEqual(
      expect.arrayContaining(['hip', 'thigh', 'shin', 'legIk', 'foot']),
    )
    const read = await ok('svg_read', { file, time: 500 })
    expect(read.detail.ik).toEqual([
      expect.objectContaining({ id: 'legIk', bones: ['thigh', 'shin'], target: 'foot' }),
    ])
    expect(read.detail.tracks).toHaveLength(2)
    const one = await ok('svg_read', { file, ids: ['shinPart'] })
    expect(one.detail.layers.map((l: { id: string }) => l.id)).toEqual(['shinPart'])

    const { project } = opened(file)
    const pose500 = poseAt(project, 500)
    expect(pose500.foot).toMatchObject({ x: 440, y: 420 })
    const shin = boneWorldMatrices(project, pose500).get('shin')!
    const tip = applyMatrix(shin, { x: project.bones!.shin!.length, y: 0 })
    expect(tip.x).toBeCloseTo(440, 6)
    expect(tip.y).toBeCloseTo(420, 6)
    // the saved file plays in a browser: the bones are written as animated wrapper groups
    expect(readFileSync(file, 'utf8')).toMatch(/@keyframes|<animate/)

    const bad = await call('svg_apply', { file, ops: [{ op: 'flipBend', id: 'nope' }] })
    expect(bad.isError).toBe(true)
    expect(bad.json().detail.failures[0]).toMatchObject({ index: 0, code: 'target_not_found' })
  })
})
