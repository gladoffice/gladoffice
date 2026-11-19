// SPDX-License-Identifier: Apache-2.0
import { join, sep } from 'node:path'
import { VERSION } from './cli'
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
 * The package an npx entry runs (docs/spec/agent-connector.md#setup): a stable version's
 * major (`gladoffice@1`), so updates within it come and a breaking one does not; a
 * prerelease its own version, as a range of a major leaves prereleases out (`gladoffice@1`
 * finds no 1.0.0-alpha.N) and a prerelease may break the next.
 */
export function npxPackage(version: string = VERSION): string {
  const m = /^(\d+)\.\d+\.\d+(-.+?)?(-dev)?$/.exec(version)
  if (!m) return 'gladoffice'
  return m[2] ? `gladoffice@${version.replace(/-dev$/, '')}` : `gladoffice@${m[1]}`
}

/**
 * The entry `mcp install` writes. A copy that runs from the npx cache is
 * temporary, so the entry starts `npx -y gladoffice@<major>` instead (npxPackage); any
 * other copy is started by its absolute launcher (through `node` on Windows, which cannot
 * execute a script with a shebang). `npx` is a `.cmd` shim on Windows, which a
 * client without a shell can only start through `cmd /c`.
 */
export function mcpLaunchFor(
  launcher: string,
  platform: NodeJS.Platform,
  version: string = VERSION,
): McpLaunch {
  if (launcher.includes(`${sep}_npx${sep}`) || launcher.includes('/_npx/')) {
    const spec = npxPackage(version)
    return platform === 'win32'
      ? { command: 'cmd', args: ['/c', 'npx', '-y', spec, 'mcp'] }
      : { command: 'npx', args: ['-y', spec, 'mcp'] }
  }
  if (platform === 'win32') return { command: 'node', args: [launcher, 'mcp'] }
  return { command: launcher, args: ['mcp'] }
}
