// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import type { Plugin } from 'vite'

export function withoutSizedIcons(source: string): string {
  return source
    .split('\n')
    .filter((line) => !line.includes('./sizedIcons/'))
    .join('\n')
}

/** Sheets uses the unsized Fluent icons. Omit the sized chunks before Rollup loads them. */
export function fluentIconsWithoutSizes(): Plugin {
  const tag = '?without-sized-icons'
  return {
    name: 'gladoffice-fluent-icons-without-sizes',
    apply: 'build',
    enforce: 'pre',
    async resolveId(source, importer, options) {
      if (source !== '@fluentui/react-icons') return null
      const resolved = await this.resolve(source, importer, { ...options, skipSelf: true })
      return resolved && { ...resolved, id: resolved.id + tag }
    },
    load(id) {
      if (!id.endsWith(tag)) return null
      return withoutSizedIcons(readFileSync(id.slice(0, -tag.length), 'utf8'))
    },
  }
}
