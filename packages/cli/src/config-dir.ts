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
