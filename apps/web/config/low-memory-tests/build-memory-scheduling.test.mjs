// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'vite'
import { boundAsyncHook, memoryScheduling } from '../build-memory-scheduling.mjs'

test('bounded hooks preserve receiver, arguments, result and release after rejection', async () => {
  let active = 0
  let peak = 0
  const receiver = { label: 'original' }
  const seen = []
  const hook = boundAsyncHook(async function (value, increment) {
    assert.equal(this, receiver)
    active++
    peak = Math.max(peak, active)
    await new Promise((resolve) => setTimeout(resolve, 2))
    seen.push(value)
    active--
    if (value === 3) throw new Error('expected failure')
    return value + increment
  }, 2)
  const results = await Promise.allSettled(
    Array.from({ length: 9 }, (_, i) => hook.call(receiver, i, 7)),
  )
  assert.equal(peak, 2)
  assert.deepEqual(seen, [0, 1, 2, 3, 4, 5, 6, 7, 8])
  assert.equal(results[3].status, 'rejected')
  assert.equal(results[8].value, 15)
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 8)
})

test('unsupported bounds and missing or ambiguous minifier hooks fail closed', () => {
  for (const limit of [0, -1, 0.5, NaN, Infinity])
    assert.throws(() => boundAsyncHook(() => {}, limit), /positive integer/)
  const config = { build: { sourcemap: false, minify: 'esbuild' }, plugins: [] }
  assert.throws(() => memoryScheduling().configResolved(config), /exactly one/)
  config.plugins = Array.from({ length: 2 }, () => ({
    name: 'vite:esbuild-transpile',
    renderChunk() {},
  }))
  assert.throws(() => memoryScheduling().configResolved(config), /exactly one/)
})

test('requested final source maps are never silently discarded', () => {
  assert.throws(
    () => memoryScheduling().configResolved({ build: { sourcemap: true } }),
    /source maps/,
  )
})

test('object hooks retain metadata and receiver', async () => {
  const original = {
    order: 'post',
    sequential: true,
    handler(value) {
      return this.factor * value
    },
  }
  const plugin = { name: 'vite:esbuild-transpile', renderChunk: original }
  memoryScheduling().configResolved({
    build: { sourcemap: false, minify: 'esbuild' },
    plugins: [plugin],
  })
  assert.equal(plugin.renderChunk.order, 'post')
  assert.equal(plugin.renderChunk.sequential, true)
  assert.equal(await plugin.renderChunk.handler.call({ factor: 4 }, 3), 12)
})

test('real minified Vite output preserves exact code, lazy module graph and assets', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'gladoffice-memory-scheduling-'))
  try {
    await writeFile(
      join(directory, 'entry.ts'),
      'export const loadA = () => import("./a.ts"); export const loadB = () => import("./b.ts");',
    )
    await writeFile(
      join(directory, 'a.ts'),
      'import asset from "./test.svg?url"; import { value } from "./shared.cjs"; export const result = { asset, value };',
    )
    await writeFile(
      join(directory, 'b.ts'),
      'import { value } from "./shared.cjs"; export const twice = value * 2;',
    )
    await writeFile(join(directory, 'shared.cjs'), 'exports.value = 21;')
    await writeFile(join(directory, 'test.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>')
    const run = async (optimized) => {
      const result = await build({
        configFile: false,
        root: directory,
        publicDir: false,
        logLevel: 'silent',
        plugins: optimized ? [memoryScheduling()] : [],
        ...(optimized ? { esbuild: { sourcemap: false } } : {}),
        build: {
          write: true,
          minify: 'esbuild',
          ...(optimized ? { reportCompressedSize: false } : {}),
          sourcemap: false,
          target: 'es2022',
          assetsInlineLimit: 0,
          commonjsOptions: {
            include: [/shared\.cjs$/],
            ...(optimized ? { sourceMap: false } : {}),
          },
          rollupOptions: { input: join(directory, 'entry.ts'), preserveEntrySignatures: 'strict' },
        },
      })
      return (Array.isArray(result) ? result : [result])
        .flatMap((part) => part.output)
        .map((entry) =>
          entry.type === 'asset'
            ? { type: entry.type, fileName: entry.fileName, source: entry.source }
            : {
                type: entry.type,
                fileName: entry.fileName,
                code: entry.code,
                modules: Object.keys(entry.modules).sort(),
                imports: entry.imports,
                dynamicImports: entry.dynamicImports,
                isEntry: entry.isEntry,
                isDynamicEntry: entry.isDynamicEntry,
              },
        )
        .sort((a, b) => a.fileName.localeCompare(b.fileName))
    }
    const baseline = await run(false)
    const optimized = await run(true)
    assert.deepEqual(optimized, baseline)
    assert.equal(optimized.filter((entry) => entry.isDynamicEntry).length, 2)
    assert.ok(optimized.some((entry) => entry.type === 'asset' && entry.fileName.endsWith('.svg')))
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
