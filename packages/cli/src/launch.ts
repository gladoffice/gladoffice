// SPDX-License-Identifier: Apache-2.0
import { join, sep } from 'node:path'
import { packageRoot } from './resources'

/** How an MCP client starts `gladoffice mcp` (clients spawn without a shell). */
export interface McpLaunch {
  command: string
  args: string[]
  env?: Record<string, string>
}

/** The `bin/gladoffice` script of this installation. */
export function launcherPath(): string {
  return join(packageRoot(), 'bin', 'gladoffice')
}

/**
 * The entry `mcp install` writes. A copy that runs from the npx cache is
 * temporary, so the entry starts `npx -y gladoffice` instead; any other copy is
 * started by its absolute launcher (through `node` on Windows, which cannot
 * execute a script with a shebang). `npx` is a `.cmd` shim on Windows, which a
 * client without a shell can only start through `cmd /c`.
 */
export function mcpLaunchFor(launcher: string, platform: NodeJS.Platform): McpLaunch {
  if (launcher.includes(`${sep}_npx${sep}`) || launcher.includes('/_npx/')) {
    return platform === 'win32'
      ? { command: 'cmd', args: ['/c', 'npx', '-y', 'gladoffice', 'mcp'] }
      : { command: 'npx', args: ['-y', 'gladoffice', 'mcp'] }
  }
  if (platform === 'win32') return { command: 'node', args: [launcher, 'mcp'] }
  return { command: launcher, args: ['mcp'] }
}
