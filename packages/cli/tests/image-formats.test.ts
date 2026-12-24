// SPDX-License-Identifier: Apache-2.0
// Picture formats, save options, the preview and the image routes of convert on the command
// line and over MCP (docs/spec/image-editor.md, AI → CLI and MCP, 2026-11-18).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { PNG } from 'pngjs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { encodePsd } from '@gladoffice/image-editor/formats/psd'
import { webpLossless } from '@gladoffice/image-editor/formats/webp-lossless'
import { PictureDoc } from '@gladoffice/image-editor/doc'
import { defaultRegistry } from '../src/cli'
import { findBrowser } from '../src/formats/diagrams'
import { pictureBrowser } from '../src/formats/image-browser'
import { encodePicture } from '../src/formats/image-file'
import { imageSize } from '../src/formats/image-size'
import { createContext, disposeContext, type McpContext } from '../src/mcp/run'
import { createMcpServer } from '../src/mcp/server'
import { CliError } from '../src/result'
import { run, tempDir } from './helpers'

const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' }
const cli = (argv: string[], cwd: string) => run([...argv, '--json'], { cwd, env })
const ascii = (b: Uint8Array, at: number, n: number) =>
  Buffer.from(b.subarray(at, at + n)).toString('latin1')

/** a 64 × 48 gradient with a transparent top-left corner */
function pixels(alpha = true) {
  const data = new Uint8ClampedArray(64 * 48 * 4)
  for (let y = 0; y < 48; y++)
    for (let x = 0; x < 64; x++)
      data.set([x * 4, y * 5, 128, alpha && x < 8 && y < 8 ? 0 : 255], (y * 64 + x) * 4)
  return { width: 64, height: 48, data }
}
function png(dir: string, name = 'grad.png', alpha = true): string {
  const p = new PNG({ width: 64, height: 48 })
  p.data = Buffer.from(pixels(alpha).data)
  const path = join(dir, name)
  writeFileSync(path, PNG.sync.write(p))
  return path
}
const ops = (dir: string, list: unknown[]) => {
  const path = join(dir, `ops-${Math.random().toString(36).slice(2)}.json`)
  writeFileSync(path, JSON.stringify(list))
  return path
}
/** a browser that must not be used */
const noBrowser = pictureBrowser({}, () => null)

describe('image formats on the command line', () => {
  it('image apply writes a palette PNG with --colors and --dither', async () => {
    const dir = tempDir()
    const r = await cli(
      ['image', 'apply', png(dir), '--out', 'small.png', '--colors', '16', '--dither'],
      dir,
    )
    expect(r.code, r.stdout).toBe(0)
    expect(JSON.parse(r.stdout).detail.saved).toEqual({ format: 'PNG', colors: 16, dither: true })
    const bytes = readFileSync(join(dir, 'small.png'))
    // IHDR colour type 3: a palette, 4-bit indices for 16 colours
    expect([bytes[24], bytes[25]]).toEqual([4, 3])
    const back = PNG.sync.read(bytes)
    expect(back.data[3]).toBe(0)
    expect(back.data[(47 * 64 + 63) * 4 + 3]).toBe(255)
  })

  it('image apply writes a lossless WebP without a browser', async () => {
    const dir = tempDir()
    const r = await cli(['image', 'apply', png(dir), '--out', 'same.webp', '--lossless'], dir)
    expect(r.code, r.stdout).toBe(0)
    const bytes = new Uint8Array(readFileSync(join(dir, 'same.webp')))
    expect(ascii(bytes, 8, 4) + ascii(bytes, 12, 4)).toBe('WEBPVP8L')
    // the same writer with a browser that cannot start: PNG, lossless WebP, GIF and the rest need none
    const doc = new PictureDoc(64, 48, pixels())
    for (const target of ['png', 'webp', 'gif', 'tiff', 'tga', 'bmp', 'psd'] as const)
      expect(
        (
          await encodePicture(
            doc,
            target,
            target === 'webp' ? { lossless: true } : {},
            noBrowser,
            new Uint8Array(0),
          )
        ).length,
      ).toBeGreaterThan(0)
  })

  it('image apply writes a GIF and reads a still GIF back', async () => {
    const dir = tempDir()
    const made = await cli(
      ['image', 'apply', png(dir), '--out', 'still.gif', '--colors', '32'],
      dir,
    )
    expect(made.code, made.stdout).toBe(0)
    expect(ascii(new Uint8Array(readFileSync(join(dir, 'still.gif'))), 0, 6)).toBe('GIF89a')
    const read = await cli(
      ['image', 'read', join(dir, 'still.gif'), '--preview', join(dir, 'gif.png')],
      dir,
    )
    expect(read.code, read.stdout).toBe(0)
    expect(JSON.parse(read.stdout).detail).toMatchObject({
      format: 'gif',
      width: 64,
      height: 48,
      layers: 1,
    })
  })

  it('a flag the target format does not take is refused', async () => {
    const dir = tempDir()
    const path = png(dir)
    for (const [flags, message] of [
      [
        ['--out', 'a.png', '--quality', '80'],
        /--quality applies to JPEG, WebP and AVIF only, not PNG/,
      ],
      [['--out', 'a.jpg', '--lossless'], /--lossless applies to WebP only, not JPEG/],
      [['--out', 'a.png', '--dither'], /--dither applies to GIF and to PNG with --colors only/],
      [['--out', 'a.jpg', '--quality', '0'], /--quality must be a whole number from 1 to 100/],
      [['--out', 'a.psd', '--colors', '64'], /--colors applies to PNG and GIF only, not PSD/],
    ] as const) {
      const r = await cli(['image', 'apply', path, ...flags], dir)
      expect(r.code).toBe(1)
      const error = JSON.parse(r.stdout)
      expect(error.code).toBe('invalid_argument')
      expect(error.message).toMatch(message)
    }
  })

  it('an empty batch with --out converts and without --out is refused', async () => {
    const dir = tempDir()
    const background = { width: 16, height: 12, data: new Uint8ClampedArray(16 * 12 * 4).fill(255) }
    writeFileSync(
      join(dir, 'two.psd'),
      encodePsd(
        [{ name: 'Paper', visible: true, opacity: 1, pixels: background }],
        16,
        12,
        background,
      ),
    )
    const flat = await cli(
      ['image', 'apply', join(dir, 'two.psd'), '--ops', ops(dir, []), '--out', 'flat.png'],
      dir,
    )
    expect(flat.code, flat.stdout).toBe(0)
    expect(JSON.parse(flat.stdout).summary).toMatch(/^wrote flat\.png \(PNG, 16 × 12 px\)/)
    // no --ops at all with --out: the same
    const plain = await cli(['image', 'apply', join(dir, 'two.psd'), '--out', 'plain.gif'], dir)
    expect(plain.code, plain.stdout).toBe(0)
    const empty = await cli(['image', 'apply', join(dir, 'flat.png'), '--ops', ops(dir, [])], dir)
    expect(empty.code).toBe(1)
    expect(JSON.parse(empty.stdout)).toMatchObject({
      code: 'invalid_argument',
      message: expect.stringMatching(/an empty batch changes nothing/),
    })
  })

  it('image read writes a preview PNG and reports its path', async () => {
    const dir = tempDir()
    const at = join(dir, 'seen.png')
    const r = await cli(['image', 'read', png(dir), '--preview', at], dir)
    expect(r.code, r.stdout).toBe(0)
    const detail = JSON.parse(r.stdout).detail
    expect(detail.preview).toEqual({ path: at, width: 64, height: 48, scale: 1 })
    expect(detail.text).toContain(
      `preview: ${at} (64 × 48 px PNG; the picture, flattened; transparent 2%`,
    )
    // transparency over the light checkerboard
    const seen = PNG.sync.read(readFileSync(at))
    expect([...seen.data.subarray(0, 4)]).toEqual([255, 255, 255, 255])
    // a named preview is an output: an existing file only with --force, never the picture itself
    const again = await cli(['image', 'read', png(dir), '--preview', at], dir)
    expect(JSON.parse(again.stdout).code).toBe('output_exists')
    const source = png(dir)
    const before = readFileSync(source)
    const over = await cli(['image', 'read', source, '--preview', source, '--force'], dir)
    expect(over.code).not.toBe(0)
    expect(readFileSync(source)).toEqual(before)
    // the preview section alone
    const only = await cli(
      ['image', 'read', png(dir), '--part', 'preview', '--preview', at, '--force'],
      dir,
    )
    expect(JSON.parse(only.stdout).detail.text).toMatch(/^preview: /)
    expect(JSON.parse(only.stdout).detail.previews).toEqual([{ path: at }])
  })

  it('JPEG and WebP are refused with unavailable and a next step when no browser is found', async () => {
    const error = await noBrowser
      .decode(new Uint8Array([0xff, 0xd8]), 'photo.jpg (JPEG)')
      .catch((e: unknown) => e)
    expect(error).toBeInstanceOf(CliError)
    expect((error as CliError).code).toBe('unavailable')
    expect((error as CliError).detail).toMatchObject({ needs: 'browser' })
    expect((error as CliError).suggestion).toMatch(/CHROME_PATH/)
    expect((error as CliError).suggestion).toMatch(/--lossless/)
    const doc = new PictureDoc(64, 48, pixels())
    await expect(
      encodePicture(doc, 'jpeg', {}, noBrowser, new Uint8Array(0)),
    ).rejects.toMatchObject({ code: 'unavailable' })
  })

  it('convert routes pictures between formats', async () => {
    const dir = tempDir()
    const r = await cli(['convert', png(dir), '--to', 'gif', '--colors', '64'], dir)
    expect(r.code, r.stdout).toBe(0)
    expect(JSON.parse(r.stdout).detail).toMatchObject({
      from: 'png',
      saved: { format: 'GIF', colors: 64 },
    })
    expect(ascii(new Uint8Array(readFileSync(join(dir, 'grad.gif'))), 0, 3)).toBe('GIF')
    const tif = await cli(['convert', join(dir, 'grad.gif'), '--to', 'tif'], dir)
    expect(tif.code, tif.stdout).toBe(0)
    const refused = await cli(
      ['convert', png(dir), '--to', 'psd', '--quality', '50', '--out', 'x.psd'],
      dir,
    )
    expect(JSON.parse(refused.stdout).code).toBe('invalid_argument')
    const help = await run(['help', 'convert'], { cwd: dir, env })
    expect(help.stdout).toContain('png/jpg/webp/gif/psd/gladimage/tif/tga/bmp/avif→each other')
  })

  it.skipIf(!findBrowser())(
    'image apply reads a WebP and writes a JPEG with --quality',
    async () => {
      const dir = tempDir()
      // a library picture is a WebP: resized and delivered as JPEG in one call
      writeFileSync(join(dir, 'lib.webp'), webpLossless(pixels(false)))
      const r = await cli(
        [
          'image',
          'apply',
          join(dir, 'lib.webp'),
          '--ops',
          ops(dir, [{ op: 'imageSize', width: 32 }]),
          '--out',
          'web.jpg',
          '--quality',
          '80',
        ],
        dir,
      )
      expect(r.code, r.stdout).toBe(0)
      expect(JSON.parse(r.stdout).detail.saved).toEqual({ format: 'JPEG', quality: 80 })
      expect(imageSize(new Uint8Array(readFileSync(join(dir, 'web.jpg'))))).toEqual({
        width: 32,
        height: 24,
        mime: 'image/jpeg',
      })
    },
  )

  it.skipIf(!findBrowser())('image apply reads a JPEG and writes a lossy WebP', async () => {
    const dir = tempDir()
    const jpg = await cli(['convert', png(dir, 'g.png', false), '--to', 'jpg'], dir)
    expect(jpg.code, jpg.stdout).toBe(0)
    const read = await cli(
      ['image', 'read', join(dir, 'g.jpg'), '--part', 'pixels', '--preview', join(dir, 'p.png')],
      dir,
    )
    expect(JSON.parse(read.stdout).detail).toMatchObject({ format: 'jpeg', width: 64, height: 48 })
    const r = await cli(
      ['image', 'apply', join(dir, 'g.jpg'), '--out', 'g.webp', '--quality', '60'],
      dir,
    )
    expect(r.code, r.stdout).toBe(0)
    const bytes = new Uint8Array(readFileSync(join(dir, 'g.webp')))
    expect(ascii(bytes, 8, 4)).toBe('WEBP')
    expect(ascii(bytes, 12, 4)).not.toBe('VP8L')
  })
})

describe('mcp image formats', () => {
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

  it('image_read part preview attaches the PNG over MCP', async () => {
    const path = png(dir)
    const r = await client.callTool({
      name: 'image_read',
      arguments: { file: path, part: 'preview' },
    })
    const content = r.content as { type: string; mimeType?: string; text?: string }[]
    expect(r.isError, content[0]?.text).not.toBe(true)
    expect(content.filter((c) => c.type === 'image').map((c) => c.mimeType)).toEqual(['image/png'])
    // the plain read names the path only
    const plain = await client.callTool({ name: 'image_read', arguments: { file: path } })
    expect((plain.content as { type: string }[]).some((c) => c.type === 'image')).toBe(false)
    expect((plain.content as { text?: string }[])[0]?.text).toMatch(/preview: .*\.png/)
    // the save options as fields
    const saved = await client.callTool({
      name: 'image_apply',
      arguments: { file: path, ops: [], out: join(dir, 'mcp.webp'), lossless: true },
    })
    expect(saved.isError, JSON.stringify(saved.content)).not.toBe(true)
    expect(ascii(new Uint8Array(readFileSync(join(dir, 'mcp.webp'))), 12, 4)).toBe('VP8L')
  })
})
