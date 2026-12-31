// SPDX-License-Identifier: Apache-2.0
// The parts the artboard editor loads when first shown (docs/spec/editors/design.md, First
// open) stay out of its opening: no other source module imports one statically, so each is
// reached only through `lazy-parts.ts` or another lazy part.
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { expect, it } from 'vitest'

const src = resolve(import.meta.dirname, '..')
const list = readFileSync(join(import.meta.dirname, 'lazy-parts.ts'), 'utf8')
const parts = [...list.matchAll(/import\('\.\/([^']+\.svelte)'\)/g)].map((m) =>
  resolve(import.meta.dirname, m[1]!),
)

it('no first-open artboard module imports a lazy part statically', () => {
  expect(parts.length).toBeGreaterThan(20)
  const offenders: string[] = []
  for (const name of readdirSync(src, { recursive: true }) as string[]) {
    if (!/\.(?:ts|svelte)$/.test(name) || /\.test\.ts$/.test(name)) continue
    const file = join(src, name)
    // a lazy part that brings another one is not in the opening itself
    if (parts.includes(file)) continue
    const text = readFileSync(file, 'utf8')
    for (const [, path] of text.matchAll(/^\s*import\s+(?!type\b)[^'"]*from\s+'(\.[^']+)'/gm))
      if (parts.includes(resolve(file, '..', path!)))
        offenders.push(`${relative(src, file)} imports ${path}`)
  }
  expect(offenders).toEqual([])
})
