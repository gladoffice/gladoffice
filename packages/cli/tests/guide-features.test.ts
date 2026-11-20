// SPDX-License-Identifier: Apache-2.0
// The guide follows the build's feature switches, as the MCP server does (docs/spec/scene3d.md,
// Feature switch). Vitest runs with the defaults: 3D off, SVG on.
import { describe, expect, it } from 'vitest'
import { guideCommand } from '../src/commands/guide'
import { run } from './helpers'

describe('guide and the feature switches', () => {
  it('the CLI guide hides 3d while the 3D switch is off', async () => {
    expect(guideCommand.usage).not.toMatch(/\|3d\|/)
    // `guide` alone lists every domain of this build (agent-editors.md, Guide completeness)
    const none = await run(['guide'])
    expect(none.code).toBe(0)
    expect(none.stdout).not.toMatch(/\b3d\b/)
    expect(none.stdout).toContain('svg')
    const unknown = await run(['guide', 'nope'])
    expect(unknown.code).not.toBe(0)
    expect(unknown.stderr).not.toMatch(/\b3d\b/)
    expect(unknown.stderr).toContain('svg')
    const refused = await run(['guide', '3d'])
    expect(refused.code).not.toBe(0)
    const all = await run(['guide', '--fingerprint', '--json'])
    expect(Object.keys(all.json().detail.fingerprints)).not.toContain('3d')
    expect(Object.keys(all.json().detail.fingerprints)).toContain('svg')
  }, 120_000)
})
