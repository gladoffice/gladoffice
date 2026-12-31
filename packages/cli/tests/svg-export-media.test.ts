// SPDX-License-Identifier: Apache-2.0
// `gladoffice svg export` and `convert` for an SVG drawing as PDF, GIF, MP4 and PNG frames
// (docs/spec/svg-editor.md, Samples, (f)): the SVG editor's own exporters.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strToU8, zipSync } from 'fflate'
import { PDFDocument } from 'pdf-lib'
import { PNG } from 'pngjs'
import { describe, expect, it, vi } from 'vitest'
import { findBrowser } from '../src/formats/diagrams'
import { writeFrames } from '../src/formats/svg-media'
import { run, tempDir } from './helpers'

const away = vi.hoisted(() => ({ browser: false }))
vi.mock('../src/browser-path', async (original) => {
  const real = await original<typeof import('../src/browser-path')>()
  return {
    ...real,
    findBrowser: (from?: NodeJS.ProcessEnv) => (away.browser ? null : real.findBrowser(from)),
  }
})

const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' }
const cli = (argv: string[], cwd: string) => run([...argv, '--json'], { cwd, env })
const browser = !!findBrowser()

/** a drawing made with svg create and svg apply; animated unless `still` */
async function drawing(dir: string, still = false): Promise<string> {
  const path = join(dir, 'ball.svg')
  expect(
    (await cli(['svg', 'create', '--out', path, '--width', '200', '--height', '100'], dir)).code,
  ).toBe(0)
  const ops = [
    {
      op: 'addEllipse',
      id: 'ball',
      cx: 40,
      cy: 50,
      rx: 20,
      ry: 20,
      fill: {
        from: { x: -20, y: 0 },
        to: { x: 20, y: 0 },
        stops: [
          { offset: 0, color: '#ffffff' },
          { offset: 1, color: '#ff8800' },
        ],
      },
    },
    ...(still
      ? []
      : [
          { op: 'setTiming', duration: 500, fps: 10 },
          {
            op: 'setKeys',
            node: 'ball',
            property: 'x',
            keys: [
              { time: 0, value: 40 },
              { time: 500, value: 160 },
            ],
          },
        ]),
  ]
  writeFileSync(join(dir, 'ops.json'), JSON.stringify(ops))
  const applied = await cli(['svg', 'apply', path, '--ops', join(dir, 'ops.json')], dir)
  expect(applied.code, applied.stderr).toBe(0)
  return path
}

describe('svg export: PDF and media', () => {
  it('svg export writes a vector PDF without a browser', async () => {
    const dir = tempDir()
    const path = await drawing(dir)
    const res = await run(['svg', 'export', path, '--format', 'pdf', '--out', 'b.pdf', '--json'], {
      cwd: dir,
      // no browser on the path: the PDF does not need one
      env: { ...env, CHROME_PATH: join(dir, 'none'), PATH: '' },
    })
    expect(res.code, res.stderr).toBe(0)
    expect(res.json().detail).toMatchObject({ format: 'pdf', pagePt: { width: 150, height: 75 } })
    const pdf = readFileSync(join(dir, 'b.pdf'))
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-')
    expect((await PDFDocument.load(pdf)).getPage(0).getSize()).toEqual({ width: 150, height: 75 })
  })

  it('svg export refuses video for a drawing that does not move', async () => {
    const dir = tempDir()
    const path = await drawing(dir, true)
    const res = await cli(['svg', 'export', path, '--format', 'gif', '--out', 'b.gif'], dir)
    expect(res.code).not.toBe(0)
    expect(res.stderr + res.stdout).toMatch(/needs an animation/)
    expect(res.stderr + res.stdout).toMatch(/setKeys/)
  })

  it('convert routes .svg to pdf and the media formats', async () => {
    const dir = tempDir()
    const path = await drawing(dir)
    const res = await cli(['convert', path, '--to', 'pdf'], dir)
    expect(res.code, res.stderr).toBe(0)
    expect(readFileSync(join(dir, 'ball.pdf')).subarray(0, 5).toString()).toBe('%PDF-')
    const help = await cli(['convert', path, '--to', 'docx'], dir)
    expect(help.code).not.toBe(0)
    // a refusal lists the source's targets (docs/spec/conversions.md, Export front door)
    expect(help.json().detail.supported).toEqual(
      expect.arrayContaining(['pdf', 'png', 'gif', 'mp4', 'webm', 'zip', 'lottie']),
    )
  })

  it('convert svg→pdf fits the vectors on paper', async () => {
    const dir = tempDir()
    const res = await cli(['convert', await drawing(dir), '--to', 'pdf', '--page-size', 'a4'], dir)
    expect(res.code, res.stderr).toBe(0)
    const { width, height } = (await PDFDocument.load(readFileSync(join(dir, 'ball.pdf'))))
      .getPage(0)
      .getSize()
    expect([width, height]).toEqual([841.89, 595.28])
    const bad = await cli(
      ['convert', join(dir, 'ball.svg'), '--to', 'pdf', '--page-size', 'b5', '--force'],
      dir,
    )
    expect(bad.stderr + bad.stdout).toContain('--page-size b5')
  })

  it.skipIf(!browser)(
    'convert svg→pdf holds a picture where vectors would look different, and says so',
    async () => {
      const dir = tempDir()
      const path = join(dir, 'soft.svg')
      writeFileSync(
        path,
        '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="48"><rect width="40" height="40" style="mix-blend-mode:multiply"/></svg>',
      )
      const res = await cli(['convert', path, '--to', 'pdf'], dir)
      expect(res.code, res.stderr).toBe(0)
      expect(res.json().warnings).toEqual([
        { code: 'pdf_export', message: expect.stringContaining('as a picture') },
      ])
      const pdf = readFileSync(join(dir, 'soft.pdf'))
      expect(pdf.toString('latin1')).toMatch(/\/Subtype\s*\/Image/)
      expect((await PDFDocument.load(pdf)).getPage(0).getSize()).toEqual({ width: 72, height: 36 })
      // without a browser the vectors stay, with what they leave out
      const withoutBrowser = async (file: string) => {
        away.browser = true
        try {
          return await cli(['convert', file, '--to', 'pdf', '--force'], dir)
        } finally {
          away.browser = false
        }
      }
      const bare = await withoutBrowser(path)
      expect(bare.code, bare.stderr).toBe(0)
      expect(readFileSync(join(dir, 'soft.pdf')).toString('latin1')).not.toMatch(
        /\/Subtype\s*\/Image/,
      )
      expect(bare.json().warnings[0].message).toContain('left out')

      // what the import does not read shows in the picture, and is said without one
      const moved = join(dir, 'moved.svg')
      writeFileSync(
        moved,
        '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="48"><rect width="9" height="9" style="transform:translateX(80px)"/></svg>',
      )
      const own = await cli(['convert', moved, '--to', 'pdf'], dir)
      expect(own.code, own.stderr).toBe(0)
      const png = await cli(['convert', 'moved.pdf', '--to', 'png'], dir)
      expect(png.code, png.stderr).toBe(0)
      const { width, data } = PNG.sync.read(readFileSync(png.json().output_path))
      const at = (x: number) => data[(4 * width + Math.round((x * width) / 96)) * 4]
      expect([at(4), at(84)]).toEqual([255, 0])
      const said = await withoutBrowser(moved)
      expect(said.json().warnings[0].message).toContain('reads differently')
    },
  )

  it.skipIf(!browser)(
    "svg export --format gif|mp4 runs the editor's exporter in the browser",
    async () => {
      const dir = tempDir()
      const path = await drawing(dir)
      const gif = await cli(['svg', 'export', path, '--format', 'gif', '--out', 'b.gif'], dir)
      expect(gif.code, gif.stderr).toBe(0)
      expect(readFileSync(join(dir, 'b.gif')).subarray(0, 6).toString()).toBe('GIF89a')
      expect(gif.json().detail).toMatchObject({ width: 200, height: 100, fps: 10 })
      const mp4 = await cli(
        ['svg', 'export', path, '--format', 'mp4', '--out', 'b.mp4', '--scale', '2'],
        dir,
      )
      expect(mp4.code, mp4.stderr).toBe(0)
      const written: string = mp4.json().output_path
      // an MP4, or the WebM fallback with its warning
      if (written.endsWith('.mp4'))
        expect(readFileSync(written).subarray(4, 8).toString()).toBe('ftyp')
      else
        expect(mp4.json().warnings).toEqual([expect.objectContaining({ code: 'video_fallback' })])
    },
  )

  it('svg export names APNG and animated WebP files, and --animated is only for svg→webp', async () => {
    const dir = tempDir()
    const path = await drawing(dir)
    const gif = await cli(['svg', 'export', path, '--format', 'apng', '--out', 'b.gif'], dir)
    expect(gif.code).not.toBe(0)
    expect(gif.stderr + gif.stdout).toMatch(/\.apng file/)
    const webp = await cli(
      ['svg', 'export', path, '--format', 'animated-webp', '--out', 'b.png'],
      dir,
    )
    expect(webp.stderr + webp.stdout).toMatch(/\.webp file/)
    const animated = await cli(['convert', path, '--to', 'gif', '--animated'], dir)
    expect(animated.code).not.toBe(0)
    expect(animated.stderr + animated.stdout).toMatch(/--animated is for svg→webp/)
    const help = await cli(['convert', path, '--to', 'docx'], dir)
    expect(help.json().detail.supported).toEqual(expect.arrayContaining(['apng', 'webp']))
  })

  it.skipIf(!browser)(
    'svg export --format apng|animated-webp writes every frame, the Loop and the transparency',
    async () => {
      const dir = tempDir()
      const path = await drawing(dir)
      const opts = ['--background', 'none']
      const apng = await cli(
        ['svg', 'export', path, '--format', 'apng', '--out', 'b.png', ...opts],
        dir,
      )
      expect(apng.code, apng.stderr).toBe(0)
      expect(apng.json().detail).toMatchObject({ format: 'apng', width: 200, height: 100 })
      const png = readFileSync(join(dir, 'b.png'))
      // IHDR colour type 6 (RGBA), then acTL: 5 frames (500 ms at 10 fps), played forever
      expect(png.subarray(12, 16).toString()).toBe('IHDR')
      expect(png[25]).toBe(6)
      expect(png.subarray(37, 41).toString()).toBe('acTL')
      expect([png.readUInt32BE(41), png.readUInt32BE(45)]).toEqual([5, 0])

      const webp = await cli(['convert', path, '--to', 'webp', '--animated', ...opts], dir)
      expect(webp.code, webp.stderr).toBe(0)
      const anim = readFileSync(join(dir, 'ball.webp'))
      expect([anim.subarray(0, 4).toString(), anim.subarray(8, 16).toString()]).toEqual([
        'RIFF',
        'WEBPVP8X',
      ])
      // animation (0x02) and alpha (0x10); the frames, one ANMF each
      expect(anim[20]! & 0x12).toBe(0x12)
      expect(anim.toString('latin1').split('ANMF').length - 1).toBe(5)
    },
  )

  it.skipIf(!browser)('svg export --format frames writes a folder of PNG frames', async () => {
    const dir = tempDir()
    const path = await drawing(dir)
    const res = await cli(['svg', 'export', path, '--format', 'frames', '--out', 'frames'], dir)
    expect(res.code, res.stderr).toBe(0)
    const files = readdirSync(join(dir, 'frames')).sort()
    // 500 ms at 10 fps
    expect(files).toEqual([
      'frame-0001.png',
      'frame-0002.png',
      'frame-0003.png',
      'frame-0004.png',
      'frame-0005.png',
    ])
    expect(
      readFileSync(join(dir, 'frames', files[0]!))
        .subarray(1, 4)
        .toString(),
    ).toBe('PNG')
    expect(res.json().detail).toMatchObject({ files: 5 })
  })

  it.skipIf(!browser)(
    'svg export --format frames into a non-empty folder needs --force',
    async () => {
      const dir = tempDir()
      const path = await drawing(dir)
      const folder = join(dir, 'frames')
      mkdirSync(folder)
      writeFileSync(join(folder, 'frame-0001.png'), 'earlier render')
      const args = ['svg', 'export', path, '--format', 'frames', '--out', 'frames']
      const refused = await cli(args, dir)
      expect(refused.code).not.toBe(0)
      expect(refused.json().code).toBe('output_exists')
      expect(readdirSync(folder)).toEqual(['frame-0001.png'])
      expect(readFileSync(join(folder, 'frame-0001.png'), 'utf8')).toBe('earlier render')
      const forced = await cli([...args, '--force'], dir)
      expect(forced.code, forced.stderr).toBe(0)
      expect(readdirSync(folder)).toHaveLength(5)
      expect(readFileSync(join(folder, 'frame-0001.png')).subarray(1, 4).toString()).toBe('PNG')
    },
  )
})

describe('writeFrames', () => {
  const zip = zipSync({
    'frame-0001.png': strToU8('new 1'),
    'frame-0002.png': strToU8('new 2'),
    'sprite.png': strToU8('sheet'),
  })

  it('an existing non-empty folder needs --force; nothing in it changes without it', async () => {
    const dir = join(tempDir(), 'frames')
    mkdirSync(dir)
    writeFileSync(join(dir, 'frame-0001.png'), 'old 1')
    await expect(writeFrames(dir, zip, false)).rejects.toMatchObject({
      reason: 'output_exists',
    })
    expect(readdirSync(dir)).toEqual(['frame-0001.png'])
    expect(readFileSync(join(dir, 'frame-0001.png'), 'utf8')).toBe('old 1')
    expect(await writeFrames(dir, zip, true)).toBe(2)
    expect(readdirSync(dir).sort()).toEqual(['frame-0001.png', 'frame-0002.png'])
    expect(readFileSync(join(dir, 'frame-0001.png'), 'utf8')).toBe('new 1')
  })

  it('a new or empty folder is written without --force', async () => {
    const dir = join(tempDir(), 'new', 'frames')
    expect(await writeFrames(dir, zip, false)).toBe(2)
    expect(readdirSync(dir).sort()).toEqual(['frame-0001.png', 'frame-0002.png'])
  })
})
