// SPDX-License-Identifier: Apache-2.0
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { EditorKind } from '@gladoffice/platform'
import { kindRegistry } from '../src/shell-registry'

const root = join(import.meta.dirname, '../../..')
const read = (path: string) => readFileSync(join(root, path), 'utf8')

/** where each kind that edits runs the contract of the gate (docs/spec/agent-rpc.md, Places) */
const CONTRACT: Partial<Record<EditorKind, string>> = {
  docs: 'apps/docs/tests/agent-gate.test.ts',
  sheets: 'apps/sheets/tests/agent-gate.test.ts',
  slides: 'packages/artboard/src/agent/agent-gate.test.ts',
  design: 'packages/artboard/src/agent/agent-gate.test.ts',
  pdf: 'apps/pdf/tests/app/pdf-agent-gate.test.ts',
  code: 'apps/code/tests/agent-gate.test.ts',
  music: 'apps/music/tests/agent-gate.test.ts',
  image: 'packages/image-editor/tests/agent-gate.test.ts',
  svg: 'apps/svg/src/agent/agent-gate.test.ts',
  audio: 'apps/audio/tests/agent-gate.test.ts',
  scene3d: 'packages/scene3d-core/tests/agent-gate.test.ts',
  subtitles: 'apps/subtitles/tests/agent-gate.test.ts',
}

describe("the gate of the AI's edits in every editor", () => {
  it.each(Object.entries(kindRegistry))('%s runs its contract, or only reads', (kind, entry) => {
    const contract = CONTRACT[kind as EditorKind]
    if ('viewer' in entry && entry.viewer) return expect(contract).toBeUndefined()
    expect(contract, 'a new editor runs agentGateContract on its own surface').toBeDefined()
    expect(read(contract!)).toContain('agentGateContract(')
  })

  it('every surface made in the product has its contract', () => {
    const made = ['apps', 'packages']
      .flatMap((group) => readdirSync(join(root, group)).map((name) => `${group}/${name}`))
      .filter((workspace) => existsSync(join(root, workspace, 'src')))
      .filter((workspace) =>
        readdirSync(join(root, workspace, 'src'), { recursive: true, encoding: 'utf8' })
          .filter((file) => /\.ts$/.test(file) && !/\.test\.ts$/.test(file))
          .some((file) =>
            /(return|=) createAgentSurface</.test(read(join(workspace, 'src', file))),
          ),
      )
    const covered = new Set(
      Object.values(CONTRACT).map((path) => path.split('/').slice(0, 2).join('/')),
    )
    // the viewers' tools only read (packages/viewer-kit/tests/agent.test.ts)
    expect(made.filter((workspace) => !covered.has(workspace))).toEqual(['packages/viewer-kit'])
  })
})
