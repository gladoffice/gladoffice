// SPDX-License-Identifier: Apache-2.0
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = join(__dirname, '..', '..', '..')
const sources = ['apps/docs/src', 'packages/docs-core/src']

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return walk(path)
    return /\.(tsx?|svelte)$/.test(name) ? [path] : []
  })
}

describe('Docs storage keys', () => {
  it('Docs browser preferences use only gladoffice-docs keys', () => {
    const offenders: string[] = []
    for (const dir of sources) {
      for (const file of walk(join(root, dir))) {
        const text = readFileSync(file, 'utf8')
        if (/['"`]aidocs[.:]|__aidocs\b/.test(text)) offenders.push(relative(root, file))
      }
    }
    expect(offenders).toEqual([])
  })
})
