// SPDX-License-Identifier: Apache-2.0
// What a launch's command line may do (docs/spec/desktop-electron.md, IPC calls, Launches):
// name files to open and, for the Windows installer, ask the running app to close.
import { fileURLToPath } from 'node:url'

/**
 * The arguments as a packaged app gets them: a development run (`electron main.cjs …`) has
 * the script after Electron's own path, which would open as a file. The addon skips the
 * program's own name and every switch. The AppImage's desktop file hands over `file:` URIs
 * (`Exec=AppRun %U`).
 */
export function launchArgv(argv: readonly string[], developmentRun: boolean): string[] {
  const paths = argv.map(filePath)
  if (!developmentRun) return paths
  const script = paths.findIndex((arg, at) => at > 0 && !arg.startsWith('-'))
  return script < 0 ? paths : paths.filter((_, at) => at !== script)
}

function filePath(arg: string): string {
  // file:// only: a relative file name may begin with "file:"
  if (!arg.startsWith('file://')) return arg
  try {
    return fileURLToPath(arg)
  } catch {
    return arg
  }
}

const DEBUGGING = /^--(remote-debugging-|inspect|js-flags)/

/** A switch that would hand the app's code to whoever started it. */
export function debuggingSwitch(argv: readonly string[]): string | undefined {
  return argv.find((arg) => DEBUGGING.test(arg))
}

/**
 * The Windows installer's and uninstaller's way to close a running app
 * (windows/file-associations.nsh): the app quits as the user quits it, so it asks about
 * unsaved changes. With no app running such a launch ends at once.
 */
export const asksToClose = (argv: readonly string[]): boolean =>
  argv.includes('--close-for-installer')
