// SPDX-License-Identifier: Apache-2.0
// The font notice is shown once per file (docs/spec/fonts.md, Font substitution notice):
// a dismissal is kept by the file's id with the set of fonts it substituted. Loaded with
// the notice, never in the first-open bundle.
import { platform, type Platform } from '@gladoffice/platform'

type Settings = Pick<Platform['settings'], 'get' | 'set'>

const KEY = 'shell.fontNotices'
/** dismissals kept; the oldest go first */
const KEEP = 200

/** file id → the substitutions dismissed for it, oldest first */
async function read(settings: Settings): Promise<Record<string, string>> {
  try {
    const value = await settings.get<unknown>(KEY, {})
    return value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, string>)
      : {}
  } catch {
    return {}
  }
}

/** Whether the notice for these substitutions was dismissed for this file. */
export async function fontNoticeDismissed(
  id: string | undefined,
  key: string,
  settings: Settings = platform.settings,
): Promise<boolean> {
  if (!id) return false
  return (await read(settings))[id] === key
}

/** Remember the dismissal; a store that fails only means the notice shows again. */
export async function dismissFontNotice(
  id: string | undefined,
  key: string,
  settings: Settings = platform.settings,
): Promise<void> {
  if (!id) return
  const kept = Object.entries(await read(settings)).filter(([file]) => file !== id)
  const next = Object.fromEntries([...kept, [id, key]].slice(-KEEP))
  try {
    await settings.set(KEY, next)
  } catch {
    // the notice shows again next time
  }
}
