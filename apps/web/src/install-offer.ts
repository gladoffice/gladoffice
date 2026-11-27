// SPDX-License-Identifier: Apache-2.0
// The Install dialog's comparison (docs/spec/shell.md, Install): the desktop downloads,
// the table's columns and rows, the sizes from the build's offline plan and the full web
// app's download. Pure, so the dialog and the tests share it.
import type { System } from './install'

export type DesktopSystem = 'linux' | 'windows' | 'macos'

/**
 * The desktop app's downloads: GitHub's latest release, under names without a version
 * so "latest" always resolves. The desktop release uploads its bundles under exactly
 * these names. macOS comes in Beta.
 */
export const DESKTOP_DOWNLOADS = {
  base: 'https://github.com/gladoffice/gladoffice/releases/latest/download/',
  linux: [
    { format: 'AppImage', asset: 'GladOffice-linux-x86_64.AppImage' },
    { format: '.deb', asset: 'GladOffice-linux-amd64.deb' },
  ],
  windows: [{ format: '.exe', asset: 'GladOffice-windows-x64-setup.exe' }],
  macos: [],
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
export function desktopLinks(system: DesktopSystem): { format: string; href: string }[] {
  return DESKTOP_DOWNLOADS[system].map(({ format, asset }) => ({
    format,
    href: DESKTOP_DOWNLOADS.base + asset,
  }))
}

export type Column = 'desktop' | 'full' | 'light' | 'phone'

/** The table's columns, in order; the phone app's stays hidden until it ships. */
export const COLUMNS: readonly { id: Column; shown: boolean }[] = [
  { id: 'desktop', shown: true },
  { id: 'full', shown: true },
  { id: 'light', shown: true },
  { id: 'phone', shown: false },
]

export const shownColumns = (): Column[] => COLUMNS.filter(({ shown }) => shown).map(({ id }) => id)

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

export type OfflineMode = 'full' | 'light'
export const OFFLINE_MODE_KEY = 'gladoffice.shell.offlineMode'

/** The stored choice; light without one or with blocked storage. */
export function readOfflineMode(storage: Pick<Storage, 'getItem'> | undefined): OfflineMode {
  try {
    return storage?.getItem(OFFLINE_MODE_KEY) === 'full' ? 'full' : 'light'
  } catch {
    return 'light'
  }
}

export function writeOfflineMode(storage: Pick<Storage, 'setItem'> | undefined, mode: OfflineMode) {
  try {
    storage?.setItem(OFFLINE_MODE_KEY, mode)
  } catch {
    // blocked storage: the choice lasts for this page only
  }
}
