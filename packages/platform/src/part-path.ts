// SPDX-License-Identifier: Apache-2.0

/**
 * An internal relationship target of an Office package (pptx, docx, xlsx) as a package
 * path, from the part that points at it; null for URLs, malformed escapes and paths that
 * climb out of the package.
 */
export function partPath(from: string, target: string): string | null {
  let path: string
  try {
    path = decodeURIComponent(target).replaceAll('\\', '/')
  } catch {
    return null
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(path) || path.startsWith('//')) return null
  const parts = path.startsWith('/') ? [] : from.split('/').slice(0, -1)
  for (const segment of path.split('/')) {
    if (segment === '..') {
      if (!parts.length) return null
      parts.pop()
    } else if (segment && segment !== '.') parts.push(segment)
  }
  return parts.join('/') || null
}
