// SPDX-License-Identifier: Apache-2.0
// The 3D chunks of the CLI bundle (docs/spec/scene3d.md, CLI packaging): one three.js, with
// three-bvh-csg from its ES source, built with the CLI's own esbuild options.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'esbuild'
import { describe, expect, it } from 'vitest'
import { esbuildOptions } from '../build.mjs'

const here = join(__dirname, '..')

describe('model3d bundle', () => {
  it('CSG is bundled on the same three module as the document', async () => {
    const out = mkdtempSync(join(tmpdir(), 'gladoffice-model3d-'))
    try {
      const { metafile } = await build({
        ...esbuildOptions(),
        entryPoints: [
          join(here, 'src/commands/model3d.ts'),
          join(here, '../scene3d-core/src/recipe/csg.ts'),
        ],
        outdir: out,
        write: false,
        logLevel: 'silent',
      })
      const inputs = Object.keys(metafile!.inputs)
      expect(inputs.filter((i) => /three-bvh-csg\/src\//.test(i)).length).toBeGreaterThan(0)
      expect(
        inputs.filter((i) => /three-bvh-csg\/build\/|three\/build\/three\.cjs/.test(i)),
      ).toEqual([])
      expect(inputs.filter((i) => /three-mesh-bvh\/build\//.test(i))).toEqual([])
    } finally {
      rmSync(out, { recursive: true, force: true })
    }
  })
})
