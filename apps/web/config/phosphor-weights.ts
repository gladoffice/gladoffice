// SPDX-License-Identifier: Apache-2.0
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Plugin } from 'vite'
import { repoRoot } from './build-env'

const WEIGHT = /\/packages\/artboard\/src\/icons\/phosphor\/([a-z]+)\.ts$/
const core = resolve(repoRoot, 'node_modules/@phosphor-icons/core').replaceAll('\\', '/')
const DATA = `${core}/LICENSE?icons=`

/** Every icon of a Phosphor weight, by its file's name: the SVG text. */
export function phosphorIcons(weight: string): Record<string, string> {
  const folder = `${core}/assets/${weight}`
  return Object.fromEntries(
    readdirSync(folder)
      .sort()
      .map((file) => [`/${file}`, readFileSync(`${folder}/${file}`, 'utf8')]),
  )
}

/**
 * Each Phosphor weight as one module of data (docs/spec/architecture.md, Build memory). Its
 * glob made a module of every icon, 9,072 of the build's 25,000, which Rollup kept in memory to
 * the end. The data's id is in the package's folder, where the licence notices look for it.
 */
export function phosphorWeights(): Plugin {
  return {
    name: 'gladoffice-phosphor-weights',
    apply: 'build',
    enforce: 'pre',
    resolveId: (source) => (source.startsWith(DATA) ? source : null),
    load(id) {
      const weight = WEIGHT.exec(id.replaceAll('\\', '/'))?.[1]
      if (weight) return `export { default } from ${JSON.stringify(DATA + weight)}`
      if (!id.startsWith(DATA)) return null
      return `export default ${JSON.stringify(phosphorIcons(id.slice(DATA.length)))}`
    },
  }
}
