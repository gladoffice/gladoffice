// SPDX-License-Identifier: Apache-2.0
import { globSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { transform } from 'esbuild'
import { expect, it } from 'vitest'

it('a build leaves no import of the dev-only template loaders', async () => {
  const remaining: string[] = []
  for (const file of globSync('**/*.ts', { cwd: __dirname, exclude: ['**/*.test.ts'] })) {
    const { code } = await transform(readFileSync(join(__dirname, file), 'utf8'), {
      loader: 'ts',
      define: { 'import.meta.env.GLADOFFICE_TEMPLATES_URL': '"templates/"' },
    })
    if (/\bimport\(\s*['"]\.\/(?:catalog-bundled|bundled)['"]\s*\)/.test(code)) remaining.push(file)
  }
  expect(remaining).toEqual([])
})
