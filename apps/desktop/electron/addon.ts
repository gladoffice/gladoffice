// SPDX-License-Identifier: Apache-2.0
// The Rust addon (gladoffice-desktop-node; docs/spec/desktop-electron.md, Rust layout): where
// it is and the main process's own steps it offers beside the commands.
import { join } from 'node:path'
import { ADDON, PACKED_ADDON, engineName } from './layout'
import type { Status, UpdatesAddon } from './updates'

export interface Folders {
  config: string
  data: string
  cache: string
  documents?: string | null
  home?: string | null
  resources: string[]
  web?: string | null
  engine?: string | null
}

export interface Confirmation {
  title: string
  message: string
  allow: string
  cancel: string
}

export interface Opened {
  path: string
  folder: boolean
}

export interface Addon extends UpdatesAddon {
  start(
    folders: Folders,
    version: string,
    packageKind: string,
    webCache: string | null,
    emit: (event: { event: string; payload: unknown }) => void,
    confirm: (text: Confirmation) => Promise<boolean>,
  ): void
  pageLoading(): void
  shutdown(): void
  /** files to send the page now, or null when they wait for `get_launch_files` */
  launchArgs(argv: string[], cwd: string): Opened[] | null
  launchFiles(paths: string[]): Opened[] | null
  fileDropped(path: string): void
  dialogStart(currentPath: string | null, suggestedName: string | null): string | null
  plainName(name: string): string | null
  folderDialogStart(currentPath: string): string | null
  filesPicked(paths: string[]): void
  folderPicked(path: string): void
  clear_app_data(): Promise<void>
  updates_get(): { status: Status }
  updatesDownloadUrl(version?: string | null): string
  [command: string]: unknown
}

const ENGINE = engineName(process.platform)

/**
 * The addon and the engine binary: where the package put them (layout.ts), or this checkout's
 * copies (`electron:addon`), never a shared cargo target's, which another branch may have built.
 */
export function nativeFiles(packaged: boolean, resources: string, desktop: string) {
  if (packaged) return { addon: join(resources, ...PACKED_ADDON), engine: join(resources, ENGINE) }
  const folder = join(desktop, 'electron', 'out')
  return {
    addon: process.env.GLADOFFICE_ADDON || join(folder, ADDON),
    engine: join(folder, ENGINE),
  }
}

/** The main process's own steps, which it calls outside the gate's checks. */
const STEPS = [
  'start',
  'pageLoading',
  'shutdown',
  'launchArgs',
  'launchFiles',
  'fileDropped',
  'dialogStart',
  'plainName',
  'folderDialogStart',
  'filesPicked',
  'folderPicked',
  'updatesDue',
  'updatesSystemManaged',
  'updatesFound',
  'updatesStatus',
  'updatesVerify',
  'updatesDownloadUrl',
] as const

export function missingSteps(exports: Record<string, unknown>): string[] {
  return STEPS.filter((name) => typeof exports[name] !== 'function')
}

export function loadAddon(file: string): Addon {
  const module = { exports: {} as Record<string, unknown> }
  // dlopen, as require() takes only a `.node` name and the bundle has no require of its own
  process.dlopen(module, file)
  // an addon from another build fails here, at start, and not as a crash on first use
  const missing = missingSteps(module.exports)
  if (missing.length)
    throw new Error(
      `The desktop addon ${file} is from another build: it lacks ${missing.join(', ')}. ` +
        'Run `bun run --filter @gladoffice/desktop electron:addon`.',
    )
  return module.exports as Addon
}
