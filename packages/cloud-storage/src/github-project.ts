// SPDX-License-Identifier: Apache-2.0
// How a published website lies in its repository, for Cloudflare's own build or a GitHub Actions
// workflow to deploy it (docs/spec/publish-site.md, 7).
import type { GithubSite } from '@gladoffice/platform/github-place'

/** the site's list of its own files, beside the site and not on the web */
export const LIST = '.gladoffice.json'
export const WRANGLER = 'wrangler.jsonc'
/** Pages CMS reads it at the repository's root and nowhere else, also for a site in a folder */
export const PAGES_CMS = '.pages.yml'

/** Cloudflare reads it as "the behaviour of this day"; a later one would change published sites */
const COMPATIBILITY_DATE = '2026-12-31'

const wrangler = (name: string, astro: boolean) => `{
  // The website's settings at Cloudflare. GladOffice leaves this file alone once you change it.
  "name": "${name}",
  "compatibility_date": "${COMPATIBILITY_DATE}",
  "assets": {
    "directory": "${astro ? './dist' : './public'}",
    "not_found_handling": "404-page"
  }
}
`

const workflow = (
  { branch, folder, astro }: GithubSite,
  worker: string,
  file: string,
) => `# Written by GladOffice.
# Publishes the website to the Cloudflare Worker ${worker}, or the one ${WRANGLER} names,
# in place of what that Worker is now. It needs two repository secrets:
# CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID.
name: Publish website${folder ? ` (${folder})` : ''}
on:
  push:
    branches: ['${branch}']
${folder ? `    paths: ['${folder}/**', '${file}']\n` : ''}  workflow_dispatch:
permissions:
  contents: read
concurrency:
  group: '\${{ github.workflow }}'
jobs:
  publish:
    runs-on: ubuntu-latest
    timeout-minutes: 20
    defaults:
      run:
        working-directory: './${folder ?? ''}'
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version: 24
          package-manager-cache: false
${astro ? '      - run: npm install\n      - run: npm run build\n' : ''}      - run: npx --yes wrangler@4.169.0 deploy
        env:
          CLOUDFLARE_API_TOKEN: \${{ secrets.CLOUDFLARE_API_TOKEN }}
          CLOUDFLARE_ACCOUNT_ID: \${{ secrets.CLOUDFLARE_ACCOUNT_ID }}
`

/** the repository's files by path, and the wrangler.jsonc, which may be the user's own */
export function projectFiles(
  files: ReadonlyMap<string, Uint8Array>,
  site: GithubSite,
  worker: string,
): { files: Map<string, Uint8Array>; config: Uint8Array; pages?: Uint8Array } {
  const base = site.folder ? `${site.folder}/` : ''
  // the pages in a folder of their own: what is beside it never reaches the web
  const root = site.astro ? base : `${base}public/`
  const out = new Map([...files].map(([path, bytes]) => [root + path, bytes]))
  // the export's notes for developers, with the document's own name: not a page of the site
  if (!site.astro) out.delete(`${root}README.md`)
  const encode = (text: string) => new TextEncoder().encode(text)
  let pages = site.astro && files.get(PAGES_CMS)
  if (pages) {
    out.delete(root + PAGES_CMS)
    // its paths start at the repository's root
    const text = new TextDecoder().decode(pages)
    if (base) pages = encode(text.replace(/^( +(?:input|path): )/gm, `$1${base}`))
  }
  if (site.actions) {
    const name = ['gladoffice', 'website', ...(site.folder?.split('/') ?? [])].join('-')
    const file = `.github/workflows/${name}.yml`
    out.set(file, encode(workflow(site, worker, file)))
  }
  return { files: out, config: encode(wrangler(worker, !!site.astro)), ...(pages ? { pages } : {}) }
}
