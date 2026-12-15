// SPDX-License-Identifier: Apache-2.0
// A video file as a GIF from the CLI (docs/spec/viewers.md, Video › CLI and MCP): the Video
// viewer's own Save As GIF on the CLI's design page in a local Chrome.
import { copyFileSync, existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { gifFrames } from '@gladoffice/image-editor/formats/gif-frames'
import { findBrowser } from '../src/formats/diagrams'
import { run, tempDir } from './helpers'

const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' }
const cli = (argv: string[], cwd: string) => run([...argv, '--json'], { cwd, env })
const FIXTURES = join(__dirname, '../../../e2e/fixtures/conversion-matrix/viewers')

/** the fixture `clip.<ext>` (160 × 120, 1 s at 15 fps) copied into `dir` */
const clip = (dir: string, ext: string) => {
  const path = join(dir, `clip.${ext}`)
  copyFileSync(join(FIXTURES, `clip.${ext}`), path)
  return path
}

describe('video → gif', () => {
  it('refuses a frame rate or width beyond the limits and a part that ends before it starts', async () => {
    const dir = tempDir()
    const input = clip(dir, 'mp4')
    for (const [flags, message] of [
      [['--fps', '30'], '--fps 30 is not a whole number from 1 to 24'],
      [['--width', '1000'], '--width 1000 is not a whole number from 16 to 720'],
      [['--start', '0.8', '--end', '0.2'], '--end 0.2 is not after --start 0.8'],
      [['--end', '0'], '--end 0 is not after --start 0'],
    ] as const) {
      const r = await cli(['convert', input, '--to', 'gif', ...flags], dir)
      expect(r.code, r.stdout).not.toBe(0)
      expect(r.json()).toMatchObject({ code: 'invalid_argument' })
      expect(r.json().message).toContain(message)
    }
    expect(existsSync(join(dir, 'clip.gif'))).toBe(false)
  }, 180_000)

  it('export lists gif for a video', async () => {
    const dir = tempDir()
    const listed = await cli(['export', clip(dir, 'webm')], dir)
    const formats = listed.json().detail.formats as { format: string; tool?: string }[]
    expect(formats.map((f) => f.format)).toContain('gif')
  }, 120_000)

  it.skipIf(!findBrowser())(
    'convert writes a video as a GIF with the width, frame rate and part asked',
    async () => {
      const dir = tempDir()
      const input = clip(dir, 'mp4')
      const r = await cli(
        [
          'convert',
          input,
          '--to',
          'gif',
          '--width',
          '720',
          '--fps',
          '10',
          '--start',
          '0.2',
          '--end',
          '0.8',
          '--out',
          'part.gif',
        ],
        dir,
      )
      expect(r.code, r.stdout + r.stderr).toBe(0)
      // never scaled up: the video's own 160 × 120; 0.6 s × 10 fps = 6 moments
      expect(r.json().detail).toMatchObject({
        format: 'gif',
        width: 160,
        height: 120,
        fps: 10,
        frames: 6,
        start: 0.2,
        end: 0.8,
      })
      const gif = gifFrames(new Uint8Array(readFileSync(join(dir, 'part.gif'))))!
      expect(gif).not.toBeNull()
      expect([gif.width, gif.height]).toEqual([160, 120])
      expect(gif.layers.length).toBeGreaterThan(1)
      expect(gif.layers.length).toBeLessThanOrEqual(6)
      // the frames last the part
      expect(gif.layers.reduce((s, l) => s + (l.delay ?? 0), 0)).toBe(600)

      // a WebM, whole, at the start values: 480 px at most (160 here) and 15 fps
      const whole = await cli(['convert', clip(dir, 'webm'), '--to', 'gif'], dir)
      expect(whole.code, whole.stdout + whole.stderr).toBe(0)
      const detail = whole.json().detail
      expect(detail).toMatchObject({ width: 160, height: 120, fps: 15, start: 0 })
      // the recorded WebM's length is found by the page (its header says none)
      expect(detail.end).toBeGreaterThan(0.9)
      expect(detail.frames).toBe(Math.ceil(detail.end * 15 - 1e-9))
      expect(existsSync(join(dir, 'clip.gif'))).toBe(true)
    },
    180_000,
  )
})
