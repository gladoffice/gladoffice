// SPDX-License-Identifier: Apache-2.0
// An MP4 whose sound could only be Opus (no AAC in the browser and the bundled encoder not
// running either) says so with `audio_opus` (docs/spec/video.md, 6, MP4 from the CLI and MCP).
// The page's export is stubbed, so no browser runs; video-export.test.ts runs the real one.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { run, tempDir } from './helpers'

const MP4 = new Uint8Array([0, 0, 0, 8, 0x66, 0x74, 0x79, 0x70])
const sound = vi.hoisted(() => ({ codec: 'opus' as string | null }))

vi.mock('../src/formats/headless-export', () => ({
  headlessExport: async () => ({
    bytes: MP4,
    fonts: { missing: [] },
    made: {
      bytes: MP4.length,
      ext: 'mp4',
      notes: sound.codec === 'opus' ? ['opus-sound'] : [],
      simplified: [],
      skipped: [],
      width: 320,
      height: 180,
      frames: 1,
      duration: 100,
      video: 'avc1.42001f',
      audio: sound.codec,
      captions: false,
    },
  }),
}))

const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off', GLADOFFICE_ALLOWED_ROOTS: '' }
const cli = (argv: string[], cwd: string) => run([...argv, '--json'], { cwd, env })

describe('the sound codec of an MP4 export', () => {
  it('an MP4 with Opus sound warns audio_opus, and one with AAC does not', async () => {
    const dir = tempDir()
    const made = await cli(['design', 'create', '--blank', '320x180', '--out', 'clip.glad'], dir)
    expect(made.code, made.stdout).toBe(0)
    const opus = await cli(['convert', 'clip.glad', '--to', 'mp4', '--out', 'opus.mp4'], dir)
    expect(opus.code, opus.stdout).toBe(0)
    expect(opus.json().detail.audio_codec).toBe('opus')
    expect(opus.json().warnings).toContainEqual(expect.objectContaining({ code: 'audio_opus' }))
    expect(new Uint8Array(readFileSync(join(dir, 'opus.mp4')))).toEqual(MP4)
    sound.codec = 'aac'
    const aac = await cli(['convert', 'clip.glad', '--to', 'mp4', '--out', 'aac.mp4'], dir)
    expect(aac.code, aac.stdout).toBe(0)
    expect(aac.json().detail.audio_codec).toBe('aac')
    expect(aac.json().warnings ?? []).not.toContainEqual(
      expect.objectContaining({ code: 'audio_opus' }),
    )
  })
})
