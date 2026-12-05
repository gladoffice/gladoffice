// SPDX-License-Identifier: Apache-2.0
// dist/licenses/: the licenses and notices the root NOTICE names, those of vendored fonts
// and code, and THIRD-PARTY-NOTICES.txt generated from the modules this build ships.
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { walk } from './bundle-files'
import { hostedFonts, outDir, repoRoot } from './build-env'

/** Writes dist/licenses/ for the main and worker modules of `moduleGraph`. */
export async function writeLicenses(moduleGraph: Record<string, string[]>): Promise<void> {
  const licenses = resolve(outDir, 'licenses')
  mkdirSync(licenses, { recursive: true })
  for (const filename of [
    'LICENSE',
    'LICENSE-APACHE',
    'NOTICE',
    'LICENSE-UNICODE.txt',
    'ASSET-MODIFICATIONS.md',
  ]) {
    const source = resolve(repoRoot, filename)
    if (existsSync(source)) cpSync(source, resolve(licenses, filename))
  }
  // Cisco's OpenH264 binary licence, verbatim: the Linux desktop app downloads that binary
  // from Cisco when the user turns it on, and must show this text (docs/spec/desktop.md)
  cpSync(
    resolve(repoRoot, 'apps/desktop/openh264/BINARY_LICENSE.txt'),
    resolve(licenses, 'OPENH264-BINARY-LICENSE.txt'),
  )
  // notices of shipped data and assets that the root NOTICE names by repository path
  for (const filename of [
    'packages/music-library/library/LICENSE-CONTENT',
    'packages/templates/LICENSE',
    'packages/stylepick/LICENSE',
    'packages/stylepick/NOTICE',
    'apps/pdf/THIRD_PARTY_NOTICES.md',
    'packages/pptx-artboard/data/table-styles/MICROSOFT-LICENSE.txt',
  ]) {
    const source = resolve(repoRoot, filename)
    if (!existsSync(source)) continue
    mkdirSync(dirname(resolve(licenses, filename)), { recursive: true })
    cpSync(source, resolve(licenses, filename))
  }
  for (const directory of [
    'apps/docs/src/renderer/fonts',
    'packages/ui/src/fonts',
    'packages/docx-engine/src/vendor',
    'packages/pptx-engine/src/vendor',
    'apps/web/src/vendor',
  ]) {
    const sourceRoot = resolve(repoRoot, directory)
    if (!existsSync(sourceRoot)) continue
    for (const file of walk(sourceRoot).filter((path) =>
      /[/\\](?:LICENSE|NOTICE|OFL|COPYING)(?:[.-]|$)/i.test(path),
    )) {
      const destination = resolve(licenses, relative(repoRoot, file))
      mkdirSync(dirname(destination), { recursive: true })
      cpSync(file, destination)
    }
  }
  // The web distribution has a different dependency graph from desktop.
  // Generate mandatory notices from exactly these main and worker modules,
  // copied codecs/fonts, and the compiled WASM crate graph.
  const { generateWebNotices } = (await import(
    pathToFileURL(resolve(repoRoot, 'tools/gen-web-notices.mjs')).href
  )) as {
    generateWebNotices(options: {
      root: string
      graph: { modules: Record<string, string[]> }
      output: string
      dist: string
      fonts?: string
      cutout?: boolean
      speech?: boolean
      contentSite?: boolean
    }): unknown
  }
  const noticeGraphPath = resolve(outDir, '.gladoffice-notice-graph.json')
  writeFileSync(
    noticeGraphPath,
    JSON.stringify({ license: 'SPDX-License-Identifier: Apache-2.0', modules: moduleGraph }),
  )
  generateWebNotices({
    root: repoRoot,
    graph: { modules: moduleGraph },
    output: resolve(licenses, 'THIRD-PARTY-NOTICES.txt'),
    dist: outDir,
    // every hosted font is served, from the font site or dist/fonts/
    fonts: hostedFonts,
    // Remove Background's runtime and model, written after the notices
    cutout: true,
    // speech's model, voices and data, when the build ships them
    speech: true,
    // lottie-web, in the content origin's Lottie page (config/usercontent.ts)
    contentSite: true,
  })
  rmSync(noticeGraphPath)
}
