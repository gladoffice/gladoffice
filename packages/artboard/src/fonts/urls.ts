// SPDX-License-Identifier: Apache-2.0

/**
 * URLs of every self-hosted font file, face list and license. The bundler copies them
 * into the build with hashed names, so the host page needs no extra configuration.
 * Loaded on first use (this table has a few thousand entries).
 */
const urls = import.meta.glob<string>('../../fonts/*/*', {
  query: '?url&no-inline',
  import: 'default',
  eager: true,
})

/** URL of `fonts/<slug>/<file>` on our own origin */
export function fontFileUrl(slug: string, file: string): string | undefined {
  return urls[`../../fonts/${slug}/${file}`]
}
