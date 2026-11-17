// SPDX-License-Identifier: Apache-2.0
// The Knowledge site's one icon file (docs/spec/knowledge-site.md, Icons): after `astro build`,
// collects the icons every page of dist-knowledge/ refers to, draws each once in
// `_knowledge/icons.<hash>.svg` and points every page's references at that file. Run with Bun,
// by scripts/build-knowledge.mjs.
import { lstatSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { cachedFilePath } from '../src/knowledge/lib/chrome-files.mjs'
import { iconRefs, iconSheet, pointIcons } from '../src/knowledge/lib/format-icon'
import { REPO } from '../src/lib/paths.mjs'

const OUT = join(REPO, 'dist-knowledge')
const pages: string[] = []
const walk = (dir: string) => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (lstatSync(path).isDirectory()) walk(path)
    else if (name.endsWith('.html')) pages.push(path)
  }
}
walk(OUT)
const html = new Map(pages.map((p) => [p, readFileSync(p, 'utf8')]))
// sorted, so the file and its hash do not depend on the order the pages are read in
const ids = [...new Set([...html.values()].flatMap(iconRefs))].sort()
const sheet = iconSheet(ids.map((id) => `<use href="#${id}"/>`).join(''))
const file = cachedFilePath('icons', sheet, 'svg')
writeFileSync(join(OUT, file.slice(1)), sheet)
for (const [path, text] of html) {
  const pointed = pointIcons(text, file)
  if (pointed !== text) writeFileSync(path, pointed)
}
console.log(`icons: ${ids.length} in ${file} (${Math.round(sheet.length / 1024)} KB)`)
