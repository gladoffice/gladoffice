// SPDX-License-Identifier: Apache-2.0
import { build, type Rollup } from 'vite'
import { expect, it } from 'vitest'
import { webBoundary } from '../config/web-boundary'
import { workspaceAliases } from '../config/workspace-aliases'

const entry = '\0engines'
const engines = ['pptx-engine', 'pptx-ops', 'pptx-render', 'docx-engine']

it("the engines' own entries reach no Node module in the page", async () => {
  const output = (await build({
    configFile: false,
    logLevel: 'silent',
    resolve: { alias: workspaceAliases() },
    build: {
      write: false,
      minify: false,
      target: 'es2022',
      rollupOptions: { input: entry, preserveEntrySignatures: 'strict' },
    },
    plugins: [
      webBoundary(),
      {
        name: 'entry',
        resolveId: (id) => (id === entry ? id : null),
        load: (id) =>
          id === entry
            ? engines.map((name, i) => `export * as e${i} from '@gladoffice/${name}'`).join('\n')
            : null,
      },
    ],
  })) as Rollup.RollupOutput
  expect(output.output.filter((file) => file.type === 'chunk' && file.isEntry)).toHaveLength(1)
}, 60_000)
