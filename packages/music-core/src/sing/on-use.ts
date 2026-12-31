// SPDX-License-Identifier: Apache-2.0
/**
 * The robot singer's code (about 12 KB) loads with the first score that has a singer, before it is
 * rendered, as its dictionaries do: Music's first open does not carry it (quality.md, First-open
 * time). The preset table imports this module, so it imports nothing at once itself.
 */
type Singing = typeof import('./singing')
let code: Singing | undefined

/** For Node's tools, which load everything at once (data-disk.ts). */
export const registerSinging = (singing: Singing) => {
  code = singing
}

export async function loadSinging(): Promise<void> {
  code ??= await import('./singing')
}

export function singing(): Singing {
  if (!code) throw new Error('the singer is not loaded: await loadDataFor(doc) before rendering')
  return code
}
