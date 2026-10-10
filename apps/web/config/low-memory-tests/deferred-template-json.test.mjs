// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, writeFile, mkdir, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'vite'
import { parseAst } from 'rollup/parseAst'
import { fileURLToPath } from 'node:url'
import { readdirSync, readFileSync } from 'node:fs'
import { deferredTemplateJson } from '../deferred-template-json.mjs'

async function fixture(run) {
  const root = await mkdtemp(join(tmpdir(), 'gladoffice-template-json-'))
  await mkdir(join(root, 'templates'))
  try {
    await run(root)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

async function bundle(root, plugin) {
  const result = await build({
    configFile: false,
    root,
    publicDir: false,
    logLevel: 'silent',
    json: { stringify: true, namedExports: false },
    plugins: plugin ? [plugin] : [],
    build: {
      write: false,
      minify: 'esbuild',
      sourcemap: false,
      target: 'es2022',
      rollupOptions: {
        input: join(root, 'entry.js'),
        preserveEntrySignatures: 'strict',
        maxParallelFileOps: 2,
      },
    },
  })
  return (Array.isArray(result) ? result : [result])
    .flatMap((part) => part.output)
    .map((item) =>
      item.type === 'chunk'
        ? {
            type: item.type,
            fileName: item.fileName,
            code: item.code,
            modules: Object.keys(item.modules),
            imports: item.imports,
            dynamicImports: item.dynamicImports,
            isDynamicEntry: item.isDynamicEntry,
          }
        : { type: item.type, fileName: item.fileName, source: item.source },
    )
    .sort((a, b) => a.fileName.localeCompare(b.fileName))
}

const options = (root) => ({
  templatesDirectory: join(root, 'templates'),
  allowedImporter: join(root, 'entry.js'),
})

test('deferred JSON retains exact minified bytes, hashed names and per-template lazy provenance', () =>
  fixture(async (root) => {
    await writeFile(
      join(root, 'entry.js'),
      'export const templates = import.meta.glob("./templates/*.json");',
    )
    const values = [
      {
        id: 'one',
        nested: {
          label: 'Ελληνικά 中文 🌱',
          quotes: '"\\\n\r\u2028\u2029',
          html: '</script>',
          values: [null, true, 1.25],
        },
      },
      { ...JSON.parse('{"__proto__":{"harmless":true}}'), id: 'two', large: 'text '.repeat(4000) },
    ]
    for (const [i, value] of values.entries())
      await writeFile(join(root, 'templates', `${i}.json`), JSON.stringify(value, null, 2))
    const normal = await bundle(root)
    const optimized = await bundle(root, deferredTemplateJson(options(root)))
    assert.deepEqual(optimized, normal)
    assert.equal(optimized.filter((item) => item.isDynamicEntry).length, 2)
    for (const chunk of optimized.filter((item) => item.isDynamicEntry)) {
      assert.equal(chunk.modules.length, 1)
      assert.match(chunk.modules[0], /templates[/\\]\d\.json$/)
      assert.equal(chunk.imports.length, 0)
      assert.doesNotMatch(chunk.code, /GLADOFFICE_DEFERRED_TEMPLATE/)
      const evaluated = await import(
        `data:text/javascript;base64,${Buffer.from(chunk.code).toString('base64')}`
      )
      const index = Number(/(\d)\.json$/.exec(chunk.modules[0])[1])
      assert.deepEqual(evaluated.default, values[index])
    }
  }))

test('static importers fail instead of allowing tree-shaking with placeholder data', () =>
  fixture(async (root) => {
    await writeFile(
      join(root, 'entry.js'),
      'import value from "./templates/one.json"; export const name = value.id;',
    )
    await writeFile(join(root, 'templates/one.json'), '{"id":"one"}')
    await assert.rejects(
      bundle(root, deferredTemplateJson(options(root))),
      /only the expected dynamic importer/,
    )
  }))

test('unexpected dynamic importers fail closed', () =>
  fixture(async (root) => {
    await writeFile(join(root, 'entry.js'), 'export const load = () => import("./other.js");')
    await writeFile(
      join(root, 'other.js'),
      'export const load = () => import("./templates/one.json");',
    )
    await writeFile(join(root, 'templates/one.json'), '{"id":"one"}')
    await assert.rejects(
      bundle(root, deferredTemplateJson(options(root))),
      /only the expected dynamic importer/,
    )
  }))

test('invalid JSON still fails the build before rendering', () =>
  fixture(async (root) => {
    await writeFile(
      join(root, 'entry.js'),
      'export const load = () => import("./templates/one.json");',
    )
    await writeFile(join(root, 'templates/one.json'), '{bad json}')
    await assert.rejects(bundle(root, deferredTemplateJson(options(root))), /JSON/)
  }))

test('required JSON parse mode and disabled final source maps are enforced', () => {
  const plugin = deferredTemplateJson({
    templatesDirectory: '/templates',
    allowedImporter: '/entry.js',
  })
  for (const config of [
    { json: { stringify: false, namedExports: false }, build: { sourcemap: false } },
    { json: { stringify: true, namedExports: true }, build: { sourcemap: false } },
    { json: { stringify: true, namedExports: false }, build: { sourcemap: true } },
  ])
    assert.throws(() => plugin.configResolved(config), /requires/)
})

test('largest shipped templates retain exact emitted output', () =>
  fixture(async (root) => {
    await writeFile(
      join(root, 'entry.js'),
      'export const templates = import.meta.glob("./templates/*.json");',
    )
    const names = [
      'calendar-ocean-observatory-daylight-almanac-g1993.json',
      'calendar-andean-peru-textile-year-2027.json',
      'calendar-2027-year-bold-modern.json',
    ]
    for (const name of names) {
      const source = await readFile(
        new URL(`../../../../packages/templates/templates/${name}`, import.meta.url),
      )
      await writeFile(join(root, 'templates', name), source)
    }
    assert.deepEqual(await bundle(root, deferredTemplateJson(options(root))), await bundle(root))
  }))

test('changed source, merged chunks and missing markers cannot silently produce output', () =>
  fixture(async (root) => {
    const path = join(root, 'templates/one.json')
    await writeFile(path, '{"id":"one"}')
    const plugin = deferredTemplateJson(options(root))
    plugin.load(path)
    const context = {
      error(message) {
        throw new Error(message)
      },
      parse: parseAst,
    }
    const chunk = { modules: { [path]: {} }, facadeModuleId: path, isDynamicEntry: true }
    assert.throws(
      () => plugin.renderChunk.call(context, 'export default null;', chunk),
      /exactly one/,
    )
    assert.throws(
      () =>
        plugin.renderChunk.call(context, '', {
          ...chunk,
          modules: { [path]: {}, '/extra.js': {} },
        }),
      /single-module/,
    )
    assert.throws(() => plugin.generateBundle.call(context), /not restored/)
    await writeFile(path, '{"id":"changed"}')
    assert.throws(() => plugin.renderChunk.call(context, '', chunk), /changed during build/)
  }))

test('files outside the template directory or query imports are not changed', () => {
  const root = fileURLToPath(new URL('../../../..', import.meta.url))
  const plugin = deferredTemplateJson({
    templatesDirectory: join(root, 'packages/templates/templates'),
    allowedImporter: join(root, 'packages/templates/src/index.ts'),
  })
  assert.equal(plugin.load(join(root, 'packages/templates/src/index.json')), null)
  assert.equal(plugin.load(join(root, 'packages/templates/templates/example.json?url')), null)
})

test('every shipped template restores its exact parsed JSON while graph data stays tiny', () => {
  const root = fileURLToPath(new URL('../../../..', import.meta.url))
  const directory = join(root, 'packages/templates/templates')
  const importer = join(root, 'packages/templates/src/index.ts')
  const plugin = deferredTemplateJson({ templatesDirectory: directory, allowedImporter: importer })
  const files = readdirSync(directory).filter((file) => file.endsWith('.json'))
  assert.equal(files.length, 3369)
  const context = {
    error(message) {
      throw new Error(message)
    },
    parse: parseAst,
    getModuleInfo() {
      return { importers: [], dynamicImporters: [importer] }
    },
  }
  let originalCharacters = 0
  let placeholderCharacters = 0
  for (const file of files) {
    const path = join(directory, file)
    const original = readFileSync(path, 'utf8')
    const tiny = plugin.load(path)
    originalCharacters += original.length
    placeholderCharacters += tiny.length
    const code = `const data = JSON.parse(${JSON.stringify(tiny)}); export default data;`
    const result = plugin.renderChunk.call(context, code, {
      modules: { [path]: {} },
      facadeModuleId: path,
      isDynamicEntry: true,
    })
    const literal = parseAst(result.code).body[0].declarations[0].init.arguments[0].value
    assert.equal(literal, JSON.stringify(JSON.parse(original)), file)
  }
  plugin.buildEnd.call(context)
  plugin.generateBundle.call(context)
  assert.ok(placeholderCharacters < originalCharacters / 100)
  console.log(
    JSON.stringify({ templates: files.length, originalCharacters, placeholderCharacters }),
  )
})
