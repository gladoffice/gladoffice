// SPDX-License-Identifier: Apache-2.0
import type { Plugin } from 'vite'

const SLICE = '?slice'

/**
 * GladOffice's files in the Word engine that need small stateless helpers of its large modules:
 * the reader's view of one drawing, the run fields a kept field's result leaves out, and the
 * page's helpers.
 */
const HELPERS =
  /\/packages\/docx-engine\/src\/glad\/(?:drawing-images|field-code|page-helpers)\.ts$/

/**
 * Rollup puts a module whole into one chunk, so one helper that Docs calls from its first open
 * on brought the engine's parser (65 KB Brotli with what it imports) into the first open, and
 * upstream's text may not move to a file of its own (UPSTREAM.md). The files in `HELPERS` get
 * instances of the modules they import, and of what those import, to themselves: tree shaking
 * leaves the helpers, and the whole modules load on use. An instance has its own module
 * variables, so only stateless helpers may come this way. A worker's build has no slices.
 */
export function engineSlices(): Plugin {
  return {
    name: 'gladoffice-engine-slices',
    apply: 'build',
    enforce: 'pre',
    async resolveId(source, importer, options) {
      const from = importer?.replaceAll('\\', '/') ?? ''
      const sliced = HELPERS.test(from)
        ? source.startsWith('../')
        : from.endsWith(SLICE) && /^\.\/[^/]+$/.test(source)
      if (!sliced) return null
      const whole = await this.resolve(source, importer, { ...options, skipSelf: true })
      return whole && !whole.external ? { ...whole, id: whole.id + SLICE } : whole
    },
  }
}
