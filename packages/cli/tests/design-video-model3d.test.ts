// SPDX-License-Identifier: Apache-2.0
// 3D clips for outside agents (docs/spec/video.md, 12, Outside agents): a library id or a .glb
// path in addModel3d, render's picture of the model and the HyperFrames export's viewer and GLB.
import { copyFileSync, readFileSync, truncateSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PNG } from 'pngjs'
import { unzipSync } from 'fflate'
import { findBrowser } from '../src/formats/diagrams'
import { readGladFile, run, tempDir, writeGladFile } from './helpers'

const CAR = join(__dirname, '../../model-library/files/models/kenney-car-race.glb')
/** a 1 s 160 x 120 H.264 clip */
const CLIP = join(__dirname, '../../../e2e/fixtures/conversion-matrix/viewers/clip.mp4')

async function apply(file: string, ops: unknown[]) {
  const opsFile = join(tempDir(), 'ops.json')
  writeFileSync(opsFile, JSON.stringify(ops))
  return run(['design', 'apply', file, '--ops', opsFile, '--json'])
}

/** a small video with the library car turning on its one scene */
async function carVideo(dir: string) {
  const file = join(dir, 'car.glad')
  const created = await run([
    'design',
    'create',
    '--kind',
    'video',
    '--blank',
    '640x360',
    '--out',
    file,
    '--json',
  ])
  expect(created.code, created.stdout).toBe(0)
  const r = await apply(file, [
    { op: 'setSceneLength', page: 0, length: 1000 },
    {
      op: 'addModel3d',
      page: 0,
      src: 'model:kenney-car-race',
      id: 'car',
      x: 120,
      y: 40,
      width: 400,
      height: 300,
    },
    { op: 'setModel3dCamera', id: 'car', turn: 40 },
  ])
  expect(r.code, r.stdout).toBe(0)
  return file
}

/** samples inside the car's box drawn in `a` that are white page again in `b` */
function uncovered(a: PNG, b: PNG, keep = false): number {
  const ink = (png: PNG, i: number) => 765 - png.data[i]! - png.data[i + 1]! - png.data[i + 2]! > 60
  let n = 0
  for (let y = 40; y < 340; y += 2)
    for (let x = 120; x < 520; x += 2) {
      const i = (y * a.width + x) * 4
      if (ink(a, i) && ink(b, i) === keep) n++
    }
  return n
}
/** samples inside the car's box drawn in both */
const shared = (a: PNG, b: PNG) => uncovered(a, b, true)

describe('gladoffice design: 3D clips for outside agents', () => {
  it('addModel3d takes a library id and a .glb path in the CLI', async () => {
    const dir = tempDir()
    const file = await carVideo(dir)
    copyFileSync(CAR, join(dir, 'mine.glb'))
    const r = await apply(file, [
      { op: 'addModel3d', page: 0, src: join(dir, 'mine.glb'), id: 'mine' },
    ])
    expect(r.code, r.stdout).toBe(0)
    const els = (await readGladFile(file)).pages[0].elements
    expect(els.map((e: { id: string; type: string }) => [e.id, e.type])).toEqual([
      ['car', 'model3d'],
      ['mine', 'model3d'],
    ])
    const bad = await apply(file, [{ op: 'addModel3d', page: 0, src: 'model:no-such-model' }])
    expect(bad.code).not.toBe(0)
    expect(bad.stdout).toContain('GLB (binary glTF)')
    // a .glb over the 50 MB a model may have is refused before it is read
    const huge = join(dir, 'huge.glb')
    writeFileSync(huge, '')
    truncateSync(huge, 51 * 1024 * 1024)
    const big = await apply(file, [{ op: 'addModel3d', page: 0, src: huge }])
    expect(big.code).not.toBe(0)
    expect(big.stdout).toContain('50 MB')
    // the first test of the file loads the design command cold, which takes long under load;
    // a timeout here would leave the half-loaded module to the next tests ("m.run is not a function")
  }, 400_000)

  it.skipIf(!findBrowser())(
    'render draws a 3D model added by the CLI, not its stand-in',
    async () => {
      const dir = tempDir()
      const file = await carVideo(dir)
      const out = await run(['render', file, '--out', join(dir, 'png'), '--json'])
      expect(out.code, out.stdout).toBe(0)
      const png = PNG.sync.read(readFileSync(out.json().detail.files[0].path))
      // the stand-in is one icon on a flat frame; the model is shaded in many colours
      const colours = new Set<string>()
      for (let y = 40; y < 340; y += 3)
        for (let x = 120; x < 520; x += 3) {
          const i = (y * png.width + x) * 4
          colours.add(png.data.subarray(i, i + 3).join())
        }
      // the result's warnings say why when the model is a stand-in
      expect(colours.size, out.stdout).toBeGreaterThan(40)
    },
    180_000,
  )

  it.skipIf(!findBrowser())(
    'render --time turns a turning 3D model',
    async () => {
      const dir = tempDir()
      const file = await carVideo(dir)
      const shot = async (time: number) => {
        const out = await run([
          'render',
          file,
          '--time',
          String(time),
          '--out',
          join(dir, `t${time}`),
          '--json',
        ])
        expect(out.code, out.stdout).toBe(0)
        return PNG.sync.read(readFileSync(out.json().detail.files[0].path))
      }
      // 40° a second: 36° apart, the car's outline moves within its box
      const [a, b] = [await shot(0), await shot(900)]
      let changed = 0
      for (let y = 40; y < 340; y += 2)
        for (let x = 120; x < 520; x += 2) {
          const i = (y * a.width + x) * 4
          if (Math.abs(a.data[i]! - b.data[i]!) + Math.abs(a.data[i + 1]! - b.data[i + 1]!) > 30)
            changed++
        }
      expect(changed).toBeGreaterThan(500)
      // the turned car alone: where the car stood at the start is page again, not its poster
      expect(uncovered(a, b), 'the poster shows under the turned car').toBeGreaterThan(200)
    },
    180_000,
  )

  it.skipIf(!findBrowser())(
    "render --transitions turns the outgoing scene's model too",
    async () => {
      const dir = tempDir()
      const file = await carVideo(dir)
      const doc = await readGladFile(file)
      doc.pages[0].advanceAfter = 1000
      doc.pages.push({
        ...doc.pages[0],
        id: 'two',
        elements: [],
        transition: { effect: 'fade', duration: 1000 },
      })
      await writeGladFile(file, doc)
      const shot = async (time: number, extra: string[] = []) => {
        const out = await run([
          'render',
          file,
          '--time',
          String(time),
          ...extra,
          '--out',
          join(dir, `t${time}`),
          '--json',
        ])
        expect(out.code, out.stdout).toBe(0)
        return PNG.sync.read(readFileSync(out.json().detail.files[0].path))
      }
      // under the fade the car is at the end of its scene, not back at its starting pose
      const [start, turned, fading] = [
        await shot(0),
        await shot(990),
        await shot(1100, ['--transitions']),
      ]
      expect(uncovered(start, fading)).toBeGreaterThan(200)
      // and it is there: drawn where the scene's own last frame draws it
      expect(shared(turned, fading)).toBeGreaterThan(0.8 * shared(turned, turned))
    },
    300_000,
  )

  it.skipIf(!findBrowser())(
    'render says which element it draws as a placeholder box',
    async () => {
      const dir = tempDir()
      const file = join(dir, 'deck.glad')
      const made = await run(['design', 'create', '--blank', '640x360', '--out', file, '--json'])
      expect(made.code, made.stdout).toBe(0)
      copyFileSync(CLIP, join(dir, 'shot.mp4'))
      const r = await apply(file, [
        {
          op: 'addElement',
          page: 0,
          element: {
            type: 'image',
            id: 'shot',
            src: join(dir, 'shot.mp4'),
            x: 0,
            y: 0,
            width: 320,
            height: 180,
          },
        },
      ])
      expect(r.code, r.stdout).toBe(0)
      const out = await run(['render', file, '--out', join(dir, 'png'), '--json'])
      expect(out.code, out.stdout).toBe(0)
      const warning = out.json().warnings.find((w: { code: string }) => w.code === 'stand_in')
      expect(warning.message).toContain('video shot')
    },
    180_000,
  )

  it.skipIf(!findBrowser())(
    "the CLI's HyperFrames export carries a moving 3D model's viewer and GLB",
    async () => {
      const dir = tempDir()
      const file = await carVideo(dir)
      const zip = join(dir, 'car.zip')
      const out = await run(['convert', file, '--to', 'hyperframes', '--out', zip, '--json'])
      expect(out.code, out.stdout).toBe(0)
      const names = Object.keys(unzipSync(readFileSync(zip)))
      expect(names).toContain('js/model-viewer.js')
      expect(names).toContain('media/model-1.glb')
    },
    180_000,
  )
})
