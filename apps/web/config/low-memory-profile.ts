// SPDX-License-Identifier: Apache-2.0
import { resolve } from 'node:path'
import type { Plugin, UserConfig } from 'vite'
import { lowMemoryEnabled } from '../scripts/build-options.mjs'
import { fluentAtomicImports } from './fluent-atomic-imports.mjs'
import { memoryScheduling } from './build-memory-scheduling.mjs'
import { deferredTemplateJson } from './deferred-template-json.mjs'

/** Default-only JSON representation must never silently remove used named exports. */
export function defaultJsonImportsOnly(): Plugin {
  return {
    name: 'gladoffice-low-memory-json-import-guard',
    apply: 'build',
    enforce: 'post',
    transform(code, id) {
      if (!code.includes('.json')) return null
      for (const node of this.parse(code).body) {
        if (!('source' in node) || !node.source || typeof node.source.value !== 'string') continue
        const source = node.source.value
        if (!/\.json(?:$|\?)/.test(source) || /[?&](?:url|raw|worker)(?:[=&]|$)/.test(source))
          continue
        const unsupported =
          node.type === 'ExportAllDeclaration' ||
          (node.type === 'ImportDeclaration' &&
            node.specifiers.some(
              (specifier) =>
                specifier.type === 'ImportNamespaceSpecifier' ||
                (specifier.type === 'ImportSpecifier' &&
                  (specifier.imported.type === 'Identifier'
                    ? specifier.imported.name
                    : specifier.imported.value) !== 'default'),
            )) ||
          (node.type === 'ExportNamedDeclaration' &&
            node.specifiers.some(
              (specifier) =>
                (specifier.local.type === 'Identifier'
                  ? specifier.local.name
                  : specifier.local.value) !== 'default',
            ))
        if (unsupported)
          this.error(`Low-memory build supports only default JSON imports: ${source} in ${id}`)
      }
      return null
    },
  }
}

/** Overlay only: the caller retains the complete normal production configuration. */
export function lowMemoryBuildProfile(
  root: string,
  command: 'build' | 'serve',
  env: Record<string, string | undefined> = process.env,
): UserConfig {
  if (command !== 'build' || !lowMemoryEnabled(env.GLADOFFICE_BUILD_LOW_MEMORY)) return {}
  return {
    json: { stringify: true, namedExports: false },
    esbuild: { sourcemap: false },
    plugins: [
      fluentAtomicImports(),
      memoryScheduling({ limit: 1 }),
      deferredTemplateJson({
        templatesDirectory: resolve(root, 'packages/templates/templates'),
        allowedImporter: resolve(root, 'packages/templates/src/index.ts'),
      }),
      defaultJsonImportsOnly(),
    ],
    build: {
      reportCompressedSize: false,
      commonjsOptions: { sourceMap: false },
      rollupOptions: { maxParallelFileOps: 2 },
    },
    worker: { rollupOptions: { maxParallelFileOps: 2 } },
  }
}
