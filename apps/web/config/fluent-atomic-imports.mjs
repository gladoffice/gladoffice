// SPDX-License-Identifier: Apache-2.0
// Vendor-documented public atomic SVG routing for the explicit low-memory build.
// Reference: @fluentui/react-icons/docs/build-transforms.md (installed 2.0.333).
// https://github.com/microsoft/fluentui-system-icons/blob/main/packages/react-icons/docs/build-transforms.md
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'

const require = createRequire(import.meta.url)
const verified = new Map()

export function fluentImportPath(name) {
  if (name === 'useIconContext' || name === 'IconDirectionContextProvider')
    return '@fluentui/react-icons/providers'
  const match = /^(.+?)(\d+)?(Regular|Filled|Light|Color)$/.exec(name)
  if (!match) return null
  const slug = match[1]
    .replace(/[a-z\d](?=[A-Z])|[a-zA-Z](?=\d)|[A-Z](?=[A-Z][a-z])/g, '$&-')
    .toLowerCase()
  return `@fluentui/react-icons/svg/${slug}`
}

function hasExport(path, name) {
  const key = `${path}:${name}`
  if (!verified.has(key)) {
    try {
      const source = readFileSync(require.resolve(path), 'utf8')
      verified.set(key, new RegExp(`\\bexports\\.${name}\\b`).test(source))
    } catch {
      verified.set(key, false)
    }
  }
  return verified.get(key)
}

/** Unknown, namespace, default, attributed, or mixed imports remain unchanged. */
export function rewriteFluentImports(code, parse, verifyExport = hasExport) {
  if (!code.includes('@fluentui/react-icons')) return null
  const ast = parse(code)
  const replacements = []
  for (const node of ast.body) {
    if (
      node.type !== 'ImportDeclaration' ||
      node.source.value !== '@fluentui/react-icons' ||
      !node.specifiers.length ||
      node.attributes?.length ||
      node.specifiers.some((specifier) => specifier.type !== 'ImportSpecifier')
    )
      continue
    const imports = []
    for (const specifier of node.specifiers) {
      const name = specifier.imported.name ?? specifier.imported.value
      const path = fluentImportPath(name)
      if (!path || !verifyExport(path, name)) break
      const binding = name === specifier.local.name ? name : `${name} as ${specifier.local.name}`
      imports.push(`import { ${binding} } from ${JSON.stringify(path)};`)
    }
    if (imports.length === node.specifiers.length)
      replacements.push({ start: node.start, end: node.end, code: imports.join('\n') })
  }
  if (!replacements.length) return null
  for (const replacement of replacements.reverse())
    code = code.slice(0, replacement.start) + replacement.code + code.slice(replacement.end)
  return { code, map: null }
}

export function fluentAtomicImports() {
  return {
    name: 'gladoffice-fluent-atomic-imports',
    apply: 'build',
    // Run after TypeScript/Svelte lowering; only JavaScript imports reach parse().
    enforce: 'post',
    transform(code) {
      return rewriteFluentImports(code, (source) => this.parse(source))
    },
  }
}
