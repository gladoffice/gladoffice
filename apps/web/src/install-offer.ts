// SPDX-License-Identifier: Apache-2.0
// The Install dialog's comparison (docs/spec/shell.md, Install): the desktop downloads,
// the table's columns and rows, the sizes from the build's offline plan and the full web
// app's download. Pure, so the dialog and the tests share it.
import type { System } from './install'
import releases from './desktop-releases.json'

export type DesktopSystem = 'linux' | 'windows' | 'macos'

/** The release tag that carries each system's packages; null until that system has shipped. */
export type DesktopReleases = Record<DesktopSystem, string | null>

/**
 * Committed after each desktop release (docs/RELEASE.md, step 7): the web app goes live
 * before the desktop app and must not ask GitHub what exists (AGENTS.md, No third-party
 * requests at runtime).
 */
export const DESKTOP_RELEASES: DesktopReleases = {
  linux: releases.linux,
  windows: releases.windows,
  macos: releases.macos,
}

/**
 * The desktop app's downloads, from the release that shipped each system, under names
 * without a version; the desktop release uploads its packages under exactly these names.
 * A link to that release, not to GitHub's latest, keeps working when a later release
 * leaves a system out.
 */
export const DESKTOP_DOWNLOADS = {
  base: 'https://github.com/gladoffice/gladoffice/releases/download/',
  linux: [
    { format: '.deb', asset: 'GladOffice-linux-amd64.deb' },
    { format: 'AppImage', asset: 'GladOffice-linux-x86_64.AppImage' },
  ],
  windows: [{ format: '.exe', asset: 'GladOffice-windows-x64-setup.exe' }],
  macos: [{ format: '.dmg', asset: 'GladOffice-macos-arm64.dmg' }],
} as const satisfies { base: string } & Record<
  DesktopSystem,
  readonly { format: string; asset: string }[]
>

const DESKTOP_ORDER: readonly DesktopSystem[] = ['linux', 'windows', 'macos']

/** The desktop systems, the visitor's own first; any other system keeps the default order. */
export function desktopOrder(system: System): DesktopSystem[] {
  const own = DESKTOP_ORDER.find((desktop) => desktop === system)
  return own ? [own, ...DESKTOP_ORDER.filter((desktop) => desktop !== own)] : [...DESKTOP_ORDER]
}

/** One system's download links; none where the app has not shipped yet. */
export function desktopLinks(
  system: DesktopSystem,
  shipped: DesktopReleases = DESKTOP_RELEASES,
): { format: string; href: string }[] {
  const tag = shipped[system]
  if (!tag) return []
  return DESKTOP_DOWNLOADS[system].map(({ format, asset }) => ({
    format,
    href: `${DESKTOP_DOWNLOADS.base}${tag}/${asset}`,
  }))
}

/** The systems the dialog offers: those that have shipped, the visitor's own first. */
export function desktopSystems(
  system: System,
  shipped: DesktopReleases = DESKTOP_RELEASES,
): DesktopSystem[] {
  return desktopOrder(system).filter((desktop) => desktopLinks(desktop, shipped).length > 0)
}

export type Column = 'desktop' | 'full' | 'light' | 'phone'

/** The table's columns, in order; the phone app's stays hidden until it ships. */
export const COLUMNS: readonly { id: Column; shown: boolean }[] = [
  { id: 'desktop', shown: true },
  { id: 'full', shown: true },
  { id: 'light', shown: true },
  { id: 'phone', shown: false },
]

/** The shown columns; the desktop app's only once a system has shipped. */
export const shownColumns = (shipped: DesktopReleases = DESKTOP_RELEASES): Column[] =>
  COLUMNS.filter(
    ({ id, shown }) => shown && (id !== 'desktop' || desktopSystems('other', shipped).length > 0),
  ).map(({ id }) => id)

/** ✓ works offline after install; ○ downloads on first use, then works offline */
type Mark = 'offline' | 'onUse'
type FeatureRow = 'editors' | 'oldFormats' | 'ocr' | 'cutout' | 'libraries'

const all = (mark: Mark): Record<Column, Mark> => ({
  desktop: mark,
  full: mark,
  light: mark,
  phone: mark,
})

/** The feature rows; AI, which needs the internet everywhere, is a row of its own. */
export const FEATURE_ROWS: readonly { id: FeatureRow; marks: Record<Column, Mark> }[] = [
  // the music editor's instrument sounds are synthesised in code: part of the editors
  { id: 'editors', marks: all('offline') },
  { id: 'oldFormats', marks: { ...all('offline'), light: 'onUse' } },
  { id: 'ocr', marks: { ...all('offline'), light: 'onUse' } },
  { id: 'cutout', marks: { ...all('offline'), light: 'onUse' } },
  // fonts, templates, the image library and the music library (about 120 MB of pieces)
  { id: 'libraries', marks: all('onUse') },
]

const MB = 1024 * 1024

/** A size for "about … MB": to the megabyte under 10, to 5 under 100, to 10 above. */
export function roundedMegabytes(bytes: number): number {
  const megabytes = bytes / MB
  const step = megabytes < 10 ? 1 : megabytes < 100 ? 5 : 10
  return Math.max(1, Math.round(megabytes / step) * step)
}

/** `offline-plan.json`, written by the build (apps/web/config/offline-plan.ts). */
export interface OfflinePlan {
  /** the shell's precached files and every editor's files */
  light: number
  /** what the full web app adds: the converter, OCR and Remove Background */
  files: { path: string; bytes: number }[]
}

export function planSizes(plan: OfflinePlan): { light: number; full: number } {
  return { light: plan.light, full: plan.files.reduce((sum, file) => sum + file.bytes, plan.light) }
}

/** What the full download still has to fetch; the files already held count as done. */
export function fullDownload(
  plan: OfflinePlan,
  held: (path: string) => boolean,
): { files: OfflinePlan['files']; total: number; done: number } {
  let total = 0
  let done = 0
  const files: OfflinePlan['files'] = []
  for (const file of plan.files) {
    total += file.bytes
    if (held(file.path)) done += file.bytes
    else files.push(file)
  }
  return { files, total, done }
}

/** On a metered connection the full download waits for the reader's confirmation. */
export function needsMeteredConfirm({
  metered,
  confirmed,
}: {
  metered: boolean
  confirmed: boolean
}): boolean {
  return metered && !confirmed
}

export {
  OFFLINE_MODE_KEY,
  readOfflineMode,
  writeOfflineMode,
  type OfflineMode,
} from './offline-pref'
