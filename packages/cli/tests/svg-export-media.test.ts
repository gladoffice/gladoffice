// SPDX-License-Identifier: Apache-2.0
// `gladoffice svg export` and `convert` for an SVG drawing as PDF, GIF, MP4 and PNG frames
// (docs/spec/svg-editor.md, Samples, (f)): the SVG editor's own exporters.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strToU8, zipSync } from 'fflate'
import { PDFDocument } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import { findBrowser } from '../src/formats/diagrams'
import { writeFrames } from '../src/formats/svg-media'
import { run, tempDir } from './helpers'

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
