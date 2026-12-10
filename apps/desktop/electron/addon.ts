// SPDX-License-Identifier: Apache-2.0
// The Rust addon (gladoffice-desktop-node; docs/spec/desktop-electron.md, Rust layout): where
// it is and the main process's own steps it offers beside the commands.
import { join } from 'node:path'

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

export interface Addon {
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
  [command: string]: unknown
}

const LIBRARY: Record<string, string> = {
  linux: 'libgladoffice_desktop_node.so',
  darwin: 'libgladoffice_desktop_node.dylib',
  win32: 'gladoffice_desktop_node.dll',
}
const ENGINE = process.platform === 'win32' ? 'gladoffice-engine.exe' : 'gladoffice-engine'

/** The addon and the engine binary: beside the packaged app, or cargo's debug build. */
export function nativeFiles(packaged: boolean, resources: string, desktop: string) {
  if (packaged)
    return {
      addon: join(resources, 'gladoffice-desktop-node.node'),
      engine: join(resources, ENGINE),
    }
  const target = process.env.CARGO_TARGET_DIR ?? join(desktop, 'native', 'target')
  return {
    addon: process.env.GLADOFFICE_ADDON ?? join(target, 'debug', LIBRARY[process.platform] ?? ''),
    engine: join(target, 'debug', ENGINE),
  }
}

export function loadAddon(file: string): Addon {
  const module = { exports: {} }
  // dlopen, as require() takes only a `.node` name and the bundle has no require of its own
  process.dlopen(module, file)
  return module.exports as Addon
}
