// SPDX-License-Identifier: Apache-2.0
import { globSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'
import type { Plugin } from 'vite'
import { repoRoot } from './build-env'

/** Named imports and re-exports, or null when this source needs the whole barrel. */
export function lucideNamesIn(source: string, file?: string): Set<string> | null {
  const names = new Set<string>()
  if (!source.includes('lucide')) return names

  if (file?.endsWith('.svelte') ?? source.trimStart().startsWith('<')) {
    // A component can also import a module inside a markup expression.
    const scripts: string[] = []
    const markup = source.replace(
      /<!--[\s\S]*?-->|<script\b[^>]*>([\s\S]*?)<\/script>/g,
      (_, script?: string) => {
        if (script) scripts.push(script)
        return ''
      },
    )
    if (/\bimport\s*\(\s*['"`]lucide['"`]/.test(markup)) return null
    source = scripts.join('\n')
  }

  function needsWholeBarrel(node: ts.Node): true | undefined {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      const specifier = node.moduleSpecifier
      if (!specifier || !ts.isStringLiteral(specifier) || specifier.text !== 'lucide') return
      if (ts.isImportDeclaration(node) && node.importClause?.name) return true
      const bindings = ts.isImportDeclaration(node)
        ? node.importClause?.namedBindings
        : node.exportClause
      if (!bindings || !('elements' in bindings)) return true
      for (const member of bindings.elements) {
        const name = (member.propertyName ?? member.name).text
        if (name === 'icons' || name === 'default') return true
        names.add(name)
      }
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const specifier = node.arguments[0]
      if (specifier && ts.isStringLiteralLike(specifier) && specifier.text === 'lucide') return true
    }
    return ts.forEachChild(node, needsWholeBarrel)
  }

  const module = ts.createSourceFile(file ?? 'icons.ts', source, ts.ScriptTarget.Latest)
  return needsWholeBarrel(module) ? null : names
}

function importedIcons(owner: string): Set<string> | null {
  const names = new Set<string>()
  const pattern = `{apps,packages}/${owner}/src/**/*.{svelte,ts,tsx,js,jsx,mjs,mts}`
  for (const file of globSync(pattern, { cwd: repoRoot })) {
    const imported = lucideNamesIn(readFileSync(join(repoRoot, file), 'utf8'), file)
    if (!imported) return null
    for (const name of imported) names.add(name)
  }
  return names
}

export function trimLucideBarrel(source: string, names: ReadonlySet<string>): string {
  return source
    .split('\n')
    .flatMap((line) => {
      if (line.includes('iconsAndAliases')) return []
      const icon = /^export \{ ([^}]+) \} from '\.\/icons\//.exec(line)
      if (!icon) return [line]
      const members = icon[1]!
      const kept = members
        .split(', ')
        .filter((member) => names.has(member.slice('default as '.length)))
      return kept.length ? [line.replace(members, kept.join(', '))] : []
    })
    .join('\n')
}

/**
 * Each package draws with its own copy of the lucide icons it imports (docs/spec/quality.md,
 * Budgets: requests per first open). An icon module is a few dozen bytes; shared between two
 * packages it becomes a chunk of its own, one more request in every first open that needs
 * it, each time another editor or viewer starts using the same icon.
 * Rollup loads every re-export before tree-shaking, once per owner. Trimming the barrel to
 * the owner's named imports keeps those unused icon modules out of memory.
 */
export function ownLucideIcons(): Plugin {
  const tag = '?lucide-for='
  const icons = new Map<string, Set<string> | null>()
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
      const tagAt = id.indexOf(tag)
      if (tagAt < 0) return null
      const file = id.slice(0, tagAt)
      const source = readFileSync(file, 'utf8')
      if (!file.replaceAll('\\', '/').endsWith('/lucide/dist/esm/lucide.mjs')) return source
      const owner = id.slice(tagAt + tag.length)
      let names = icons.get(owner)
      if (names === undefined) {
        names = importedIcons(owner)
        icons.set(owner, names)
      }
      return names ? trimLucideBarrel(source, names) : source
    },
  }
}
