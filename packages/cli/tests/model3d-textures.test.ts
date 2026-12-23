// SPDX-License-Identifier: Apache-2.0
// Textured models through the CLI in Node (docs/spec/scene3d.md, Saving and opening,
// Textures): pictures are kept as the file has them, also once jsdom is installed; Draco
// decodes with the decoder files the CLI ships (CLI packaging).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { dracoFiles } from '@gladoffice/scene3d-core/io/decoders'
import {
  gltfWith,
  glbPictures,
  png2x2,
  texturedGlb,
} from '../../scene3d-core/tests/io-node-helpers'
import { inlineAsGlb } from '../../scene3d-core/src/io/gltf'
import { ensureDom } from '../src/dom'
import { sceneLibrary } from '../src/formats/scene'
import { dracoDecoderFiles } from '../src/resources'
import { run, tempDir } from './helpers'
import { injectRecipes, LIBRARY_CHAIR } from './scene-helpers'

// the 3D commands and ops with the 3D switch on (docs/spec/scene3d.md, Feature switch)
vi.mock('@gladoffice/platform/features', () => ({
  FEATURE_3D: true,
  FEATURE_SVG: true,
  FEATURE_VIDEO: true,
  FEATURE_BETA_FORMATS: false,
  FEATURE_LIVING: false,
}))

const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' }
const cli = (argv: string[], cwd: string) => run([...argv, '--json'], { cwd, env })

beforeAll(async () => {
  injectRecipes()
  // another tool (docs, markdown) has installed jsdom, whose FileReader refuses Node's Blob
  await ensureDom()
})

describe('model3d with textures', () => {
  it('a model3d apply on a textured library-style model keeps its textures', async () => {
    const dir = tempDir()
    // a library whose chair is a textured GLB, as Poly Haven's and many Kenney models are
    const library = tempDir()
    mkdirSync(join(library, 'models'))
    writeFileSync(join(library, 'models', `${LIBRARY_CHAIR}.glb`), texturedGlb())
    sceneLibrary.dir = library
    writeFileSync(join(dir, 'tile.glb'), texturedGlb())

    const ops = join(dir, 'ops.json')
    writeFileSync(
      ops,
      JSON.stringify([
        { op: 'add', id: 'chair', node: { kind: 'model', library: LIBRARY_CHAIR } },
        { op: 'transform', id: 'chair', position: [2, 0, 0] },
      ]),
    )
    const applied = await cli(
      ['model3d', 'apply', 'tile.glb', '--ops', ops, '--out', 'out.glb'],
      dir,
    )
    expect(applied.code, applied.stdout).toBe(0)
    const { images } = glbPictures(new Uint8Array(readFileSync(join(dir, 'out.glb'))))
    // the file's tile and the library chair use the same picture; each is kept unchanged
    expect(images.length).toBeGreaterThan(0)
    for (const image of images) expect(image).toEqual({ mimeType: 'image/png', bytes: png2x2() })
    const read = await cli(['model3d', 'read', 'out.glb'], dir)
    expect(read.code, read.stdout).toBe(0)
    expect(read.json().detail.nodes).toBe(2)
  })
})

describe('model3d and what a file holds beside its scene', () => {
  const ops = JSON.stringify([{ op: 'scene', background: '#203040' }])
  const write = (dir: string, change: Parameters<typeof gltfWith>[0]) => {
    const glb = inlineAsGlb(gltfWith(change))!
    writeFileSync(join(dir, 'tile.glb'), glb)
    writeFileSync(join(dir, 'ops.json'), ops)
    return glb
  }

  it('model3d apply in place keeps the copyright, the other scenes and outside pictures', async () => {
    const dir = tempDir()
    write(dir, (g) => {
      g.asset.copyright = 'A. Maker'
      g.scenes.push({ name: 'Second', nodes: [0] })
      g.images = [{ uri: 'tile.png' }]
    })
    const applied = await cli(['model3d', 'apply', 'tile.glb', '--ops', 'ops.json'], dir)
    expect(applied.code, applied.stdout).toBe(0)
    expect(applied.json().detail).not.toHaveProperty('not_kept')
    const { json } = glbPictures(new Uint8Array(readFileSync(join(dir, 'tile.glb'))))
    expect(json.asset.copyright).toBe('A. Maker')
    expect(json.scenes.map((s: { name?: string }) => s.name)).toEqual([undefined, 'Second'])
    expect(json.images).toEqual([{ uri: 'tile.png' }])
  })

  it('model3d apply never writes over a file with parts a save leaves out', async () => {
    const dir = tempDir()
    const before = write(dir, (g) => (g.nodes[0].extensions = { MSFT_lod: { ids: [0] } }))
    for (const more of [[], ['--out', 'tile.glb', '--force']]) {
      const over = await cli(['model3d', 'apply', 'tile.glb', '--ops', 'ops.json', ...more], dir)
      expect(over.code).not.toBe(0)
      expect(over.stdout + over.stderr).toContain('MSFT_lod')
      expect(new Uint8Array(readFileSync(join(dir, 'tile.glb')))).toEqual(before)
    }
    const beside = await cli(
      ['model3d', 'apply', 'tile.glb', '--ops', 'ops.json', '--out', 'out.glb'],
      dir,
    )
    expect(beside.code, beside.stdout).toBe(0)
    expect(beside.json().detail.not_kept).toEqual(['MSFT_lod'])
  })
})

describe('model3d with Draco', () => {
  it('a Draco-compressed GLB reads through the CLI source entry', async () => {
    const dir = tempDir()
    const fixture = new URL('../../scene3d-core/tests/fixtures/box-draco.glb', import.meta.url)
    writeFileSync(join(dir, 'box.glb'), readFileSync(fixture))
    const read = await cli(['model3d', 'read', 'box.glb'], dir)
    expect(read.code, read.stdout).toBe(0)
    expect(read.json().detail).toMatchObject({ nodes: 1, triangles: 12 })
    // the decoder files the CLI points three's Draco reader at: beside the bundle or here
    const files = dracoDecoderFiles()
    expect(files).not.toBeNull()
    expect(dracoFiles).toEqual({ js: files!.js, wasm: files!.wasm })
    for (const url of [files!.js, files!.wasm]) expect(existsSync(new URL(url))).toBe(true)
  })
})
