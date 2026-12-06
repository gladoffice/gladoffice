// SPDX-License-Identifier: Apache-2.0
// A preference in this origin's localStorage, where blocked or missing storage (a worker, Node)
// is no error: a read gives unset, a write or removal lasts for this visit only.

/** A stored preference; blocked or missing storage reads as unset. */
export function readLocalPref(key: string): string | null {
  try {
    return globalThis.localStorage?.getItem(key) ?? null
  } catch {
    return null
  }
}

/** Stores a preference; without storage it lasts for this session only. */
export function writeLocalPref(key: string, value: string): void {
  try {
    globalThis.localStorage?.setItem(key, value)
  } catch {
    /* blocked storage */
  }
}

/** Removes a preference (back to its default); without storage nothing changes. */
export function removeLocalPref(key: string): void {
  try {
    globalThis.localStorage?.removeItem(key)
  } catch {
    /* blocked storage */
  }
}

/** where the app keeps the viewer's Motion setting (docs/spec/motion.md, 1.5) */
export const MOTION_KEY = 'gladoffice.ui.motion'

/** the stored Motion setting, or null when the system decides (none, unknown or blocked) */
export function storedMotion(): 'full' | 'reduced' | 'off' | null {
  const set = readLocalPref(MOTION_KEY)
  return set === 'full' || set === 'reduced' || set === 'off' ? set : null
}

/** how much motion plays: everything, reduced (short fades), or none (final states) */
export type MotionLevel = 'full' | 'reduced' | 'off'

/**
 * The motion level here: the app's Motion setting (`full`, `reduced`, `off`), else the
 * system's `prefers-reduced-motion`.
 */
export function motionLevel(): MotionLevel {
  const set = storedMotion()
  if (set) return set
  if (typeof matchMedia !== 'function') return 'full'
  return matchMedia('(prefers-reduced-motion: reduce)').matches ? 'reduced' : 'full'
}

/** the Motion choice made in this page, if any (markMotionLevel) */
let chosenMotion: MotionLevel | null = null

/**
 * Marks the page with its motion level, `<html data-motion>`, for the CSS that plays only at
 * full motion (packages/ui/src/icon-motion.css; docs/spec/shell.md, Icon hover motion).
 */
export function markMotionLevel(choice?: MotionLevel | null): void {
  // a choice (null: follow the system) lasts for the visit even where storage refused it
  if (choice !== undefined) chosenMotion = choice
  const root = globalThis.document?.documentElement
  if (root) root.dataset.motion = chosenMotion ?? motionLevel()
}

/**
 * Marks the motion level now and again whenever it changes: the system's preference, or the
 * Motion setting in another page of this origin.
 */
export function followMotionLevel(): void {
  markMotionLevel()
  if (typeof matchMedia === 'function')
    matchMedia('(prefers-reduced-motion: reduce)').addEventListener?.('change', () =>
      markMotionLevel(),
    )
  globalThis.addEventListener?.('storage', (event: StorageEvent) => {
    if (event.key === MOTION_KEY || event.key === null) markMotionLevel(storedMotion())
  })
}
