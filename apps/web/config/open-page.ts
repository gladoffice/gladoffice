// SPDX-License-Identifier: Apache-2.0
// The page /open, to which other websites send files (docs/spec/open-api.md): bundled on its own,
// with a policy of its own, so that nothing of it is in the app.
import { appendFileSync, readdirSync, writeFileSync } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildSync } from 'esbuild'
import type { Plugin } from 'vite'

const SOURCE = resolve(dirname(fileURLToPath(import.meta.url)), '../src/open-api')

const PAGE = `<!doctype html>
<!-- SPDX-License-Identifier: Apache-2.0 -->
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width" />
    <meta name="robots" content="noindex" />
    <title>GladOffice</title>
    <link rel="icon" href="favicon.svg" />
    <link rel="stylesheet" href="open.css" />
    <script src="open.js" defer></script>
  </head>
  <body></body>
</html>
`

/** the page in every language: they are few words, and it starts with one request */
function entry(): string {
  const languages = readdirSync(resolve(SOURCE, 'locales'))
    .map((file) => basename(file, '.ts'))
    .filter((lang) => lang !== 'en')
  return [
    "import './page/page.css'",
    "import { openPage } from './page/page'",
    "import { en } from './locales/en'",
    ...languages.map((lang, i) => `import l${i} from './locales/${lang}'`),
    `openPage({ en, ${languages.map((lang, i) => `'${lang}': l${i}`).join(', ')} })`,
  ].join('\n')
}

/**
 * The one page that keeps the link to its opener (Cross-Origin-Opener-Policy); it runs our
 * script alone and connects nowhere, but to the address of a download where the build has it.
 */
const headers = (downloads: boolean) => `
# The page other websites send files to (docs/spec/open-api.md, 3 and 4)
/open
  ! Content-Security-Policy
  ! Cross-Origin-Opener-Policy
  Content-Security-Policy: ${[
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self'",
    ...(downloads ? ['connect-src https: http://localhost:* http://127.0.0.1:*'] : []),
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
    "require-trusted-types-for 'script'",
    "trusted-types 'none'",
  ].join('; ')}
  Cross-Origin-Opener-Policy: unsafe-none
`

export function writeOpenPage(dist: string, downloads: boolean): void {
  const { outputFiles } = buildSync({
    stdin: { contents: entry(), resolveDir: SOURCE, loader: 'ts' },
    outfile: resolve(dist, 'open.js'),
    bundle: true,
    write: false,
    format: 'iife',
    target: 'es2022',
    minify: true,
    banner: {
      js: '// SPDX-License-Identifier: Apache-2.0',
      css: '/* SPDX-License-Identifier: Apache-2.0 */',
    },
    define: { __OPEN_DOWNLOADS__: String(downloads) },
  })
  for (const { path, contents } of outputFiles) writeFileSync(path, contents)
  writeFileSync(resolve(dist, 'open.html'), PAGE)
  appendFileSync(resolve(dist, '_headers'), headers(downloads))
}

/** `site`: false in the desktop and mobile apps' builds, which no website can open */
export const openPage = (dist: string, site: boolean, downloads: boolean): Plugin => ({
  name: 'gladoffice-open-page',
  apply: 'build',
  // after a failed build too, where a missing dist would hide what went wrong
  closeBundle(error) {
    if (site && !error) writeOpenPage(dist, downloads)
  },
})
