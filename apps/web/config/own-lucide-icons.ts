// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import type { Plugin } from 'vite'

/**
 * Each package draws with its own copy of the lucide icons it imports (docs/spec/quality.md,
 * Budgets: requests per first open). An icon module is a few dozen bytes; shared between two
 * packages it becomes a chunk of its own, one more request in every first open that needs
 * it, each time another editor or viewer starts using the same icon.
 */
export function ownLucideIcons(): Plugin {
  const tag = '?lucide-for='
  return {
    name: 'gladoffice-own-lucide-icons',
    apply: 'build',
    enforce: 'pre',
    async resolveId(source, importer, options) {
      if (!importer) return null
      const from = importer.replaceAll('\\', '/')
      const owner =
        source === 'lucide'
          ? /\/(?:apps|packages)\/([\w-]+)\/src\//.exec(from)?.[1]
          : source.startsWith('./') && from.includes(tag)
            ? from.slice(from.indexOf(tag) + tag.length)
            : undefined
      if (!owner) return null
      const file = importer.includes(tag) ? importer.slice(0, importer.indexOf(tag)) : importer
      const resolved = await this.resolve(source, file, { ...options, skipSelf: true })
      return resolved && { id: `${resolved.id}${tag}${owner}`, moduleSideEffects: false }
    },
    load(id) {
      return id.includes(tag) ? readFileSync(id.slice(0, id.indexOf(tag)), 'utf8') : null
    },
  }
}
