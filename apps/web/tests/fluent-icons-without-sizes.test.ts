// SPDX-License-Identifier: Apache-2.0
import { globSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { resolveConfig } from 'vite'
import { expect, it } from 'vitest'
import { withoutSizedIcons } from '../config/fluent-icons-without-sizes'

const root = resolve(__dirname, '../../..')
const lib = join(root, 'node_modules/@fluentui/react-icons/lib')
const catalog = join(root, 'apps/sheets/src/renderer/icon-catalog.ts')

it('drops the sized Fluent chunks and keeps every unsized chunk and helper in order', () => {
  const source = readFileSync(join(lib, 'index.js'), 'utf8')
  const trimmed = withoutSizedIcons(source)
  expect(trimmed).not.toContain('sizedIcons')
  expect(trimmed).toBe(source.replace(/^export \* from '\.\/sizedIcons\/chunk-\d+';\r?\n/gm, ''))
  expect(trimmed).toContain("export { createFluentIcon } from './utils/createFluentIcon'")
})

it('resolves relative Fluent chunks from the tagged barrel', async () => {
  const config = await resolveConfig({ configFile: false, envFile: false }, 'build')
  const resolveId = config.createResolver()
  const id = await resolveId('@fluentui/react-icons', catalog)
  expect(id).toBe(join(lib, 'index.js').replaceAll('\\', '/'))
  expect(await resolveId('./icons/chunk-0', `${id}?without-sized-icons`)).toBe(
    join(lib, 'icons/chunk-0.js').replaceAll('\\', '/'),
  )
})

it('every Fluent icon imported by the Sheets catalog is exported by an unsized chunk', () => {
  const exported = new Set<string>()
  for (const file of globSync('icons/chunk-*.js', { cwd: lib })) {
    const source = readFileSync(join(lib, file), 'utf8')
    for (const [, name] of source.matchAll(/^export const (\w+) =/gm)) exported.add(name!)
  }
  const source = readFileSync(catalog, 'utf8')
  const imported = [
    ...source.matchAll(/\bimport\s*\{([^{}]*)\}\s*from\s*['"]@fluentui\/react-icons['"]/g),
  ]
    .flatMap(([, list]) => list!.split(',').map((item) => item.trim().split(/\s+/)[0]!))
    .filter((name) => name && name !== 'type')
  expect(imported.length).toBeGreaterThan(0)
  expect(imported.filter((name) => !exported.has(name))).toEqual([])
})
