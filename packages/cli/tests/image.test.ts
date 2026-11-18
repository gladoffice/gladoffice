// SPDX-License-Identifier: Apache-2.0
// The picture editor's AI on the command line and over MCP (docs/spec/image-editor.md, AI →
// CLI and MCP): image read, image apply and guide image, on picture files on disk.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { PNG } from 'pngjs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { encodePsd, decodePsd } from '@gladoffice/image-editor/formats/psd'
import { defaultRegistry } from '../src/cli'
import { createContext, disposeContext, type McpContext } from '../src/mcp/run'
import { createMcpServer } from '../src/mcp/server'
import { run, tempDir } from './helpers'

const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' }
const cli = (argv: string[], cwd: string) => run([...argv, '--json'], { cwd, env })

/** a 40 × 30 PNG: red left half, blue right half */
function png(dir: string, name = 'two.png'): string {
  const p = new PNG({ width: 40, height: 30 })
  for (let y = 0; y < 30; y++)
    for (let x = 0; x < 40; x++) p.data.set(x < 20 ? [255, 0, 0, 255] : [0, 0, 255, 255], (y * 40 + x) * 4)
  const path = join(dir, name)
  writeFileSync(path, PNG.sync.write(p))
  return path
}

const solid = (w: number, h: number, rgba: number[]) => {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let i = 0; i < data.length; i += 4) data.set(rgba, i)
  return { width: w, height: h, data }
}

function psd(dir: string): string {
  const background = solid(16, 12, [255, 255, 255, 255])
  const ink = solid(16, 12, [0, 0, 0, 0])
  ink.data.set([0, 0, 0, 255], 0)
  const bytes = encodePsd(
    [
      { name: 'Paper', visible: true, opacity: 1, pixels: background },
      { name: 'Ink', visible: true, opacity: 0.5, pixels: ink, blend: 'multiply' },
    ],
    16,
    12,
    background,
  )
  const path = join(dir, 'layers.psd')
  writeFileSync(path, bytes)
  return path
}

const pixel = (path: string, x: number, y: number) => {
  const p = PNG.sync.read(readFileSync(path))
  return [...p.data.subarray((y * p.width + x) * 4, (y * p.width + x) * 4 + 4)]
}

describe('image command', () => {
  it('image read prints the layers of a PSD', async () => {
    const dir = tempDir()
    const r = await run(['image', 'read', psd(dir)], { cwd: dir, env })
    expect(r.code, r.stderr).toBe(0)
    expect(r.stdout).toContain('layers.psd: PSD, 16 × 12 px, 2 layer(s)')
    expect(r.stdout).toMatch(/#1 "Ink", pixels, multiply, opacity 50%/)
    expect(r.stdout).toMatch(/#0 \* "Paper", pixels/)
    expect(r.stdout).toContain('selection: none')
    const colours = await cli(['image', 'read', join(dir, 'layers.psd'), '--section', 'pixels'], dir)
    expect(JSON.parse(colours.stdout).detail.text).toMatch(/main colours: #ffffff/)
  })

  it('image apply crops and adjusts a PNG on disk', async () => {
    const dir = tempDir()
    const path = png(dir)
    const ops = join(dir, 'ops.json')
    writeFileSync(
      ops,
      JSON.stringify([
        { op: 'crop', x: 10, y: 0, width: 20, height: 30 },
        { op: 'levels', channels: [{ high: 128 }] },
      ]),
    )
    const r = await cli(['image', 'apply', path, '--ops', ops], dir)
    expect(r.code, r.stdout + r.stderr).toBe(0)
    expect(JSON.parse(r.stdout).detail).toMatchObject({ ops: 2, width: 20, height: 30 })
    const out = PNG.sync.read(readFileSync(path))
    expect([out.width, out.height]).toEqual([20, 30])
    expect(pixel(path, 0, 0)).toEqual([128, 0, 0, 255])
    expect(pixel(path, 19, 0)).toEqual([0, 0, 128, 255])
    // into a PSD next to it, its layers kept
    writeFileSync(ops, JSON.stringify([{ op: 'addLayer', name: 'Notes', fill: '#00ff00' }, { op: 'setLayer', opacity: 25 }]))
    const layered = await cli(['image', 'apply', path, '--ops', ops, '--out', 'notes.psd'], dir)
    expect(layered.code, layered.stdout + layered.stderr).toBe(0)
    const back = decodePsd(new Uint8Array(readFileSync(join(dir, 'notes.psd'))))
    expect(back.layers.map((l) => [l.name, Math.round(l.opacity * 100)])).toEqual([
      ['Background', 100],
      ['Notes', 25],
    ])
    // a JPEG is refused, naming the formats that work
    writeFileSync(join(dir, 'photo.jpg'), Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]))
    const jpeg = await cli(['image', 'read', join(dir, 'photo.jpg')], dir)
    expect(jpeg.code).not.toBe(0)
    expect(jpeg.stdout + jpeg.stderr).toMatch(/cannot read JPEG pictures here.*PNG, PSD, TIFF and TGA/)
  })

  it('image apply heals a spot and clones in a PNG on disk', async () => {
    const dir = tempDir()
    const path = png(dir)
    // a black spot in the red half
    const spotted = PNG.sync.read(readFileSync(path))
    for (let y = 13; y < 17; y++) for (let x = 8; x < 12; x++) spotted.data.set([0, 0, 0, 255], (y * 40 + x) * 4)
    writeFileSync(path, PNG.sync.write(spotted))
    const ops = join(dir, 'ops.json')
    writeFileSync(
      ops,
      JSON.stringify([
        { op: 'spotHeal', points: [[10, 15]], size: 8 },
        { op: 'cloneStamp', source: [5, 5], points: [[30, 25]], size: 4, hardness: 100 },
      ]),
    )
    const r = await cli(['image', 'apply', path, '--ops', ops], dir)
    expect(r.code, r.stdout + r.stderr).toBe(0)
    // healed from the red round it (the fill mixes in a trace of the blue half it also searches)
    const healed = pixel(path, 10, 15)
    expect(healed[0]).toBeGreaterThan(240)
    expect(healed[2]).toBeLessThan(15)
    // the blue half took the red of the source under the stamp
    expect(pixel(path, 30, 25)).toEqual([255, 0, 0, 255])
    expect(pixel(path, 35, 5)).toEqual([0, 0, 255, 255])
  })

  it('image apply edits and applies a layer mask of a PNG on disk', async () => {
    const dir = tempDir()
    const path = png(dir)
    const ops = join(dir, 'ops.json')
    // a mask, then the left half hidden through it, then the mask applied into the alpha
    writeFileSync(
      ops,
      JSON.stringify([
        { op: 'addMask' },
        { op: 'selectRect', x: 0, y: 0, width: 20, height: 30 },
        { op: 'editMask', fill: 0 },
        { op: 'selectNone' },
        { op: 'deleteMask', apply: true },
      ]),
    )
    const r = await cli(['image', 'apply', path, '--ops', ops], dir)
    expect(r.code, r.stdout + r.stderr).toBe(0)
    expect(pixel(path, 5, 5)[3]).toBe(0)
    expect(pixel(path, 30, 5)).toEqual([0, 0, 255, 255])
  })

  it('a rejected op names its index and usage, and the file is not written', async () => {
    const dir = tempDir()
    const path = png(dir)
    const before = readFileSync(path)
    const ops = join(dir, 'ops.json')
    writeFileSync(ops, JSON.stringify([{ op: 'invertColors' }, { op: 'gaussianBlur', radius: 999 }]))
    const r = await cli(['image', 'apply', path, '--ops', ops], dir)
    expect(r.code).not.toBe(0)
    const error = JSON.parse(r.stdout || r.stderr)
    expect(error.detail.failures[0]).toMatchObject({ index: 1, op: 'gaussianBlur', reason: 'op_rejected' })
    expect(error.detail.failures[0].usage).toMatch(/^Usage: gaussianBlur/)
    expect(readFileSync(path).equals(before)).toBe(true)
  })

  it('image apply refuses the frames ops: the command line opens and saves no animation', async () => {
    const dir = tempDir()
    const path = png(dir)
    const before = readFileSync(path)
    const ops = join(dir, 'frames.json')
    writeFileSync(ops, JSON.stringify([{ op: 'invertColors' }, { op: 'makeAnimation' }]))
    const r = await cli(['image', 'apply', path, '--ops', ops], dir)
    expect(r.code).not.toBe(0)
    const error = JSON.parse(r.stdout || r.stderr)
    expect(error.detail.failures[0]).toMatchObject({ index: 1, op: 'makeAnimation', reason: 'op_rejected' })
    expect(error.detail.failures[0].error).toMatch(/^makeAnimation: the command line opens and saves no animation.*live_connect/)
    expect(readFileSync(path).equals(before)).toBe(true)
    const guide = await run(['guide', 'image', 'frames'], { cwd: dir, env })
    expect(guide.stdout).toMatch(/^ {2}setFrameDelay — not available headless: the command line opens and saves no animation/m)
  })

  it('guide image lists the op groups', async () => {
    const dir = tempDir()
    const r = await run(['guide', 'image'], { cwd: dir, env })
    expect(r.code, r.stderr).toBe(0)
    for (const group of ['adjust', 'filter', 'size', 'select', 'layer', 'paint', 'picture', 'frames'])
      expect(r.stdout).toMatch(new RegExp(`^ {2}${group}: `, 'm'))
    const filter = await run(['guide', 'image', 'filter'], { cwd: dir, env })
    expect(filter.stdout).toMatch(/gaussianBlur \{radius\?: n, layer\?: n\}/)
    expect(filter.stdout).toContain('radius: 0.1 to 250')
  })
})

describe('mcp image tools', () => {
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
    return { isError: r.isError === true, text: content.find((c) => c.type === 'text')?.text ?? '' }
  }

  it('image_apply over MCP rejects an op that needs a browser', async () => {
    const path = png(dir, 'mcp.png')
    const before = readFileSync(path)
    const read = await call('image_read', { file: path })
    expect(read.isError, read.text).toBe(false)
    expect(read.text).toContain('40 × 30 px')
    const rejected = await call('image_apply', { file: path, ops: [{ op: 'selectSubject' }, { op: 'invertColors' }] })
    expect(rejected.isError).toBe(true)
    expect(rejected.text).toMatch(/needs the cut-out model/)
    expect(rejected.text).toContain('live_connect')
    expect(readFileSync(path).equals(before)).toBe(true)
    // an op that runs here is applied
    const applied = await call('image_apply', { file: path, ops: [{ op: 'flip', direction: 'horizontal' }] })
    expect(applied.isError, applied.text).toBe(false)
    expect(pixel(path, 0, 0)).toEqual([0, 0, 255, 255])
    const guide = await call('guide', { domain: 'image', topic: 'size' })
    expect(guide.text).toContain('crop')
  })
})
