// SPDX-License-Identifier: Apache-2.0
import type { Plugin } from 'vite'
import type { Program } from 'estree'
export function fluentImportPath(name: string): string | null
export function rewriteFluentImports(
  code: string,
  parse: (source: string) => Program,
  verifyExport?: (path: string, name: string) => boolean,
): { code: string; map: null } | null
export function fluentAtomicImports(): Plugin
