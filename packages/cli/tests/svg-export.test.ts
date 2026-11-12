// SPDX-License-Identifier: Apache-2.0
// `gladoffice svg export` (docs/spec/svg-editor.md, Samples, (f)): a frame as PNG or WebP,
// the animation as Lottie JSON or dotLottie.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { unzipSync, strFromU8 } from 'fflate'
import { describe, expect, it } from 'vitest'
import { exportFile } from '../src/commands/svg-run'
import { exportSize } from '../src/formats/svg-export'
import { findBrowser } from '../src/formats/diagrams'
import type { ParsedArgs } from '../src/args'
import type { CommandContext } from '../src/registry'
import type { Warning } from '../src/result'
import { run, tempDir } from './helpers'

const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' }
const cli = (argv: string[], cwd: string) => run([...argv, '--json'], { cwd, env })

/** an animated drawing made with svg create and svg apply; with `text`, a text layer too */
async function drawing(dir: string, text = false): Promise<string> {
  const path = join(dir, 'ball.svg')
  expect(
    (await cli(['svg', 'create', '--out', path, '--width', '640', '--height', '360'], dir)).code,
  ).toBe(0)
  const ops = [
    { op: 'addEllipse', id: 'ball', cx: 100, cy: 180, rx: 40, ry: 40, fill: '#ff8800' },
    ...(text ? [{ op: 'addText', id: 'label', x: 20, y: 40, text: 'Hi' }] : []),
    { op: 'setTiming', duration: 1000 },
    {
      op: 'setKeys',
      node: 'ball',
      property: 'x',
      keys: [
        { time: 0, value: 60 },
        { time: 1000, value: 500 },
      ],
    },
  ]
  writeFileSync(join(dir, 'ops.json'), JSON.stringify(ops))
  const applied = await cli(['svg', 'apply', path, '--ops', join(dir, 'ops.json')], dir)
  expect(applied.code, applied.stderr).toBe(0)
  return path
}

describe('svg export', () => {
  it('svg export writes Lottie and dotLottie with the export warnings', async () => {
    const dir = tempDir()
    const path = await drawing(dir)
    const lottie = await cli(
      ['svg', 'export', path, '--format', 'lottie', '--out', 'ball.json'],
      dir,
    )
    expect(lottie.code, lottie.stderr).toBe(0)
    expect(lottie.json().warnings).toBeUndefined()
    const json = JSON.parse(readFileSync(join(dir, 'ball.json'), 'utf8'))
    expect(json).toMatchObject({ w: 640, h: 360, op: 30 })
    expect(json.layers.length).toBeGreaterThan(0)

    const dot = await cli(
      ['svg', 'export', path, '--format', 'dotlottie', '--out', 'ball.lottie'],
      dir,
    )
    expect(dot.code, dot.stderr).toBe(0)
    const files = unzipSync(new Uint8Array(readFileSync(join(dir, 'ball.lottie'))))
    expect(JSON.parse(strFromU8(files['manifest.json']!)).animations).toHaveLength(1)

    // what the Lottie subset leaves out is a result warning; the file is still written
    const other = tempDir()
    const withText = await drawing(other, true)
    const warned = await cli(
      ['svg', 'export', withText, '--format', 'lottie', '--out', 'x.json'],
      other,
    )
    expect(warned.code).toBe(0)
    expect(warned.json().warnings).toEqual([
      expect.objectContaining({
        code: 'lottie_export',
        message: expect.stringMatching(/Text node/),
      }),
    ])
  })

  it('svg export refuses a format its output name does not have', async () => {
    const dir = tempDir()
    const path = await drawing(dir)
    const wrong = await cli(['svg', 'export', path, '--format', 'png', '--out', 'ball.webp'], dir)
    expect(wrong.code).toBe(1)
    expect(wrong.stderr + wrong.stdout).toMatch(/a png export is a \.png file/)
    const unknown = await cli(['svg', 'export', path, '--format', 'gif', '--out', 'ball.gif'], dir)
    expect(unknown.code).toBe(1)
    const two = await cli(
      ['svg', 'export', path, '--format', 'png', '--out', 'a.png', '--width', '10', '--scale', '2'],
      dir,
    )
    expect(two.code).toBe(1)
  })

  it('a frame is sized by width, height or scale, the other side in proportion', () => {
    const artboard = { width: 640, height: 360 }
    expect(exportSize(artboard, { width: 480 })).toEqual({ width: 480, height: 270 })
    expect(exportSize(artboard, { height: 480 })).toEqual({ width: 853, height: 480 })
    expect(exportSize(artboard, { scale: 2 })).toEqual({ width: 1280, height: 720 })
    expect(exportSize(artboard, {})).toEqual(artboard)
  })

  it('a frame hands the browser the pose at its time over the chosen ground', async () => {
    const dir = tempDir()
    const path = await drawing(dir)
    const calls: { svg: string; width: number; height: number; type: string }[] = []
    const warnings: Warning[] = []
    const ctx: CommandContext = { cwd: dir, env, log: () => {}, warn: (w) => warnings.push(w) }
    const args = (flags: Record<string, string>): ParsedArgs => ({
      positionals: ['export', path],
      flags,
    })
    const fake = () => async (svg: string, width: number, height: number, type: string) => {
      calls.push({ svg, width, height, type })
      return new Uint8Array([1, 2, 3])
    }
    await exportFile(
      path,
      args({ format: 'webp', out: 'a.webp', time: '1000', width: '480', background: '#ffffff' }),
      ctx,
      fake,
    )
    expect(calls[0]).toMatchObject({ width: 480, height: 270, type: 'image/webp' })
    expect(calls[0]!.svg).toMatch(/fill="#ffffff"/)
    // at 1000 ms the ball has moved to x = 500 (its centre)
    expect(calls[0]!.svg).toMatch(/cx="500"|translate\(500|500/)
    expect([...readFileSync(join(dir, 'a.webp'))]).toEqual([1, 2, 3])
    // no browser: the reason, and nothing written
    await expect(
      exportFile(path, args({ format: 'png', out: 'b.png' }), ctx, () => null),
    ).rejects.toThrow(/needs Chrome, Chromium or Edge/)
  })

  it.skipIf(!findBrowser())('svg export draws a frame at a time as PNG and WebP', async () => {
    const dir = tempDir()
    const path = await drawing(dir)
    const png = await cli(
      [
        'svg',
        'export',
        path,
        '--format',
        'png',
        '--out',
        'f.png',
        '--time',
        '500',
        '--scale',
        '0.5',
      ],
      dir,
    )
    expect(png.code, png.stderr).toBe(0)
    const bytes = readFileSync(join(dir, 'f.png'))
    expect(bytes.subarray(1, 4).toString()).toBe('PNG')
    expect(bytes.readUInt32BE(16)).toBe(320)
    const webp = await cli(
      ['svg', 'export', path, '--format', 'webp', '--out', 'f.webp', '--width', '480'],
      dir,
    )
    expect(webp.code, webp.stderr).toBe(0)
    const head = readFileSync(join(dir, 'f.webp'))
    expect(head.subarray(0, 4).toString()).toBe('RIFF')
    expect(head.subarray(8, 12).toString()).toBe('WEBP')
  })
})
