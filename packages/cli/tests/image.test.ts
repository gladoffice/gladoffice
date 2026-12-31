// SPDX-License-Identifier: Apache-2.0
// The image editor's AI on the command line and over MCP (docs/spec/image-editor.md, AI →
// CLI and MCP): image read, image apply and guide image, on picture files on disk.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { PNG } from 'pngjs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { encodePsd, decodePsd } from '@gladoffice/image-editor/formats/psd'
import { fromPsd } from '@gladoffice/image-editor/layers/psd'
import { encodeGif } from '@gladoffice/image-editor/formats/gif'
import { writeApng } from '@gladoffice/platform/animated-image'
import { defaultRegistry } from '../src/cli'
import { createContext, disposeContext, type McpContext } from '../src/mcp/run'
import { createMcpServer } from '../src/mcp/server'
import { pictureLibrary } from '../src/resources'
import { run, tempDir } from './helpers'

const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' }
const cli = (argv: string[], cwd: string) => run([...argv, '--json'], { cwd, env })

/** a 40 × 30 PNG: red left half, blue right half */
function png(dir: string, name = 'two.png'): string {
  const p = new PNG({ width: 40, height: 30 })
  for (let y = 0; y < 30; y++)
    for (let x = 0; x < 40; x++)
      p.data.set(x < 20 ? [255, 0, 0, 255] : [0, 0, 255, 255], (y * 40 + x) * 4)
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

const frames = [solid(8, 6, [255, 0, 0, 255]), solid(8, 6, [0, 0, 255, 255])]

/** an animated GIF of two frames: red, then blue */
const twoFrameGif = () =>
  encodeGif(
    frames.map((pixels, i) => ({ name: `${i}`, visible: true, opacity: 1, pixels })),
    8,
    6,
  )

/** an APNG of the same two frames */
function twoFrameApng(): Uint8Array {
  const still = (p: ReturnType<typeof solid>) => {
    const png = new PNG({ width: p.width, height: p.height })
    png.data.set(p.data)
    return new Uint8Array(PNG.sync.write(png))
  }
  return writeApng(
    frames.map((p) => ({ png: still(p), delay: 100 })),
    0,
  )
}

const pixel = (path: string, x: number, y: number) => {
  const p = PNG.sync.read(readFileSync(path))
  return [...p.data.subarray((y * p.width + x) * 4, (y * p.width + x) * 4 + 4)]
}

describe('image command', () => {
  it('image read and apply scale a picture over 4096 px down as the app does', async () => {
    const dir = tempDir()
    // 5000 × 10: red left half, blue right half
    const wide = new PNG({ width: 5000, height: 10 })
    for (let y = 0; y < 10; y++)
      for (let x = 0; x < 5000; x++)
        wide.data.set(x < 2500 ? [255, 0, 0, 255] : [0, 0, 255, 255], (y * 5000 + x) * 4)
    writeFileSync(join(dir, 'wide.png'), PNG.sync.write(wide))
    const r = await cli(['image', 'read', join(dir, 'wide.png')], dir)
    expect(r.code, r.stdout + r.stderr).toBe(0)
    const body = JSON.parse(r.stdout)
    expect(body.detail).toMatchObject({ width: 4096, height: 8 })
    expect(body.warnings.map((w: { code: string }) => w.code)).toContain('scaled_down')
    expect(JSON.stringify(body.warnings)).toMatch(/5000 × 10.*4096 × 8/)
    const ops = join(dir, 'ops.json')
    writeFileSync(ops, JSON.stringify([{ op: 'flip', direction: 'horizontal' }]))
    const applied = await cli(
      ['image', 'apply', join(dir, 'wide.png'), '--ops', ops, '--out', 'small.png'],
      dir,
    )
    expect(applied.code, applied.stdout + applied.stderr).toBe(0)
    const out = PNG.sync.read(readFileSync(join(dir, 'small.png')))
    expect([out.width, out.height]).toEqual([4096, 8])
    expect(pixel(join(dir, 'small.png'), 0, 4)).toEqual([0, 0, 255, 255])
    expect(pixel(join(dir, 'small.png'), 4095, 4)).toEqual([255, 0, 0, 255])
    // a layered PSD: every layer scaled together
    const big = solid(4100, 20, [255, 255, 255, 255])
    const dot = solid(4100, 20, [0, 0, 0, 0])
    dot.data.set([0, 0, 0, 255], 0)
    writeFileSync(
      join(dir, 'big.psd'),
      encodePsd(
        [
          { name: 'Paper', visible: true, opacity: 1, pixels: big },
          { name: 'Ink', visible: true, opacity: 1, pixels: dot },
        ],
        4100,
        20,
        big,
      ),
    )
    const layered = await cli(['image', 'read', join(dir, 'big.psd')], dir)
    expect(layered.code, layered.stdout + layered.stderr).toBe(0)
    // 19.98, rounded down: a file written at this size opens whole the next time
    expect(JSON.parse(layered.stdout).detail).toMatchObject({ width: 4096, height: 19, layers: 2 })
  })

  it('image apply never writes a scaled-down picture over its input', async () => {
    const dir = tempDir()
    const wide = new PNG({ width: 5000, height: 4 })
    wide.data.fill(255)
    const input = join(dir, 'wide.png')
    writeFileSync(input, PNG.sync.write(wide))
    const before = readFileSync(input)
    const ops = join(dir, 'ops.json')
    writeFileSync(ops, JSON.stringify([{ op: 'flip', direction: 'horizontal' }]))
    const r = await cli(['image', 'apply', input, '--ops', ops], dir)
    expect(r.code, r.stdout + r.stderr).not.toBe(0)
    expect(r.stdout + r.stderr).toMatch(/--out/)
    expect(readFileSync(input).equals(before)).toBe(true)
  })

  it('image read prints the layers of a PSD', async () => {
    const dir = tempDir()
    const r = await run(['image', 'read', psd(dir)], { cwd: dir, env })
    expect(r.code, r.stderr).toBe(0)
    expect(r.stdout).toContain('layers.psd: PSD, 16 × 12 px, 2 layer(s)')
    expect(r.stdout).toMatch(/#1 "Ink", pixels, multiply, opacity 50%/)
    expect(r.stdout).toMatch(/#0 \* "Paper", pixels/)
    expect(r.stdout).toContain('selection: none')
    const colours = await cli(['image', 'read', join(dir, 'layers.psd'), '--part', 'pixels'], dir)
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
    writeFileSync(
      ops,
      JSON.stringify([
        { op: 'addLayer', name: 'Notes', fill: '#00ff00' },
        { op: 'setLayer', opacity: 25 },
      ]),
    )
    const layered = await cli(['image', 'apply', path, '--ops', ops, '--out', 'notes.psd'], dir)
    expect(layered.code, layered.stdout + layered.stderr).toBe(0)
    const back = decodePsd(new Uint8Array(readFileSync(join(dir, 'notes.psd'))))
    expect(back.layers.map((l) => [l.name, Math.round(l.opacity * 100)])).toEqual([
      ['Background', 100],
      ['Notes', 25],
    ])
    // a broken JPEG is refused: not readable with a browser, unsupported without one
    writeFileSync(join(dir, 'photo.jpg'), Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]))
    const jpeg = await cli(
      ['image', 'read', join(dir, 'photo.jpg'), '--preview', join(dir, 'p.png')],
      dir,
    )
    expect(jpeg.code).not.toBe(0)
    expect(JSON.parse(jpeg.stdout).code).toMatch(/^(invalid_file|unsupported)$/)
  })

  it('image apply inserts a library picture and a picture file as layers', async () => {
    const dir = tempDir()
    const path = png(dir)
    const stamp = new PNG({ width: 10, height: 10 })
    for (let i = 0; i < stamp.data.length; i += 4) stamp.data.set([0, 255, 0, 255], i)
    writeFileSync(join(dir, 'stamp.png'), PNG.sync.write(stamp))
    // a library picture by its id from `design pictures` (a PNG: no browser needed)
    const library = pictureLibrary()
    const id = library && readdirSync(library.img).find((name) => name.endsWith('.png'))
    const ops = join(dir, 'ops.json')
    writeFileSync(
      ops,
      JSON.stringify([
        { op: 'insertPicture', name: 'stamp.png' },
        ...(id ? [{ op: 'insertPicture', name: id }] : []),
      ]),
    )
    const r = await cli(['image', 'apply', path, '--ops', ops, '--out', 'layers.psd'], dir)
    expect(r.code, r.stdout + r.stderr).toBe(0)
    const back = decodePsd(new Uint8Array(readFileSync(join(dir, 'layers.psd'))))
    expect(back.layers.map((l) => l.name)).toEqual([
      'Background',
      'stamp',
      ...(id ? [id.replace(/\.png$/, '')] : []),
    ])
    // the 10 × 10 picture centred, not scaled up
    const layer = back.layers[1]!.pixels
    const at = (x: number, y: number) => [
      ...layer.data.subarray((y * 40 + x) * 4, (y * 40 + x) * 4 + 4),
    ]
    expect([layer.width, layer.height]).toEqual([40, 30])
    expect(at(20, 15)).toEqual([0, 255, 0, 255])
    expect(at(2, 2)[3]).toBe(0)
    // a file that is not there is refused with the op's index, and nothing is written
    writeFileSync(ops, JSON.stringify([{ op: 'insertPicture', name: 'nope.png' }]))
    const before = readFileSync(path)
    const missing = await cli(['image', 'apply', path, '--ops', ops], dir)
    expect(missing.code).not.toBe(0)
    expect(missing.stdout).toContain('file not found')
    expect(readFileSync(path)).toEqual(before)
  })

  it('image apply heals a spot and clones in a PNG on disk', async () => {
    const dir = tempDir()
    const path = png(dir)
    // a black spot in the red half
    const spotted = PNG.sync.read(readFileSync(path))
    for (let y = 13; y < 17; y++)
      for (let x = 8; x < 12; x++) spotted.data.set([0, 0, 0, 255], (y * 40 + x) * 4)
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

  it('image apply draws pixel art in a PNG on disk', async () => {
    const dir = tempDir()
    const path = png(dir)
    const ops = join(dir, 'ops.json')
    writeFileSync(
      ops,
      JSON.stringify([
        { op: 'pixelArt', on: true },
        {
          op: 'setPixels',
          x: 2,
          y: 2,
          rows: ['ab', 'ba'],
          palette: { a: '#102030', b: 'transparent' },
        },
        {
          op: 'pencil',
          points: [
            [20.5, 10.5],
            [24.5, 10.5],
          ],
          color: '#00ff00',
        },
        { op: 'imageSize', width: 80 },
      ]),
    )
    const r = await cli(['image', 'apply', path, '--ops', ops], dir)
    expect(r.code, r.stdout + r.stderr).toBe(0)
    // doubled by nearest neighbour: each pixel a 2 × 2 block of its exact colour
    expect(pixel(path, 4, 4)).toEqual([16, 32, 48, 255])
    expect(pixel(path, 5, 5)).toEqual([16, 32, 48, 255])
    expect(pixel(path, 6, 4)).toEqual([0, 0, 0, 0])
    for (const x of [40, 44, 49]) expect(pixel(path, x, 21)).toEqual([0, 255, 0, 255])
  })

  it('image apply paints, lassos and content-aware fills a PNG on disk', async () => {
    const dir = tempDir()
    const path = png(dir)
    const ops = join(dir, 'ops.json')
    writeFileSync(
      ops,
      JSON.stringify([
        // two green lines in the red half, then a lasso round the second filled away again
        {
          op: 'brush',
          points: [
            [2, 5],
            [18, 5],
          ],
          color: '#00ff00',
          size: 4,
          hardness: 100,
        },
        {
          op: 'brush',
          points: [
            [4, 20],
            [14, 20],
          ],
          color: '#00ff00',
          size: 4,
          hardness: 100,
        },
        {
          op: 'selectLasso',
          points: [
            [1, 16],
            [18, 16],
            [18, 25],
            [1, 25],
          ],
        },
        { op: 'contentAwareFill', expand: 1 },
        { op: 'selectNone' },
      ]),
    )
    const r = await cli(['image', 'apply', path, '--ops', ops], dir)
    expect(r.code, r.stdout + r.stderr).toBe(0)
    // the first line stays; the second is gone inside the lasso, filled from the red round it
    expect(pixel(path, 10, 5)).toEqual([0, 255, 0, 255])
    expect(pixel(path, 10, 20)[0]).toBeGreaterThan(200)
    expect(pixel(path, 10, 20)[1]).toBeLessThan(40)
    expect(pixel(path, 30, 20)).toEqual([0, 0, 255, 255])
  })

  it('image apply paints a brush stroke with a tip and taper, and rejects a wrong tip', async () => {
    const dir = tempDir()
    const path = png(dir)
    const ops = join(dir, 'ops.json')
    const brush = {
      op: 'brush',
      points: [
        [2, 15],
        [38, 15],
      ],
      color: '#00ff00',
      size: 12,
      hardness: 100,
      tip: { shape: 'flat', roundness: 20, angle: 0 },
    }
    writeFileSync(ops, JSON.stringify([{ ...brush, tip: { shape: 'fan' } }]))
    const wrong = await cli(['image', 'apply', path, '--ops', ops], dir)
    expect(wrong.code).not.toBe(0)
    expect(wrong.stdout + wrong.stderr).toMatch(/tip\.shape: expected one of round, flat, bristle/)
    // a flat tip along the stroke: a line about 2 px thick, not 12
    writeFileSync(ops, JSON.stringify([brush]))
    const r = await cli(['image', 'apply', path, '--ops', ops], dir)
    expect(r.code, r.stdout + r.stderr).toBe(0)
    expect(pixel(path, 10, 15)).toEqual([0, 255, 0, 255])
    expect(pixel(path, 10, 11)).toEqual([255, 0, 0, 255])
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
    // an invert limited by a selection comes back as a warning
    writeFileSync(
      ops,
      JSON.stringify([
        { op: 'addMask' },
        { op: 'selectRect', x: 0, y: 0, width: 20, height: 30 },
        { op: 'editMask', invert: true },
      ]),
    )
    const limited = await cli(['image', 'apply', path, '--ops', ops], dir)
    expect(JSON.parse(limited.stdout).warnings).toEqual([
      expect.objectContaining({ code: 'mask_invert_in_selection' }),
    ])
    expect(pixel(path, 30, 5)).toEqual([0, 0, 255, 255])
  })

  it('a PSD reopened keeps its masks, blend modes and adjustment layers in the composite', async () => {
    const dir = tempDir()
    const path = png(dir)
    const ops = join(dir, 'ops.json')
    // a grey multiply layer, a black layer hidden by its mask on the right, an invert layer
    writeFileSync(
      ops,
      JSON.stringify([
        { op: 'addLayer', name: 'Grey', fill: '#808080' },
        { op: 'setLayer', blend: 'multiply' },
        { op: 'addLayer', name: 'Shade', fill: '#000000' },
        { op: 'selectRect', x: 0, y: 0, width: 10, height: 30 },
        { op: 'addMask' },
        { op: 'selectNone' },
        { op: 'invertColors', asLayer: true },
      ]),
    )
    const direct = await cli(['image', 'apply', path, '--ops', ops, '--out', 'direct.png'], dir)
    expect(direct.code, direct.stdout + direct.stderr).toBe(0)
    const layered = await cli(['image', 'apply', path, '--ops', ops, '--out', 'layered.psd'], dir)
    expect(layered.code, layered.stdout + layered.stderr).toBe(0)
    // reopened and exported with an op that changes nothing
    writeFileSync(ops, JSON.stringify([{ op: 'selectNone' }]))
    const back = await cli(
      ['image', 'apply', join(dir, 'layered.psd'), '--ops', ops, '--out', 'back.png'],
      dir,
    )
    expect(back.code, back.stdout + back.stderr).toBe(0)
    for (const [x, y] of [
      [5, 5],
      [15, 5],
      [25, 5],
      [35, 20],
    ] as const)
      expect(pixel(join(dir, 'back.png'), x, y), `${x},${y}`).toEqual(
        pixel(join(dir, 'direct.png'), x, y),
      )
    // the black shows on the left only (the mask), the grey multiplies the blue, the invert layer turns both
    expect(pixel(join(dir, 'direct.png'), 5, 5)).toEqual([255, 255, 255, 255])
    expect(pixel(join(dir, 'direct.png'), 25, 5)).toEqual([255, 255, 127, 255])
  })

  it('a PSD keeps its active layer, so the next batch changes the same layer', async () => {
    const dir = tempDir()
    const path = png(dir)
    const ops = join(dir, 'ops.json')
    writeFileSync(
      ops,
      JSON.stringify([
        { op: 'addLayer', name: 'Top' },
        { op: 'addLayer', name: 'Vignette' },
        { op: 'activeLayer', layer: 1 },
      ]),
    )
    const saved = await cli(['image', 'apply', path, '--ops', ops, '--out', 'active.psd'], dir)
    expect(saved.code, saved.stdout + saved.stderr).toBe(0)
    const psdPath = join(dir, 'active.psd')
    const read = await run(['image', 'read', psdPath, '--part', 'layers'], { cwd: dir, env })
    expect(read.stdout).toMatch(/#1 \* "Top"/)
    // a batch without layer paints the active layer
    writeFileSync(ops, JSON.stringify([{ op: 'fill', color: '#00ff00' }]))
    const filled = await cli(['image', 'apply', psdPath, '--ops', ops], dir)
    expect(filled.code, filled.stdout + filled.stderr).toBe(0)
    expect(JSON.parse(filled.stdout).detail.records[0]).toMatch(/#1/)
    const back = decodePsd(new Uint8Array(readFileSync(psdPath)))
    expect(back.layers.map((l) => [l.name, l.pixels.data[3]])).toEqual([
      ['Background', 255],
      ['Top', 255],
      ['Vignette', 0],
    ])
  })

  it('a PSD saved in place keeps its text layers as type layers, moved and scaled down', async () => {
    const dir = tempDir()
    const style = {
      font: 'Noto Sans',
      size: 20,
      bold: false,
      italic: false,
      underline: false,
      color: '#112233',
    }
    const runs = [
      { text: 'one ', style },
      { text: 'two', style: { ...style, bold: true, color: '#ff0000' } },
    ]
    /** a PSD `width` px wide: paper, and the text with its lettering at `x` */
    const textPsd = (name: string, width: number, x: number) => {
      const paper = solid(width, 30, [255, 255, 255, 255])
      const ink = solid(width, 30, [0, 0, 0, 0])
      for (let y = 6; y < 20; y++)
        for (let i = x; i < x + 26; i++) ink.data.set([17, 34, 51, 255], (y * width + i) * 4)
      const text = {
        spec: {
          x,
          y: 5,
          value: 'one two',
          ...style,
          runs,
          box: { extra: { vertical: false }, css: '' },
        },
        box: [x, 6, x + 26, 20] as [number, number, number, number],
      }
      const path = join(dir, name)
      const layers = [
        { name: 'Paper', visible: true, opacity: 1, pixels: paper },
        { name: 'one two', visible: true, opacity: 1, pixels: ink, text },
      ]
      writeFileSync(path, encodePsd(layers, width, 30, paper))
      return path
    }
    const apply = async (path: string, list: object[], out?: string) => {
      const ops = join(dir, 'ops.json')
      writeFileSync(ops, JSON.stringify(list))
      const r = await cli(
        ['image', 'apply', path, '--ops', ops, ...(out ? ['--out', out] : [])],
        dir,
      )
      expect(r.code, r.stdout + r.stderr).toBe(0)
      return decodePsd(new Uint8Array(readFileSync(out ? join(dir, out) : path))).layers
    }
    const path = textPsd('text.psd', 40, 4)
    const back = await apply(path, [{ op: 'setLayer', layer: 0, opacity: 50 }])
    expect(back[0]!.opacity).toBeCloseTo(0.5, 2)
    expect(back[1]!.text?.spec).toMatchObject({ value: 'one two', x: 4, runs })
    // a moved text is saved where its lettering went
    const moved = await apply(path, [{ op: 'move', layer: 1, dx: 6 }])
    expect(moved[1]!.text?.spec).toMatchObject({ value: 'one two', x: 10 })
    // a PSD scaled down as it opens scales its texts with it (written beside it, never over it)
    const wide = await apply(
      textPsd('wide.psd', 8192, 6000),
      [{ op: 'setLayer', layer: 0, opacity: 50 }],
      'wide-small.psd',
    )
    expect(wide[0]!.pixels.width).toBe(4096)
    expect(wide[1]!.text!.spec.size).toBe(10)
    expect(wide[1]!.text!.spec.x).toBeCloseTo(3000, -1)
  })

  it('image apply copies a layer, deletes a selection and adds a star shape layer to a PSD', async () => {
    const dir = tempDir()
    const path = png(dir)
    const ops = join(dir, 'ops.json')
    writeFileSync(
      ops,
      JSON.stringify([
        { op: 'selectRect', x: 0, y: 0, width: 10, height: 10 },
        { op: 'layerViaCopy' },
        { op: 'deleteSelected', layer: 0 },
        { op: 'selectNone' },
        { op: 'activeLayer', layer: 1 },
        { op: 'shapeLayer', shape: 'star', x: 20, y: 5, width: 20, height: 20, fill: '#ffff00' },
      ]),
    )
    const r = await cli(['image', 'apply', path, '--ops', ops, '--out', 'extras.psd'], dir)
    expect(r.code, r.stdout + r.stderr).toBe(0)
    const back = decodePsd(new Uint8Array(readFileSync(join(dir, 'extras.psd'))))
    const alpha = (i: number, x: number, y: number) =>
      back.layers[i]!.pixels.data[(y * 40 + x) * 4 + 3]
    expect(back.layers.map((l) => l.name)).toEqual(['Background', 'Layer 2', 'Star 1'])
    // the cut corner: gone from the background, kept on the copy
    expect(alpha(0, 5, 5)).toBe(0)
    expect(alpha(0, 15, 15)).toBe(255)
    expect(alpha(1, 5, 5)).toBe(255)
    expect(alpha(1, 15, 15)).toBe(0)
    // the star's middle is yellow, its corner of the box empty
    expect([
      ...back.layers[2]!.pixels.data.subarray((15 * 40 + 30) * 4, (15 * 40 + 30) * 4 + 4),
    ]).toEqual([255, 255, 0, 255])
    expect(alpha(2, 21, 6)).toBe(0)
    expect(back.layers[2]!.shape).toMatchObject({
      geometry: { kind: 'path', paths: [{ closed: true }] },
      fill: '#ffff00',
    })
  })

  it('image apply runs the layer tools on a PSD without a browser', async () => {
    const dir = tempDir()
    const path = png(dir)
    const ops = join(dir, 'tools.json')
    writeFileSync(
      ops,
      JSON.stringify([
        { op: 'removeColor', color: '#0000ff' },
        { op: 'fitCanvas' },
        { op: 'revealAll' },
        { op: 'shapeLayer', shape: 'star', x: 2, y: 2, width: 10, height: 10, fill: '#ffff00' },
        { op: 'editShape', fill: '#00ff00' },
        { op: 'alignLayer', align: 'right' },
        { op: 'flipLayer', direction: 'horizontal' },
        { op: 'pickColor', point: [15, 7] },
        { op: 'selectFromLayer', layer: 1 },
        { op: 'selectNone' },
        { op: 'setLayer', layer: 1, locked: true },
        { op: 'groupLayer', layer: 0 },
        { op: 'ungroupLayer' },
      ]),
    )
    const r = await cli(['image', 'apply', path, '--ops', ops, '--out', 'tools.psd'], dir)
    expect(r.code, r.stdout + r.stderr).toBe(0)
    const records = JSON.parse(r.stdout).detail.records as string[]
    expect(records[1]).toBe('canvas fitted: 20 × 30')
    expect(records[2]).toBe('nothing lies outside the canvas (20 × 30)')
    expect(records[7]).toBe('colour at 15, 7: #00ff00, alpha 255')
    const back = decodePsd(new Uint8Array(readFileSync(join(dir, 'tools.psd'))))
    expect(back.width).toBe(20)
    expect(back.layers.map((l) => l.name)).toEqual(['Background', 'Star 1'])
    expect(back.layers[1]).toMatchObject({ locked: true, shape: { fill: '#00ff00' } })
  })

  it('image apply with only pickColor writes nothing back', async () => {
    const dir = tempDir()
    const path = png(dir)
    const before = readFileSync(path)
    const ops = join(dir, 'pick.json')
    writeFileSync(ops, JSON.stringify([{ op: 'pickColor', point: [30, 5] }]))
    const r = await cli(['image', 'apply', path, '--ops', ops], dir)
    expect(r.code, r.stdout + r.stderr).toBe(0)
    const body = JSON.parse(r.stdout)
    expect(body.summary).toMatch(/nothing written/)
    expect(body.detail.records).toEqual(['colour at 30, 5: #0000ff, alpha 255'])
    expect(readFileSync(path).equals(before)).toBe(true)
  })

  it("image apply with only autoEnhance's analyse writes nothing back", async () => {
    const dir = tempDir()
    const path = png(dir)
    const before = readFileSync(path)
    const ops = join(dir, 'analyse.json')
    writeFileSync(ops, JSON.stringify([{ op: 'autoEnhance', analyse: true }]))
    const r = await cli(['image', 'apply', path, '--ops', ops], dir)
    expect(r.code, r.stdout + r.stderr).toBe(0)
    const body = JSON.parse(r.stdout)
    expect(body.summary).toMatch(/nothing written/)
    expect(body.detail.records[0]).toMatch(/^autoEnhance analysis of #0: noise: /)
    expect(readFileSync(path).equals(before)).toBe(true)
  })

  it('image apply with only selection ops writes nothing back, so an animated GIF keeps its frames', async () => {
    const dir = tempDir()
    const path = join(dir, 'blink.gif')
    writeFileSync(path, twoFrameGif())
    const before = readFileSync(path)
    const ops = join(dir, 'select.json')
    writeFileSync(
      ops,
      JSON.stringify([{ op: 'selectAll' }, { op: 'selectInvert' }, { op: 'selectNone' }]),
    )
    const r = await cli(['image', 'apply', path, '--ops', ops], dir)
    expect(r.code, r.stdout + r.stderr).toBe(0)
    expect(JSON.parse(r.stdout).summary).toMatch(/nothing written/)
    expect(readFileSync(path).equals(before)).toBe(true)
  })

  it('image apply refuses to write an edited animation over itself, naming its frames', async () => {
    const dir = tempDir()
    const ops = join(dir, 'flip.json')
    writeFileSync(ops, JSON.stringify([{ op: 'flip', direction: 'horizontal' }]))
    for (const [name, bytes] of [
      ['blink.gif', twoFrameGif()],
      ['blink.png', twoFrameApng()],
    ] as const) {
      const path = join(dir, name)
      writeFileSync(path, bytes)
      const r = await cli(['image', 'apply', path, '--ops', ops], dir)
      expect(r.code, r.stdout + r.stderr).toBe(1)
      const error = JSON.parse(r.stdout || r.stderr)
      expect(error.message).toMatch(
        new RegExp(`^${name} is an animated (GIF of 2 frames|PNG): .*one still picture of it`),
      )
      expect(error.suggestion).toMatch(/--out/)
      expect(readFileSync(path).equals(Buffer.from(bytes))).toBe(true)
      // to another file, the first frame is written, with the warning (the APNG's as the GIF's)
      const out = await cli(['image', 'apply', path, '--ops', ops, '--out', `still-${name}`], dir)
      expect(out.code, out.stdout + out.stderr).toBe(0)
      expect(JSON.stringify(JSON.parse(out.stdout).warnings)).toContain('animation_not_opened')
    }
  })

  it("image apply sets an APNG's Info in place beside selections, keeping its frames", async () => {
    const dir = tempDir()
    const path = join(dir, 'blink.png')
    writeFileSync(path, twoFrameApng())
    const ops = join(dir, 'info.json')
    writeFileSync(
      ops,
      JSON.stringify([{ op: 'selectAll' }, { op: 'setDocumentInfo', title: 'blink' }]),
    )
    const r = await cli(['image', 'apply', path, '--ops', ops], dir)
    expect(r.code, r.stdout + r.stderr).toBe(0)
    const bytes = readFileSync(path)
    expect(bytes.includes('acTL')).toBe(true)
    expect(bytes.includes('fdAT')).toBe(true)
    expect(bytes.includes('blink')).toBe(true)
  })

  it('image apply updates the settings of an adjustment layer reopened from PSD', async () => {
    const dir = tempDir()
    const path = png(dir)
    const ops = join(dir, 'adjust.json')
    writeFileSync(ops, JSON.stringify([{ op: 'brightnessContrast', contrast: 12, asLayer: true }]))
    const created = await cli(['image', 'apply', path, '--ops', ops, '--out', 'adjust.psd'], dir)
    expect(created.code, created.stdout + created.stderr).toBe(0)

    writeFileSync(ops, JSON.stringify([{ op: 'brightnessContrast', layer: 1, brightness: 25 }]))
    const changed = await cli(['image', 'apply', 'adjust.psd', '--ops', ops], dir)
    expect(changed.code, changed.stdout + changed.stderr).toBe(0)
    const back = fromPsd(decodePsd(new Uint8Array(readFileSync(join(dir, 'adjust.psd')))).layers)
    expect(back).toHaveLength(2)
    expect(back[1]!.adjustment).toMatchObject({
      id: 'brightnessContrast',
      values: { brightness: 25, contrast: 12 },
    })
  })

  it('image apply directs editText to a live Image tab', async () => {
    const dir = tempDir()
    const path = png(dir)
    const ops = join(dir, 'text.json')
    writeFileSync(ops, JSON.stringify([{ op: 'editText', text: 'Hello' }]))
    const result = await cli(['image', 'apply', path, '--ops', ops], dir)
    expect(result.code).toBe(4)
    const error = JSON.parse(result.stdout || result.stderr)
    expect(error.detail.failures[0]).toMatchObject({
      op: 'editText',
      code: 'unavailable',
      needs: 'app',
      run_in: 'live_tab_execute',
    })
  })

  it('a rejected op names its index and usage, and the file is not written', async () => {
    const dir = tempDir()
    const path = png(dir)
    const before = readFileSync(path)
    const ops = join(dir, 'ops.json')
    writeFileSync(
      ops,
      JSON.stringify([{ op: 'invertColors' }, { op: 'gaussianBlur', radius: 999 }]),
    )
    const r = await cli(['image', 'apply', path, '--ops', ops], dir)
    expect(r.code).not.toBe(0)
    const error = JSON.parse(r.stdout || r.stderr)
    expect(error.detail.failures[0]).toMatchObject({
      index: 1,
      op: 'gaussianBlur',
      code: 'op_rejected',
    })
    expect(error.detail.failures[0].usage).toMatch(/^Usage: gaussianBlur/)
    expect(readFileSync(path).equals(before)).toBe(true)
  })

  it('image apply answers unavailable for the frames ops: the command line opens and saves no animation', async () => {
    const dir = tempDir()
    const path = png(dir)
    const before = readFileSync(path)
    const ops = join(dir, 'frames.json')
    writeFileSync(ops, JSON.stringify([{ op: 'invertColors' }, { op: 'makeAnimation' }]))
    const r = await cli(['image', 'apply', path, '--ops', ops], dir)
    expect(r.code).toBe(4)
    const error = JSON.parse(r.stdout || r.stderr)
    expect(error).toMatchObject({ code: 'unavailable', exit_code: 4 })
    expect(error.detail.failures[0]).toMatchObject({
      index: 1,
      op: 'makeAnimation',
      code: 'unavailable',
      needs: 'app',
      run_in: 'live_tab_execute',
    })
    expect(error.detail.failures[0].message).toMatch(
      /^makeAnimation: the command line opens and saves no animation.*live_connect/,
    )
    expect(readFileSync(path).equals(before)).toBe(true)
    const guide = await run(['guide', 'image', 'frames'], { cwd: dir, env })
    expect(guide.stdout).toMatch(
      /^ {2}setFrameDelay — not available headless: the command line opens and saves no animation/m,
    )
  })

  it('guide image lists the op groups', async () => {
    const dir = tempDir()
    const r = await run(['guide', 'image'], { cwd: dir, env })
    expect(r.code, r.stderr).toBe(0)
    for (const group of [
      'adjust',
      'filter',
      'size',
      'select',
      'layer',
      'paint',
      'picture',
      'frames',
      'document',
    ])
      expect(r.stdout).toMatch(new RegExp(`^ {2}${group}: `, 'm'))
    const filter = await run(['guide', 'image', 'filter'], { cwd: dir, env })
    expect(filter.stdout).toMatch(
      /gaussianBlur \{radius\?: n\(0\.1\.\.250 px\), layer\?: n\(≥0\)\}/,
    )
    expect(filter.stdout).toContain('radius: px; 0.1 to 250')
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
    // Smart Upscale & Enhance needs its model, which runs in the app
    const rejected = await call('image_apply', {
      file: path,
      ops: [{ op: 'upscale', scale: 2 }, { op: 'invertColors' }],
    })
    expect(rejected.isError).toBe(true)
    expect(rejected.text).toMatch(
      /upscale: needs its model \(the cut-out, upscale, denoise or colorize model\)/,
    )
    expect(rejected.text).toContain('live_connect')
    expect(readFileSync(path).equals(before)).toBe(true)
    // an op that runs here is applied
    const applied = await call('image_apply', {
      file: path,
      ops: [{ op: 'flip', direction: 'horizontal' }],
    })
    expect(applied.isError, applied.text).toBe(false)
    expect(pixel(path, 0, 0)).toEqual([0, 0, 255, 255])
    const guide = await call('guide', { domain: 'image', topic: 'size' })
    expect(guide.text).toContain('crop')
  })

  it('image_apply over MCP paints a brush stroke with a tip and taper', async () => {
    const path = png(dir, 'mcp-tip.png')
    const brush = {
      op: 'brush',
      points: [
        [2, 15],
        [38, 15],
      ],
      color: '#00ff00',
      size: 12,
      hardness: 100,
      tip: { shape: 'flat', roundness: 20, angle: 90, angleFollowsStroke: true },
      dynamics: { taperStart: 10, taperEnd: 10 },
    }
    const applied = await call('image_apply', { file: path, ops: [brush] })
    expect(applied.isError, applied.text).toBe(false)
    // full width in the middle, a point at the ends
    expect(pixel(path, 20, 10)).toEqual([0, 255, 0, 255])
    expect(pixel(path, 3, 10)[1]).toBe(0)
    const guide = await call('guide', { domain: 'image', topic: 'paint' })
    expect(guide.text).toContain('angleFollowsStroke')
    expect(guide.text).toContain('taperEnd')
  })
})
