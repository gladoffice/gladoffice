// SPDX-License-Identifier: Apache-2.0
// The fly-through runtimes are one file each (docs/spec/fly-through.md, 5).
import { describe, expect, it } from 'vitest'
import type { InputOptions, OutputOptions } from 'rollup'
import { selfContainedWorkers, FLY_THROUGH_RUNTIMES } from '../config/self-contained-workers'

const run = (input: InputOptions['input']) => {
  const plugin = selfContainedWorkers(FLY_THROUGH_RUNTIMES)
  ;(plugin.options as (o: InputOptions) => null).call({} as never, { input })
  return (plugin.outputOptions as (o: OutputOptions) => OutputOptions | null).call({} as never, {
    format: 'es',
  })
}

describe('self-contained workers', () => {
  it('a fly-through runtime inlines its dynamic imports; another worker keeps its chunks', () => {
    for (const kind of ['strip', 'road', 'model', 'space', 'space-3d', 'canvas', 'layers'])
      expect(
        run(`/repo/packages/artboard/src/fly-through/site/${kind}.ts?worker_file&type=module`),
      ).toEqual({
        format: 'es',
        inlineDynamicImports: true,
      })
    expect(run('/repo/packages/xlsx-wasm/src/worker.ts?worker_file&type=module')).toBeNull()
    expect(run(['/repo/packages/artboard/src/fly-through/site/runtime.ts'])).toBeNull()
  })
})
