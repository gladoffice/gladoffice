// SPDX-License-Identifier: Apache-2.0
// Clips from outside in a video in the CLI (docs/spec/video.md, 11, Clips from outside): a
// video file added through the ops, design check's report of each clip, render's frames.
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run, tempDir } from './helpers'

const REPO = join(__dirname, '../../..')
/** a 1 s 160 x 120 H.264 clip with an AAC track */
const CLIP = join(REPO, 'e2e/fixtures/conversion-matrix/viewers/clip.mp4')

async function apply(file: string, ops: unknown[]) {
  const opsFile = join(tempDir(), 'ops.json')
  writeFileSync(opsFile, JSON.stringify(ops))
  return run(['design', 'apply', file, '--ops', opsFile, '--json'])
}

/** a new 16:9 video with the clip added as `hero` over its whole frame */
async function heroVideo(dir: string) {
  const file = join(dir, 'hero.glad')
  const made = await run(['design', 'create', '--kind', 'video', '--out', file, '--json'])
  expect(made.code, made.stdout).toBe(0)
  const clip = join(dir, 'shot.mp4')
  copyFileSync(CLIP, clip)
  const r = await apply(file, [
    { op: 'setSceneLength', page: 0, length: 2000 },
    {
      op: 'addElement',
      page: 0,
      element: { type: 'image', id: 'hero', src: clip, x: 0, y: 0, width: 1920, height: 1080 },
    },
    { op: 'setMediaClip', id: 'hero', fadeIn: 200 },
  ])
  expect(r.code, r.stdout).toBe(0)
  return file
}

describe('gladoffice design: clips from outside', () => {
  it('a video file path in addElement is a video element with its length', async () => {
    const file = await heroVideo(tempDir())
    const el = JSON.parse(readFileSync(file, 'utf8')).pages[0].elements[0]
    expect(el).toMatchObject({
      id: 'hero',
      type: 'media',
      kind: 'video',
      mimeType: 'video/mp4',
      duration: 1000,
      width: 1920,
      height: 1080,
    })
    expect(el.src).toMatch(/^data:video\/mp4;base64,/)
  })

  it('design check reports each clip and that its frames are not checked', async () => {
    const file = await heroVideo(tempDir())
    const r = await run(['design', 'check', file, '--json'])
    const clip = r.json().detail.issues.find((i: { code: string }) => i.code === 'media_clip')
    expect(clip, r.stdout).toMatchObject({ level: 'info', path: 'page 0' })
    expect(clip.message).toMatch(/^video hero: 1\.0 s, 160x120, with sound, 9 KB/)
    expect(clip.message).toContain('its frames and its sound are not checked')
  })
})
