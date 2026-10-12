// SPDX-License-Identifier: Apache-2.0
/// <reference types="vite/client" />

/**
 * URLs of every self-hosted font file, face list and license. The bundler copies them
 * into the build with hashed names, so the host page needs no extra configuration.
 * Loaded on first use (this table has a few thousand entries).
 */
const urls = import.meta.glob<string>('../hosted/*/*', {
  query: '?url&no-inline',
  import: 'default',
  eager: true,
})

/** URL of `hosted/<slug>/<file>` on our own origin */
export function fontFileUrl(slug: string, file: string): string | undefined {
  return urls[`../hosted/${slug}/${file}`]
}
