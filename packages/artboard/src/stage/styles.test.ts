// SPDX-License-Identifier: Apache-2.0
// The styles that fit each stage kind (docs/spec/slides-stage.md, 6.1).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { designOpCatalogBody } from '../agent/design-ops'
import { dropStageOps, registerStageOps } from '../agent/stage-ops'
import type { StageKind } from '../types-stage'
import { STAGE_KIND_NAMES } from './names'
import { STAGE_STYLES } from './styles'

const packages = join(import.meta.dirname, '..', '..', '..')
const ids = (path: string): Set<string> =>
  new Set(
    (JSON.parse(readFileSync(join(packages, path), 'utf8')) as { id: string }[]).map((s) => s.id),
  )

beforeAll(() => registerStageOps())
afterAll(() => dropStageOps())

describe('stage styles', () => {
  it('each stage kind lists styles that exist, the setStage description shows them and the spec table matches', () => {
    const catalogue = ids('stylepick/data/styles.json')
    const vocabulary = ids('templates/styles/styles.json')
    for (const [kind, styles] of Object.entries(STAGE_STYLES)) {
      expect(styles.length, kind).toBeGreaterThanOrEqual(3)
      expect(styles.length, kind).toBeLessThanOrEqual(6)
      expect(new Set(styles).size, `${kind} has no duplicate`).toBe(styles.length)
      for (const id of styles) {
        expect(catalogue.has(id), `${kind}: ${id} is in the style catalogue`).toBe(true)
        expect(vocabulary.has(id), `${kind}: ${id} is a template style`).toBe(true)
      }
    }

    // the setStage op's description is what `guide design stage`, the MCP guide and the in-app agent read
    const note = designOpCatalogBody().ops.find((e) => e.op === 'setStage')?.note ?? ''
    for (const kind of Object.keys(STAGE_KIND_NAMES))
      expect(note, kind).toContain(`${kind}: ${STAGE_STYLES[kind as StageKind].join(', ')}`)

    // the table under "6.1 Recommended styles": | `kind` | `a`, `b` | why |
    const spec = readFileSync(join(packages, '..', 'docs/spec/slides-stage.md'), 'utf8')
    const section = spec.split('### 6.1 Recommended styles')[1]!.split('\n## ')[0]!
    const table = Object.fromEntries(
      [...section.matchAll(/^\| `(\w+)` +\| (.+?) +\| .+ \|$/gm)].map(([, kind, styles]) => [
        kind,
        [...styles!.matchAll(/`([^`]+)`/g)].map((m) => m[1]),
      ]),
    )
    expect(table).toEqual(
      Object.fromEntries(Object.entries(STAGE_STYLES).map(([k, v]) => [k, [...v]])),
    )
  })
})
