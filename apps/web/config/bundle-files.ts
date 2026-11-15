// SPDX-License-Identifier: Apache-2.0
import { readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import type { OutputBundle, OutputChunk } from 'rollup'

/** a chunk's file with every file it statically imports, their CSS and their assets */
export function chunksFor(
  bundle: OutputBundle,
  file: string,
  result = new Set<string>(),
): Set<string> {
  if (result.has(file)) return result
  result.add(file)
  const chunk = bundle[file]
  if (!chunk || chunk.type !== 'chunk') return result
  for (const imported of chunk.imports) chunksFor(bundle, imported, result)
  const metadata = (
    chunk as OutputChunk & {
      viteMetadata?: { importedCss: Set<string>; importedAssets: Set<string> }
    }
  ).viteMetadata
  for (const css of metadata?.importedCss ?? []) result.add(css)
  for (const asset of metadata?.importedAssets ?? []) result.add(asset)
  return result
}

/** every file below a folder */
export function walk(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(resolve(directory, entry.name)) : [resolve(directory, entry.name)],
  )
}
