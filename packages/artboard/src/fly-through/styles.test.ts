// SPDX-License-Identifier: Apache-2.0
// The styles that fit each fly-through kind (docs/spec/fly-through.md, 6.1).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { designOpCatalogBody } from '../agent/design-ops'
import { dropFlyThroughOps, registerFlyThroughOps } from '../agent/fly-through-ops'
import type { FlyThroughKind } from '../types-fly-through'
import { FLY_THROUGH_KIND_NAMES } from './names'
import { FLY_THROUGH_STYLES } from './styles'

const packages = join(import.meta.dirname, '..', '..', '..')
const ids = (path: string): Set<string> =>
  new Set(
    (JSON.parse(readFileSync(join(packages, path), 'utf8')) as { id: string }[]).map((s) => s.id),
  )

beforeAll(() => registerFlyThroughOps())
afterAll(() => dropFlyThroughOps())

describe('fly-through styles', () => {
  it('each fly-through kind lists styles that exist, the setFlyThrough description shows them and the spec table matches', () => {
    const catalogue = ids('stylepick/data/styles.json')
    const vocabulary = ids('templates/styles/styles.json')
    for (const [kind, styles] of Object.entries(FLY_THROUGH_STYLES)) {
      expect(styles.length, kind).toBeGreaterThanOrEqual(3)
      expect(styles.length, kind).toBeLessThanOrEqual(6)
      expect(new Set(styles).size, `${kind} has no duplicate`).toBe(styles.length)
      for (const id of styles) {
        expect(catalogue.has(id), `${kind}: ${id} is in the style catalogue`).toBe(true)
        expect(vocabulary.has(id), `${kind}: ${id} is a template style`).toBe(true)
      }
    }

    // the setFlyThrough op's description is what `guide design fly-through`, the MCP guide and the in-app agent read
    const note = designOpCatalogBody().ops.find((e) => e.op === 'setFlyThrough')?.note ?? ''
    for (const kind of Object.keys(FLY_THROUGH_KIND_NAMES))
      expect(note, kind).toContain(
        `${kind}: ${FLY_THROUGH_STYLES[kind as FlyThroughKind].join(', ')}`,
      )

    // the table under "6.1 Recommended styles": | `kind` | `a`, `b` | why |
    const spec = readFileSync(join(packages, '..', 'docs/spec/fly-through.md'), 'utf8')
    const section = spec.split('### 6.1 Recommended styles')[1]!.split('\n## ')[0]!
    const table = Object.fromEntries(
      [...section.matchAll(/^\| `(\w+)` +\| (.+?) +\| .+ \|$/gm)].map(([, kind, styles]) => [
        kind,
        [...styles!.matchAll(/`([^`]+)`/g)].map((m) => m[1]),
      ]),
    )
    expect(table).toEqual(
      Object.fromEntries(Object.entries(FLY_THROUGH_STYLES).map(([k, v]) => [k, [...v]])),
    )
  })
})
