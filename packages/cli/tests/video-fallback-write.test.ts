// SPDX-License-Identifier: Apache-2.0
// A video the browser could only write as WebM goes beside the asked name, and that file is
// an output like the asked one: an existing one is kept without --force (Codex review
// cli-parity r2 P1; docs/spec/conversions.md, Headless exports). The exporters are stubbed,
// so no browser runs.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { run, tempDir } from './helpers'

const WEBM = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3])

vi.mock('../src/formats/headless-export', () => ({
  headlessExport: async () => ({
    bytes: WEBM,
    fonts: { missing: [] },
    made: {
      bytes: WEBM.length,
      ext: 'webm',
      notes: [],
      simplified: [],
      skipped: [],
      width: 320,
      height: 180,
      frames: 1,
      duration: 100,
      video: 'vp9',
      audio: null,
      captions: false,
    },
  }),
}))

vi.mock('../src/formats/svg-media', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  mediaFile: async () => ({ bytes: WEBM, extension: 'webm', warnings: [] }),
}))

const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off', GLADOFFICE_ALLOWED_ROOTS: '' }
const cli = (argv: string[], cwd: string) => run([...argv, '--json'], { cwd, env })

describe('the WebM fallback of an MP4 export', () => {
  it('convert keeps an existing .webm beside the asked .mp4 without --force', async () => {
    const dir = tempDir()
    const made = await cli(['design', 'create', '--blank', '320x180', '--out', 'clip.glad'], dir)
    expect(made.code, made.stdout).toBe(0)
    writeFileSync(join(dir, 'clip.webm'), 'mine')
    const refused = await cli(['convert', 'clip.glad', '--to', 'mp4'], dir)
    expect(refused.json(), refused.stdout).toMatchObject({ status: 'error', code: 'output_exists' })
    expect(readFileSync(join(dir, 'clip.webm'), 'utf8')).toBe('mine')
    const forced = await cli(['convert', 'clip.glad', '--to', 'mp4', '--force'], dir)
    expect(forced.code, forced.stdout).toBe(0)
    expect(forced.json().output_path).toBe(join(dir, 'clip.webm'))
    expect(new Uint8Array(readFileSync(join(dir, 'clip.webm')))).toEqual(WEBM)
  })

  it('svg export keeps an existing .webm beside the asked .mp4 without --force', async () => {
    const dir = tempDir()
    const made = await cli(
      ['svg', 'create', '--out', 'ball.svg', '--width', '20', '--height', '20'],
      dir,
    )
    expect(made.code, made.stdout).toBe(0)
    writeFileSync(join(dir, 'ball.webm'), 'mine')
    const argv = ['svg', 'export', 'ball.svg', '--format', 'mp4', '--out', 'ball.mp4']
    const refused = await cli(argv, dir)
    expect(refused.json()).toMatchObject({ status: 'error', code: 'output_exists' })
    expect(readFileSync(join(dir, 'ball.webm'), 'utf8')).toBe('mine')
    const forced = await cli([...argv, '--force'], dir)
    expect(forced.code, forced.stdout).toBe(0)
    expect(new Uint8Array(readFileSync(join(dir, 'ball.webm')))).toEqual(WEBM)
  })
})
