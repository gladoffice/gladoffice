// SPDX-License-Identifier: Apache-2.0
/**
 * Writing the Settings dialog's choices (docs/spec/shell.md, Settings), loaded with the
 * dialog: each choice applies at once and is stored only when it differs from the default;
 * with blocked storage it lasts for the visit. Home and the top bar read the Home choices
 * from `ui` (lib/ui.svelte.ts), the clicks read theirs from storage (middle-click.ts).
 */
import { ui } from '../lib/ui.svelte'
import { homeLayoutKey } from '../home-layout'
import { MIDDLE_CLICK_KEY } from '../middle-click'

type SettingName = 'middleClickInBrowser' | 'homeHeading' | 'homeDescriptions'

/** each choice's key and the value stored while it is not the default */
const stored: Record<SettingName, [key: string, value: string]> = {
  middleClickInBrowser: [MIDDLE_CLICK_KEY, 'browser'],
  homeHeading: ['gladoffice-home-heading', 'hidden'],
  homeDescriptions: ['gladoffice-home-descriptions', 'hidden'],
}

/** Changes a choice for now and, where storage allows, for later visits. */
export function setSetting(name: SettingName, on: boolean): void {
  if (name !== 'middleClickInBrowser') ui[name] = on
  const [key, value] = stored[name]
  // the middle-click choice is stored when on, the Home choices when off
  const isDefault = name === 'middleClickInBrowser' ? !on : on
  try {
    if (isDefault) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    // blocked storage: the Home choices last for this visit
  }
}

/** The stored Home layout as it is, for Undo (Settings › Home). */
export function storedHomeLayout(): string | null {
  try {
    return localStorage.getItem(homeLayoutKey)
  } catch {
    return null
  }
}

/** Puts back a stored Home layout, none being the default layout of a first visit, and shows it. */
export function putHomeLayout(layout: string | null): void {
  try {
    if (layout === null) localStorage.removeItem(homeLayoutKey)
    else localStorage.setItem(homeLayoutKey, layout)
  } catch {
    // blocked storage: Home keeps the layout of this visit
  }
  ui.homeLayout++
}

/** the player's motion levels, `system` storing nothing (motion/principles.md, 1.5) */
export const MOTION_LEVELS = ['system', 'full', 'reduced', 'off'] as const
export type MotionChoice = (typeof MOTION_LEVELS)[number]
const MOTION_KEY = 'gladoffice-motion'

/** The Motion choice as the player reads it (`motionLevel()` in the artboard package). */
export function readMotion(): MotionChoice {
  try {
    const level = localStorage.getItem(MOTION_KEY)
    return MOTION_LEVELS.find((choice) => choice !== 'system' && choice === level) ?? 'system'
  } catch {
    return 'system'
  }
}

/** Stores a Motion choice; Follow the system removes it. The player reads it each time. */
export function writeMotion(choice: MotionChoice): void {
  try {
    if (choice === 'system') localStorage.removeItem(MOTION_KEY)
    else localStorage.setItem(MOTION_KEY, choice)
  } catch {
    // blocked storage: the system decides
  }
}
