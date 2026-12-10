// SPDX-License-Identifier: Apache-2.0
// The window's size, place, maximised and full screen across starts (docs/spec/desktop-electron.md,
// IPC calls, Window state); never its decorations.
import { readFileSync, writeFileSync } from 'node:fs'

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface WindowState {
  x?: number
  y?: number
  width: number
  height: number
  maximized: boolean
  fullScreen: boolean
}

export const DEFAULT_STATE: WindowState = {
  width: 1280,
  height: 820,
  maximized: false,
  fullScreen: false,
}
const MIN = { width: 720, height: 480 }
const MAX_SIDE = 100_000

const side = (value: unknown, min: number) =>
  Number.isSafeInteger(value) && (value as number) >= min && (value as number) <= MAX_SIDE
const coordinate = (value: unknown) =>
  Number.isSafeInteger(value) && Math.abs(value as number) <= MAX_SIDE

export function readWindowState(file: string): WindowState {
  let saved: Partial<Record<keyof WindowState, unknown>>
  try {
    saved = JSON.parse(readFileSync(file, 'utf8')) as typeof saved
  } catch {
    return DEFAULT_STATE
  }
  if (!saved || !side(saved.width, MIN.width) || !side(saved.height, MIN.height))
    return DEFAULT_STATE
  const placed = coordinate(saved.x) && coordinate(saved.y)
  return {
    ...(placed ? { x: saved.x as number, y: saved.y as number } : {}),
    width: saved.width as number,
    height: saved.height as number,
    maximized: saved.maximized === true,
    fullScreen: saved.fullScreen === true,
  }
}

export function writeWindowState(file: string, state: WindowState): void {
  try {
    writeFileSync(file, JSON.stringify(state))
  } catch {
    // a window that cannot remember its place still closes
  }
}

const TOP_STRIP = { width: 100, height: 40 }

/**
 * The saved place only when the window's top strip, where it is dragged from, lies on a
 * display's work area: a display unplugged since would leave it out of reach.
 */
export function placeOn(state: WindowState, workAreas: Rect[]): Partial<Rect> {
  const size = { width: state.width, height: state.height }
  if (state.x === undefined || state.y === undefined) return size
  const { x, y } = state
  const reachable = workAreas.some((area) => {
    const width = Math.min(x + state.width, area.x + area.width) - Math.max(x, area.x)
    const height = Math.min(y + TOP_STRIP.height, area.y + area.height) - Math.max(y, area.y)
    return width >= TOP_STRIP.width && height >= TOP_STRIP.height
  })
  return reachable ? { ...size, x, y } : size
}
