// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: browser adaptation and branding.
import { BUILTIN_FONT_FAMILIES, partitionFontFamilies } from '@gladoffice/ui'

/** Suite-wide font dropdown candidates, kept under the historical sheets-side name. */
export const DEFAULT_FONT_FAMILIES: readonly string[] = BUILTIN_FONT_FAMILIES

let cached: readonly string[] | null = null
let pending: Promise<readonly string[]> | null = null

async function queryFamilies(): Promise<readonly string[]> {
  const query = (window as { queryLocalFonts?: () => Promise<{ readonly family: string }[]> })
    .queryLocalFonts
  if (!query) return []
  try {
    const fonts = await query.call(window)
    const families = new Set<string>()
    for (const font of fonts) if (font.family) families.add(font.family)
    return [...families].sort((a, b) => a.localeCompare(b))
  } catch {
    return []
  }
}

/** The families an earlier load found (empty before the first). */
export function cachedSystemFontFamilies(): readonly string[] {
  return cached ?? []
}

/** Installed families via the Local Font Access API; call from a user gesture. */
export function loadSystemFontFamilies(): Promise<readonly string[]> {
  if (cached) return Promise.resolve(cached)
  pending ??= queryFamilies().then((families) => {
    cached = families
    return families
  })
  return pending
}

/// The echoed value stays listed even when uninstalled (document echo).
export function fontFamilyGroups(
  systemFamilies: readonly string[],
  echoFamily: string | null | undefined,
): { readonly common: readonly string[]; readonly system: readonly string[] } {
  const { builtin, system } = partitionFontFamilies(DEFAULT_FONT_FAMILIES, systemFamilies)
  const known = !echoFamily || builtin.includes(echoFamily) || systemFamilies.includes(echoFamily)
  return {
    common: known ? builtin : [echoFamily, ...builtin],
    system,
  }
}
