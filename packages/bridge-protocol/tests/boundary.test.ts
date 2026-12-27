// SPDX-License-Identifier: Apache-2.0
// The main entry runs in pages, content scripts and extension workers; only the `node`
// entry may reach Node (docs/spec/browser-bridge.md, Shared package).
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import {
  CHROME_DEV_EXTENSION_ID,
  CHROME_DEV_EXTENSION_KEY,
  chromeAllowedOrigins,
} from '../src/index'

const src = join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), 'src')
const browserSafe = readdirSync(src).filter((name) => name.endsWith('.ts') && name !== 'node.ts')

it('the main entry imports nothing but its own browser-safe modules', () => {
  expect(browserSafe).toContain('index.ts')
  for (const name of browserSafe) {
    const code = readFileSync(join(src, name), 'utf8')
    const specifiers = [...code.matchAll(/\bfrom\s+'([^']+)'|\bimport\s*\(\s*'([^']+)'/g)].map(
      (match) => match[1] ?? match[2],
    )
    expect(
      specifiers.filter((specifier) => !/^\.\/[a-z-]+(\.json)?$/.test(specifier!)),
      name,
    ).toEqual([])
    expect(specifiers, name).not.toContain('./node')
    expect(code, name).not.toMatch(/\b(?:process|Buffer|require)\b[.(]/)
  }
})

it('the development extension id derives from its public key', () => {
  const digest = createHash('sha256')
    .update(Buffer.from(CHROME_DEV_EXTENSION_KEY, 'base64'))
    .digest('hex')
  const id = [...digest.slice(0, 32)].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('')
  expect(id).toBe(CHROME_DEV_EXTENSION_ID)
  expect(chromeAllowedOrigins()).toEqual([
    `chrome-extension://${CHROME_DEV_EXTENSION_ID}/`,
    'chrome-extension://eiciiiicecofibhhpidkdgaegekeckpi/',
    'chrome-extension://pgefglfpbmhaibldfdnfjgppnkleenic/',
  ])
})
