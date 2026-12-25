// SPDX-License-Identifier: Apache-2.0
// docs/spec/quality.md, Budgets: What Docs loads only on use
import { resolve } from 'node:path'
import { build, normalizePath, type Rollup } from 'vite'
import { expect, it } from 'vitest'
import { engineSlices } from '../config/engine-slices'

const engine = normalizePath(resolve(import.meta.dirname, '../../../packages/docx-engine/src'))
const entry = '\0page-helpers'
/** the lines of built code that make a module variable */
const STATE =
  /^(?:let|var) (?!.*= class ).*|^const .*new (?:Weak)?(?:Map|Set)\(\).*|^const .*= (?:\{\}|\[\]|Object\.create\(null\));?$/gm

it("the Word engine's page helpers bring neither its parser nor a module variable", async () => {
  const output = (await build({
    configFile: false,
    logLevel: 'silent',
    build: {
      write: false,
      minify: false,
      target: 'es2022',
      rollupOptions: { input: entry, preserveEntrySignatures: 'strict' },
    },
    plugins: [
      engineSlices(),
      {
        name: 'entry',
        resolveId: (id) => (id === entry ? id : null),
        load: (id) =>
          id === entry
            ? ['page-helpers', 'drawing-images', 'field-code']
                .map((file) => `export * from '${engine}/glad/${file}.ts'`)
                .join('\n')
            : null,
      },
    ],
  })) as Rollup.RollupOutput
  const modules = output.output.flatMap((file) =>
    file.type === 'chunk' && file.isEntry ? Object.entries(file.modules) : [],
  )
  const slices = modules.filter(([id]) => id.endsWith('?slice'))
  const names = modules.map(([id]) => id.replaceAll('\\', '/').replace(/^.*\/src\//, ''))
  expect(names).toContain('parse.ts?slice')
  expect(names).not.toContain('parse.ts')
  expect(names.filter((name) => name.includes('jszip'))).toEqual([])
  const code = slices.reduce((sum, [, module]) => sum + module.renderedLength, 0)
  expect(code).toBeLessThan(40_000)
  // each instance has its own module variables, so a helper may keep none
  const state = slices.flatMap(([, module]) =>
    [...(module.code ?? '').matchAll(STATE)].map(([line]) => line),
  )
  expect(state).toEqual([])
}, 60_000)

it('a module variable is a let, or a const that starts empty', () => {
  const found = (code: string) => code.match(STATE) ?? []
  for (const line of [
    'let last = null;',
    'const cache = new Map();',
    'const seen = /* @__PURE__ */ new WeakSet();',
    'const cache = {};',
    'const cache = Object.create(null);',
    'const list = [];',
  ])
    expect(found(line)).toEqual([line])
  for (const line of [
    'const NAMES = new Set(["w:p"]);',
    'const pick = (from = {}) => from.id;',
    '  const out = [];',
    'var Reader = class {',
  ])
    expect(found(line)).toEqual([])
})
