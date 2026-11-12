// SPDX-License-Identifier: Apache-2.0
// Textured models through the CLI in Node (docs/spec/scene3d.md, Saving and opening,
// Textures): pictures are kept as the file has them, also once jsdom is installed.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { glbPictures, png2x2, texturedGlb } from '../../scene3d-core/tests/io-node-helpers'
import { ensureDom } from '../src/dom'
import { sceneLibrary } from '../src/formats/scene'
import { run, tempDir } from './helpers'
import { injectRecipes, LIBRARY_CHAIR } from './scene-helpers'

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
