// SPDX-License-Identifier: Apache-2.0
export interface HeaderRule {
  path: RegExp
  headers: Record<string, string>
}

/** Parse the simple generic-host format shipped in dist/_headers. */
export function parseStaticHeaders(source: string): HeaderRule[] {
  const rules: HeaderRule[] = []
  let current: HeaderRule | undefined
  for (const line of source.split(/\r?\n/)) {
    if (!line.trim() || line.trimStart().startsWith('#')) continue
    if (line.startsWith('/')) {
      const expression = line
        .trim()
        .split('*')
        .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
        .join('.*')
      current = { path: new RegExp(`^${expression}$`), headers: {} }
      rules.push(current)
    } else if (current && /^\s/.test(line)) {
      const colon = line.indexOf(':')
      if (colon > 0) current.headers[line.slice(0, colon).trim()] = line.slice(colon + 1).trim()
    }
  }
  return rules
}

export function headersForPath(rules: HeaderRule[], pathname: string): Record<string, string> {
  return Object.assign(
    {},
    ...rules.filter((rule) => rule.path.test(pathname)).map((rule) => rule.headers),
  )
}
