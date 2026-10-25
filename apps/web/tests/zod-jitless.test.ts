// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { afterEach, expect, it, vi } from 'vitest'

afterEach(() => vi.unstubAllGlobals())

it('zod parses without making code from strings', async () => {
  // a CSP without 'unsafe-eval' reports every `new Function`, even one caught
  const made: unknown[] = []
  const RealFunction = Function
  vi.stubGlobal(
    'Function',
    new Proxy(RealFunction, {
      construct(target, args) {
        made.push(args)
        return Reflect.construct(target, args)
      },
    }),
  )
  await import('../src/zod-jitless')
  const { z } = await import('zod')
  const schema = z.object({ a: z.number(), b: z.object({ c: z.string() }) })
  expect(schema.parse({ a: 1, b: { c: 'x' } })).toEqual({ a: 1, b: { c: 'x' } })
  expect(made).toEqual([])
})

it('the shell and the editor frame set it before anything else', () => {
  for (const entry of ['main.ts', 'editor-runtime.ts']) {
    const source = readFileSync(new URL(`../src/${entry}`, import.meta.url), 'utf8')
    expect(source.match(/^import .*$/m)?.[0], entry).toBe("import './zod-jitless'")
  }
})
