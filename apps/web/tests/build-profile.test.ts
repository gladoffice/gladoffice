// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { buildSettings } from '../scripts/build-options.mjs'
import { build, resolveConfig } from 'vite'
import { parseAst } from 'rollup/parseAst'
import { defaultJsonImportsOnly, lowMemoryBuildProfile } from '../config/low-memory-profile'

const root = fileURLToPath(new URL('../../..', import.meta.url))

describe('explicit web build resource profile', () => {
  it('normal build settings and configuration remain unchanged', () => {
    expect(buildSettings({})).toEqual({ lowMemory: false, heap: '8192' })
    expect(buildSettings({ GLADOFFICE_BUILD_LOW_MEMORY: '0' })).toEqual({
      lowMemory: false,
      heap: '8192',
    })
    expect(lowMemoryBuildProfile(root, 'build', {})).toEqual({})
  })
  it('explicit low-memory builds use the supported profile and preserve heap overrides', () => {
    expect(buildSettings({ GLADOFFICE_BUILD_LOW_MEMORY: '1' })).toEqual({
      lowMemory: true,
      heap: '4608',
    })
    expect(buildSettings({ GLADOFFICE_BUILD_LOW_MEMORY: '1', GLADOFFICE_BUILD_HEAP_MB: '5120' })).toEqual(
      { lowMemory: true, heap: '5120' },
    )
    const profile = lowMemoryBuildProfile(root, 'build', { GLADOFFICE_BUILD_LOW_MEMORY: '1' })
    expect(profile.json).toEqual({ stringify: true, namedExports: false })
    expect(profile.esbuild).toEqual({ sourcemap: false })
    expect(profile.build?.commonjsOptions?.sourceMap).toBe(false)
    expect(profile.build?.reportCompressedSize).toBe(false)
    expect(profile.build?.rollupOptions?.maxParallelFileOps).toBe(2)
    expect(profile.worker?.rollupOptions?.maxParallelFileOps).toBe(2)
    expect(profile.build?.minify).toBeUndefined()
    expect(profile.build?.rollupOptions?.external).toBeUndefined()
  })
  it('invalid flags and heap limits fail before starting the build', () => {
    for (const value of ['', 'true', 'yes', '2'])
      expect(() => buildSettings({ GLADOFFICE_BUILD_LOW_MEMORY: value })).toThrow(
        /GLADOFFICE_BUILD_LOW_MEMORY/,
      )
    for (const value of ['', '255', '-1', '4.5', 'abc'])
      expect(() => buildSettings({ GLADOFFICE_BUILD_HEAP_MB: value })).toThrow(/GLADOFFICE_BUILD_HEAP_MB/)
  })
  it('development and preview never enable the production resource profile', () => {
    expect(lowMemoryBuildProfile(root, 'serve', { GLADOFFICE_BUILD_LOW_MEMORY: '1' })).toEqual({})
  })
  it('the portable launcher forwards the selected heap and original CLI arguments', () => {
    const directory = mkdtempSync(resolve(tmpdir(), 'gladoffice-build-launcher-'))
    try {
      const record = resolve(directory, 'record.json')
      const preload = resolve(directory, 'capture.cjs')
      writeFileSync(
        preload,
        `if (process.argv[1]?.replaceAll('\\\\','/').endsWith('/vite.js')) { require('node:fs').writeFileSync(process.env.GLADOFFICE_TEST_RECORD, JSON.stringify({ args: process.argv, execArgs: process.execArgv, cwd: process.cwd(), flag: process.env.GLADOFFICE_BUILD_LOW_MEMORY })); process.exit(0); }`,
      )
      for (const lowMemory of ['0', '1']) {
        const result = spawnSync(
          process.execPath,
          [resolve(root, 'apps/web/scripts/build.mjs'), '--mode', 'fixture'],
          {
            cwd: root,
            encoding: 'utf8',
            env: {
              ...process.env,
              NODE_OPTIONS: `--require=${preload}`,
              GLADOFFICE_TEST_RECORD: record,
              GLADOFFICE_BUILD_LOW_MEMORY: lowMemory,
              GLADOFFICE_BUILD_HEAP_MB: '',
            },
          },
        )
        // Explicitly empty heap is invalid and never starts Vite.
        expect(result.status).not.toBe(0)
        const env: NodeJS.ProcessEnv = {
          ...process.env,
          NODE_OPTIONS: `--require=${preload}`,
          GLADOFFICE_TEST_RECORD: record,
          GLADOFFICE_BUILD_LOW_MEMORY: lowMemory,
        }
        delete env.GLADOFFICE_BUILD_HEAP_MB
        const valid = spawnSync(
          process.execPath,
          [resolve(root, 'apps/web/scripts/build.mjs'), '--mode', 'fixture'],
          { cwd: root, encoding: 'utf8', env },
        )
        expect(valid.status, valid.stderr).toBe(0)
        const saved = JSON.parse(readFileSync(record, 'utf8'))
        expect(saved.execArgs).toContain(`--max-old-space-size=${lowMemory === '1' ? 4608 : 8192}`)
        expect(saved.args.slice(-2)).toEqual(['--mode', 'fixture'])
        expect(saved.cwd).toBe(resolve(root, 'apps/web'))
        expect(saved.flag).toBe(lowMemory)
      }
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })
})

async function configured(flag: string, command: 'build' | 'serve' = 'build', extra = {}) {
  const previous = process.env.GLADOFFICE_BUILD_LOW_MEMORY
  process.env.GLADOFFICE_BUILD_LOW_MEMORY = flag
  try {
    return await resolveConfig(
      { configFile: resolve(root, 'apps/web/vite.config.ts'), logLevel: 'silent', ...extra },
      command,
    )
  } finally {
    if (previous === undefined) delete process.env.GLADOFFICE_BUILD_LOW_MEMORY
    else process.env.GLADOFFICE_BUILD_LOW_MEMORY = previous
  }
}

it('every original production plugin, input, target and security budget remains active', async () => {
  const normal = await configured('0')
  const low = await configured('1')
  const names = normal.plugins.map((plugin) => plugin.name)
  const lowNames = low.plugins.map((plugin) => plugin.name)
  for (const name of new Set(names))
    expect(lowNames.filter((item) => item === name).length, name).toBe(
      names.filter((item) => item === name).length,
    )
  for (const name of [
    'gladoffice-low-memory-scheduling',
    'gladoffice-deferred-template-json',
    'gladoffice-low-memory-json-import-guard',
  ])
    expect(lowNames).toContain(name)
  for (const key of ['root', 'base', 'publicDir'] as const) expect(low[key]).toEqual(normal[key])
  for (const key of [
    'outDir',
    'emptyOutDir',
    'target',
    'assetsInlineLimit',
    'sourcemap',
    'manifest',
    'minify',
  ] as const)
    expect(low.build[key], key).toEqual(normal.build[key])
  expect(low.build.rollupOptions.input).toEqual(normal.build.rollupOptions.input)
  expect(low.build.rollupOptions.external).toEqual(normal.build.rollupOptions.external)
  expect(low.worker.format).toEqual(normal.worker.format)
  expect(low.build.rollupOptions.maxParallelFileOps).toBe(2)
  expect(low.build.reportCompressedSize).toBe(false)
  const atomic = low.plugins.find(
    (plugin) => plugin.name === 'gladoffice-fluent-atomic-imports',
  )?.transform
  if (typeof atomic !== 'function') throw new Error('Expected configured atomic import transform')
  const routed = await atomic.call(
    { parse: parseAst } as never,
    "import { AddRegular } from '@fluentui/react-icons';",
    'fixture.js',
  )
  expect(routed && typeof routed === 'object' ? routed.code : routed).toContain(
    '@fluentui/react-icons/svg/add',
  )
})

it('source-map, minifier and watch incompatibilities fail explicitly', async () => {
  await expect(configured('1', 'build', { build: { sourcemap: true } })).rejects.toThrow(
    /source maps|sourcemap/i,
  )
  await expect(configured('1', 'build', { build: { minify: false } })).rejects.toThrow(
    /esbuild minifier/,
  )
  await expect(configured('1', 'build', { build: { watch: {} } })).rejects.toThrow(/watch mode/)
  const served = await configured('1', 'serve')
  expect(served.plugins.some((plugin) => plugin.name === 'gladoffice-low-memory-scheduling')).toBe(
    false,
  )
})

it('unsupported static JSON imports fail instead of changing namespace semantics', async () => {
  const hook = defaultJsonImportsOnly().transform
  if (typeof hook !== 'function') throw new Error('Expected direct JSON guard transform')
  const context = {
    parse: parseAst,
    error(message: string) {
      throw new Error(message)
    },
  }
  for (const code of [
    'import { label } from "./data.json";',
    'import * as labels from "./data.json";',
    'export * from "./data.json";',
    'export { label as greeting } from "./data.json";',
  ])
    expect(() => hook.call(context as never, code, 'entry.js')).toThrow(/only default JSON imports/)
  for (const code of [
    'import data from "./data.json";',
    'import { default as data } from "./data.json";',
    'export { default as data } from "./data.json";',
    'import * as data from "./data.json?url";',
    'import data from "./data.json?raw";',
  ])
    expect(hook.call(context as never, code, 'entry.js')).toBeNull()
  const entry = resolve(root, 'profile-json-fixture.js')
  const json = resolve(root, 'profile-json-fixture.json')
  const result = await build({
    configFile: false,
    logLevel: 'silent',
    publicDir: false,
    json: { stringify: true, namedExports: false },
    plugins: [
      {
        name: 'fixture',
        resolveId(id) {
          return id === entry || id === json ? id : null
        },
        load(id) {
          return id === entry
            ? `import data from ${JSON.stringify(json)}; export default data;`
            : id === json
              ? '{"valid":42}'
              : null
        },
      },
      defaultJsonImportsOnly(),
    ],
    build: {
      write: false,
      minify: 'esbuild',
      rollupOptions: { input: entry, preserveEntrySignatures: 'strict' },
    },
  })
  const outputs = Array.isArray(result) ? result : [result]
  expect(
    outputs
      .flatMap((part) => ('output' in part ? part.output : []))
      .some((part) => part.type === 'chunk' && part.code.includes('valid')),
  ).toBe(true)
})

it('promoted helper fixtures preserve all icons, templates, emitted bytes and scheduling', () => {
  const names = ['build-memory-scheduling', 'deferred-template-json', 'fluent-atomic-imports']
  const result = spawnSync(
    process.execPath,
    [
      '--max-old-space-size=512',
      '--test',
      '--test-concurrency=1',
      ...names.map((name) => resolve(root, 'apps/web/config/low-memory-tests', `${name}.test.mjs`)),
    ],
    { cwd: root, encoding: 'utf8', timeout: 25000 },
  )
  expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0)
  expect(result.stdout).toMatch(/(?:pass 19|# pass 19)/)
}, 30000)
