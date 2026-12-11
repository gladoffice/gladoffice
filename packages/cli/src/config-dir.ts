// SPDX-License-Identifier: Apache-2.0
import { homedir } from 'node:os'
import { join } from 'node:path'

/**
 * gladoffice's own settings folder (the skill ledger lives here):
 * GLADOFFICE_CONFIG_DIR, else the platform's per-user config location.
 */
export function gladofficeConfigDir(env: NodeJS.ProcessEnv): string {
  if (env.GLADOFFICE_CONFIG_DIR) return env.GLADOFFICE_CONFIG_DIR
  // the home comes from the env we were given, so an in-process caller with a
  // substituted HOME never lands in the real user directories
  const home = env.HOME || homedir()
  const base =
    process.platform === 'darwin'
      ? join(home, 'Library', 'Application Support')
      : process.platform === 'win32'
        ? env.APPDATA || join(home, 'AppData', 'Roaming')
        : env.XDG_CONFIG_HOME || join(home, '.config')
  return join(base, 'gladoffice')
}

/** Downloaded data that can be fetched again (OCR language files): GLADOFFICE_CACHE_DIR, else the platform's per-user cache. */
export function gladofficeCacheDir(env: NodeJS.ProcessEnv): string {
  if (env.GLADOFFICE_CACHE_DIR) return env.GLADOFFICE_CACHE_DIR
  const home = env.HOME || homedir()
  if (process.platform === 'darwin') return join(home, 'Library', 'Caches', 'gladoffice')
  if (process.platform === 'win32')
    return join(env.LOCALAPPDATA || join(home, 'AppData', 'Local'), 'gladoffice', 'Cache')
  return join(env.XDG_CACHE_HOME || join(home, '.cache'), 'gladoffice')
}
