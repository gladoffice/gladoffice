// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: reuse the framework-free local-font query cache.
import { useCallback, useState } from 'react'
import { cachedSystemFontFamilies, loadSystemFontFamilies } from './system-font-cache'

/// Empty until load() runs — call it from the picker's open click so the
/// Local Font Access API sees user activation; cached for the page lifetime,
/// and on failure the pickers just keep the built-in list. Returns every
/// family: the pickers dedupe the candidate names where the two sections
/// merge (docs keeps every candidate visible, so it never partitions).
export function useSystemFontFamilies(): {
  readonly families: readonly string[]
  readonly load: () => void
} {
  const [families, setFamilies] = useState<readonly string[]>(cachedSystemFontFamilies())
  const load = useCallback(() => {
    void loadSystemFontFamilies().then(setFamilies)
  }, [])
  return { families, load }
}
