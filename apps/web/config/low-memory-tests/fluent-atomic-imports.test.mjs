// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseAst } from 'rollup/parseAst'
import { build, transformWithEsbuild } from 'vite'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  fluentAtomicImports,
  fluentImportPath,
  rewriteFluentImports,
} from '../fluent-atomic-imports.mjs'

const require = createRequire(import.meta.url)
const catalog = readFileSync(
  new URL('../../../../apps/sheets/src/renderer/icon-catalog.ts', import.meta.url),
  'utf8',
)
const { code: compiled } = await transformWithEsbuild(catalog, 'icon-catalog.ts', {
  loader: 'ts',
  sourcemap: false,
})
const ast = parseAst(compiled)
const imports = ast.body.filter(
  (node) => node.type === 'ImportDeclaration' && node.source.value === '@fluentui/react-icons',
)
const names = imports.flatMap((node) => node.specifiers.map((specifier) => specifier.imported.name))

test('every catalog icon retains its exported component and exact SVG', () => {
  assert.ok(names.length >= 230, `Catalog must retain its complete icon set: ${names.length}`)
  const barrel = require('@fluentui/react-icons')
  for (const name of names) {
    const atomic = require(fluentImportPath(name))
    assert.ok(atomic[name], name)
    for (const props of [
      {},
      {
        primaryFill: 'currentColor',
        className: 'gladoffice-icon',
        title: name,
        width: 40,
        height: 40,
      },
    ]) {
      assert.equal(
        renderToStaticMarkup(createElement(atomic[name], props)),
        renderToStaticMarkup(createElement(barrel[name], props)),
        name,
      )
    }
  }
})

test('all catalog imports are rewritten after type removal without losing aliases', () => {
  const rewritten = rewriteFluentImports(compiled, parseAst)
  assert.ok(rewritten)
  const result = parseAst(rewritten.code).body.filter((node) => node.type === 'ImportDeclaration')
  assert.equal(result.filter((node) => node.source.value === '@fluentui/react-icons').length, 0)
  const atomic = result.filter((node) => node.source.value.startsWith('@fluentui/react-icons/svg/'))
  assert.deepEqual(
    atomic.flatMap((node) => node.specifiers.map((specifier) => specifier.imported.name)),
    names,
  )
  const alias = rewriteFluentImports(
    "import { AddRegular as Plus } from '@fluentui/react-icons'; export { Plus }",
    parseAst,
  )
  assert.match(alias.code, /AddRegular as Plus/)
  assert.match(alias.code, /@fluentui\/react-icons\/svg\/add/)
})

test('unknown exports, namespaces, defaults, side effects and mixed imports are preserved', () => {
  for (const code of [
    "import { Unknown } from '@fluentui/react-icons'",
    "import { AddRegular, Unknown } from '@fluentui/react-icons'",
    "import * as icons from '@fluentui/react-icons'",
    "import icons, { AddRegular } from '@fluentui/react-icons'",
    "import '@fluentui/react-icons'",
    "export { AddRegular } from '@fluentui/react-icons'",
    "import { AddRegular } from '@fluentui/react-icons/svg/add'",
  ])
    assert.equal(rewriteFluentImports(code, parseAst), null, code)
  assert.equal(
    rewriteFluentImports(
      "import { AddRegular } from '@fluentui/react-icons'",
      parseAst,
      () => false,
    ),
    null,
  )
})

test('documented size, numeric and provider routes remain exact', () => {
  assert.equal(fluentImportPath('AccessTime24Filled'), '@fluentui/react-icons/svg/access-time')
  assert.equal(
    fluentImportPath('ArrowRotateClockwise24Regular'),
    '@fluentui/react-icons/svg/arrow-rotate-clockwise',
  )
  assert.equal(fluentImportPath('useIconContext'), '@fluentui/react-icons/providers')
  assert.equal(fluentImportPath('Unknown'), null)
})

test('Vite consumes atomic imports without parsing the root or sized-icon barrels', async () => {
  const entry = fileURLToPath(new URL('../../../../fluent-build-probe.ts', import.meta.url))
  const result = await build({
    configFile: false,
    logLevel: 'silent',
    plugins: [
      {
        name: 'fluent-probe-entry',
        resolveId(id) {
          return id === entry ? id : null
        },
        load(id) {
          return id === entry
            ? "import type { FluentIcon } from '@fluentui/react-icons'; import { AddRegular as Plus, AccessibilityRegular } from '@fluentui/react-icons'; export const icons: FluentIcon[] = [Plus, AccessibilityRegular]"
            : null
        },
      },
      fluentAtomicImports(),
    ],
    build: {
      write: false,
      minify: false,
      lib: { entry, formats: ['es'] },
      rollupOptions: { external: ['react', 'react/jsx-runtime'] },
    },
  })
  const results = Array.isArray(result) ? result : [result]
  const modules = results
    .flatMap((entry) => entry.output)
    .filter((output) => output.type === 'chunk')
    .flatMap((chunk) => Object.keys(chunk.modules))
  assert.ok(modules.some((id) => id.includes('/@fluentui/react-icons/lib/atoms/svg/add.js')))
  assert.ok(
    modules.some((id) => id.includes('/@fluentui/react-icons/lib/atoms/svg/accessibility.js')),
  )
  assert.ok(modules.every((id) => !id.includes('/@fluentui/react-icons/lib/sizedIcons/')))
  assert.ok(modules.every((id) => !id.endsWith('/@fluentui/react-icons/lib/index.js')))
})
