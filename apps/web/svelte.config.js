// SPDX-License-Identifier: Apache-2.0
import { relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte'
import { warningFilter } from '../../tools/svelte-warnings.mjs'

/**
 * Svelte's scoped class name (`svelte-1abc2d`) from the file's path inside the repository, not
 * its absolute path: the default hashes the absolute path, so the same commit built in two
 * checkouts got different class names and chunk bytes (a few hundred bytes of first-open
 * code; docs/spec/quality.md, Reproducible builds). Without a file name Svelte hashes the CSS.
 * @param {string} root the repository's folder
 */
export const cssHashFrom =
  (root) =>
  ({ css, filename, hash }) =>
    `svelte-${hash(filename && filename !== '(unknown)' ? relative(root, filename).replaceAll('\\', '/') : css)}`

export default {
  preprocess: vitePreprocess(),
  compilerOptions: {
    cssHash: cssHashFrom(fileURLToPath(new URL('../../', import.meta.url))),
    warningFilter,
  },
}
