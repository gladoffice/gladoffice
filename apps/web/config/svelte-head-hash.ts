// SPDX-License-Identifier: Apache-2.0
// `<svelte:head>` marks its elements with a hash of the component's absolute file name, which
// puts the checkout folder into the chunk (docs/spec/quality.md, Budgets › Reproducible builds;
// cssHash in svelte.config.js does the same for the scoped class names). This plugin writes the
// hash of the path inside the repository instead: the marker only has to be the same on the
// server and in the browser, and a component's compiled output carries it on both sides.
import { relative } from 'node:path'
import type { Plugin } from 'vite'

/** The 32-bit string hash Svelte uses for its markers, in base 36 */
function hash(text: string): string {
  let h = 5381
  for (let i = text.length - 1; i >= 0; i--) h = ((h << 5) - h) ^ text.charCodeAt(i)
  return (h >>> 0).toString(36)
}

/** The component's compiled code with its `<svelte:head>` markers made independent of the checkout. */
export function withRelativeHeadHash(code: string, file: string, root: string): string {
  const marker = hash(relative(root, file).replaceAll('\\', '/'))
  return code.replace(/\$\.head\((['"])[0-9a-z]+\1/g, `$.head($1${marker}$1`)
}

export function relativeHeadHash(root: string): Plugin {
  return {
    name: 'gladoffice:svelte-head-hash',
    enforce: 'post',
    transform(code, id) {
      const file = id.split('?')[0]!
      if (!file.endsWith('.svelte') || !code.includes('$.head(')) return null
      return { code: withRelativeHeadHash(code, file, root), map: null }
    },
  }
}
