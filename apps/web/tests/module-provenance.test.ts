// SPDX-License-Identifier: Apache-2.0
// The build report names each chunk's modules by their path from the repository root, with
// `/` on every system: tools/check-web-build.mjs matches them as such (on Windows `relative`
// gave `\`, and the design editor seemed missing from its prefetch list).
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { repoRoot } from '../config/build-env'
import { moduleProvenance } from '../config/capture-worker-graph'

it('a module is named by its repository path with forward slashes', () => {
  expect(moduleProvenance(join(repoRoot, 'packages', 'artboard', 'src', 'mount.ts'))).toBe(
    'packages/artboard/src/mount.ts',
  )
  expect(moduleProvenance('\0vite/preload-helper.js')).toBe('virtual:vite/preload-helper.js')
})
