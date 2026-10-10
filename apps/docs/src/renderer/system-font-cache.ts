// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: share successful local-font queries and allow gesture retries after failure.
let cached: readonly string[] | null = null
let pending: Promise<readonly string[]> | null = null

async function queryFamilies(): Promise<readonly string[] | null> {
  const query = (window as { queryLocalFonts?: () => Promise<{ readonly family: string }[]> })
    .queryLocalFonts
  if (!query) return []
  try {
    const fonts = await query.call(window)
    const families = new Set<string>()
    for (const font of fonts) if (font.family) families.add(font.family)
    return [...families].sort((a, b) => a.localeCompare(b))
  } catch {
    return null
  }
}

export function loadSystemFontFamilies(): Promise<readonly string[]> {
  if (cached) return Promise.resolve(cached)
  pending ??= queryFamilies().then((families) => {
    pending = null
    if (families !== null) cached = families
    return families ?? []
  })
  return pending
}

export const cachedSystemFontFamilies = (): readonly string[] => cached ?? []
