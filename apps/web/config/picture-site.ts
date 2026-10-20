// SPDX-License-Identifier: Apache-2.0
import { copyFileSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pictureSite } from '../../../packages/templates/scripts/picture-sites.mjs'

/**
 * The picture sites (docs/spec/architecture.md, Pictures site): the template pictures,
 * served from subdomains of our own domain so neither the main site nor the template
 * site reaches the host's file limit. Public data: any page may read them (CORS, which
 * gallery previews with `crossorigin` and the bytes inlined on opening need), and the
 * main site's COEP accepts them (CORP same-site). Picture names are not content hashes,
 * so browsers revalidate them, as on the template site.
 */
export const PICTURE_SITE_HEADERS = `# SPDX-License-Identifier: Apache-2.0
/*
  Access-Control-Allow-Origin: *
  Cross-Origin-Resource-Policy: same-site
  X-Content-Type-Options: nosniff
  Cache-Control: no-cache
`

/**
 * Writes every picture of `pictures` to the site its name gives (`pictureSite`):
 * `outDirs[n]` for site n, each with the public headers. Fails on a picture whose site
 * is not listed. Returns the number of files of each site.
 */
export function writePictureSites(pictures: string, outDirs: string[]): number[] {
  // pictures only: not the folder's .gitkeep
  const names = readdirSync(pictures).filter((name) => !name.startsWith('.'))
  for (const name of names)
    if (pictureSite(name) >= outDirs.length)
      throw new Error(
        `Picture ${name} belongs on picture site ${pictureSite(name)}, which GLADOFFICE_IMAGES_URL does not list.`,
      )
  const counts = outDirs.map((outDir) => {
    rmSync(outDir, { recursive: true, force: true })
    mkdirSync(outDir, { recursive: true })
    writeFileSync(resolve(outDir, '_headers'), PICTURE_SITE_HEADERS)
    return 1
  })
  for (const name of names) {
    const site = pictureSite(name)
    copyFileSync(resolve(pictures, name), resolve(outDirs[site]!, name))
    counts[site]!++
  }
  return counts
}

/** The main site's headers with the picture site allowed as an image and fetch source. */
export function allowPictureSite(headers: string, base: string): string {
  const origin = new URL(base).origin
  let next = headers
  for (const directive of ['img-src', 'connect-src']) {
    const extended = next.replace(new RegExp(`(${directive} [^;\\n]*)`), `$1 ${origin}`)
    if (extended === next) throw new Error(`The main _headers has no ${directive} to extend.`)
    next = extended
  }
  return next
}
