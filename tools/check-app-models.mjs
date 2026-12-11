#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * Release check (docs/RELEASE.md, Desktop release): the site answers every model URL an app
 * build carries in its list (`cutout/<hash>/downloads.json`), each piece at its size. The
 * desktop and mobile apps download Colorize's and Smart Denoise's models from there
 * (docs/spec/desktop.md, What the app carries); a missing piece breaks them in every installed
 * copy of that release.
 *   node tools/check-app-models.mjs <app build's dist> [site, default https://gladoffice.com/]
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** the problems with `list` on `site`, one line each; none when every piece is there */
export async function missingModels(list, site, fetcher = fetch) {
  const problems = []
  for (const [name, pieces] of Object.entries(list))
    for (const { url, size } of pieces) {
      const at = new URL(url, site).href
      let response
      try {
        response = await fetcher(at, { method: 'HEAD' })
      } catch (error) {
        problems.push(`${name}: ${at} ${error}`)
        continue
      }
      const length = Number(response.headers?.get('content-length') ?? size)
      if (!response.ok || length !== size)
        problems.push(`${name}: ${at} answers ${response.status}, ${length} bytes, not ${size}`)
    }
  return problems
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [dist, site = 'https://gladoffice.com/'] = process.argv.slice(2)
  const root = join(dist ?? 'dist', 'cutout')
  const lists = existsSync(root)
    ? readdirSync(root)
        .map((hash) => join(root, hash, 'downloads.json'))
        .filter(existsSync)
    : []
  if (!lists.length) {
    console.error(`no cutout/<hash>/downloads.json in ${dist ?? 'dist'}`)
    process.exit(1)
  }
  const problems = []
  for (const file of lists)
    problems.push(...(await missingModels(JSON.parse(readFileSync(file, 'utf8')), site)))
  for (const line of problems) console.error(line)
  console.log(
    problems.length
      ? `${problems.length} model pieces missing on ${site}`
      : `every model piece is on ${site}`,
  )
  process.exit(problems.length ? 1 : 0)
}
