// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'

const require = createRequire(import.meta.url)
const eslintRequire = createRequire(require.resolve('eslint/package.json'))
const { minimatch, braceExpand } = eslintRequire('minimatch')
const viteRequire = createRequire(require.resolve('vite/package.json'))
const postcss = viteRequire('postcss')
const postcssRequire = createRequire(viteRequire.resolve('postcss/package.json'))
const { SourceMapConsumer } = postcssRequire('source-map-js')

test('every patch is for the installed version, as Bun skips another version without a word', () => {
  const manifest = (path) => JSON.parse(readFileSync(new URL(`../../${path}`, import.meta.url)))
  const patched = Object.keys(manifest('package.json').patchedDependencies)
  const installed = patched.map((key) => {
    const name = key.slice(0, key.lastIndexOf('@'))
    return `${name}@${manifest(`node_modules/${name}/package.json`).version}`
  })
  assert.deepEqual(patched, installed)
})

test('math rendering ignores inherited trust settings', () => {
  const mermaidRequire = createRequire(require.resolve('mermaid'))
  const katex = mermaidRequire('katex')
  const options = Object.assign(Object.create({ trust: true }), { strict: 'ignore' })
  const html = katex.renderToString('\\includegraphics{https://example.com/tracker.png}', options)
  assert.doesNotMatch(html, /<img\b/)
  assert.match(katex.renderToString('x^2+1', options), /<msup>/)
})

test('lint globs preserve excessive nesting as literal text', () => {
  const pattern = '{'.repeat(3000) + 'a,b' + '}'.repeat(3000)
  assert.deepEqual(braceExpand(pattern), [pattern])
})

test('lint globs expand long comma lists without exhausting the stack', () => {
  const pattern = '{' + '{a},'.repeat(10_000) + 'b}'
  const expanded = braceExpand(pattern)
  assert.equal(expanded.length, 10_001)
  assert.equal(expanded[0], '{a}')
  assert.equal(expanded.at(-1), 'b')
})

test('lint globs stop rewriting excessive closing braces', () => {
  const pattern = '{a}' + '}'.repeat(2000) + ',z}'
  assert.deepEqual(braceExpand(pattern), [pattern])
})

test('lint globs still select TypeScript and Svelte source files', () => {
  const pattern = '{apps,packages}/**/*.{ts,svelte}'
  assert.equal(minimatch('apps/web/src/App.svelte', pattern), true)
  assert.equal(minimatch('packages/docs-core/src/index.ts', pattern), true)
  assert.equal(minimatch('apps/web/package.json', pattern), false)
})

test('CSS source maps reject excessive indexed offsets before processing mappings', () => {
  assert.throws(
    () =>
      new SourceMapConsumer({
        version: 3,
        sections: [
          {
            offset: { line: 100_000_000, column: 0 },
            map: { version: 3, sources: ['input.css'], names: [], mappings: 'AAAA' },
          },
        ],
      }),
    /Section offset line must not exceed/,
  )
})

test('PostCSS preserves original source locations when rewriting CSS', async () => {
  const result = await postcss([
    {
      postcssPlugin: 'rewrite-display',
      Declaration(declaration) {
        if (declaration.prop === 'display') declaration.value = 'grid'
      },
    },
  ]).process('.panel { display: block; }', {
    from: 'input.css',
    to: 'output.css',
    map: { inline: false },
  })
  assert.match(result.css, /display: grid/)
  const consumer = new SourceMapConsumer(result.map.toJSON())
  assert.deepEqual(consumer.originalPositionFor({ line: 1, column: 9 }), {
    source: 'input.css',
    line: 1,
    column: 9,
    name: null,
  })
})
