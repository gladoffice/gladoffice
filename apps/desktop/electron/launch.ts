// SPDX-License-Identifier: Apache-2.0
// What a launch's command line may do (docs/spec/desktop-electron.md, IPC calls, Launches):
// name files to open, nothing else.

/**
 * The arguments as a packaged app gets them: a development run (`electron main.cjs …`) has
 * the script after Electron's own path, which would open as a file. The addon skips the
 * program's own name and every switch.
 */
export function launchArgv(argv: readonly string[], developmentRun: boolean): string[] {
  if (!developmentRun) return [...argv]
  const script = argv.findIndex((arg, at) => at > 0 && !arg.startsWith('-'))
  return script < 0 ? [...argv] : argv.filter((_, at) => at !== script)
}

const DEBUGGING = /^--(remote-debugging-|inspect|js-flags)/

/** A switch that would hand the app's code to whoever started it. */
export function debuggingSwitch(argv: readonly string[]): string | undefined {
  return argv.find((arg) => DEBUGGING.test(arg))
}
