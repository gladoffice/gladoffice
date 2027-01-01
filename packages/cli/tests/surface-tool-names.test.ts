// SPDX-License-Identifier: Apache-2.0
// The command line and MCP name only tools and ops they have (docs/spec/agent-editors.md,
// Guides per surface): the app's edit_chart and restyle_design are no tools there.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { applyOps, businessDeck } from './slides-ops-helpers'
import { run, tempDir } from './helpers'

const T = 60_000

describe('surface tool names', () => {
  it(
    'the slides guide documents setChart and its patch fields, never the app edit_chart tool',
    async () => {
      for (const surface of ['cli', 'mcp']) {
        for (const topic of [[], ['table'], ['insert'], ['setChart']]) {
          const r = await run(['guide', 'slides', ...topic, '--surface', surface])
          expect(r.code, r.stdout).toBe(0)
          expect(r.stdout, `${surface} ${topic.join(' ')}`).not.toMatch(/edit_chart/)
        }
      }
      const table = (await run(['guide', 'slides', 'table'])).stdout
      expect(table).toMatch(/### setChart/)
      for (const field of ['categories', 'series', 'title', 'legendPos', 'dataLabels', 'kind'])
        expect(table).toContain(field)
      // the vocabulary of the slides guide lists it with the ops a CLI agent can call
      expect((await run(['guide', 'slides'])).stdout).toMatch(/- table: .*\bsetChart\b/)
      const catalog = (await run(['guide', 'slides', '--json'])).json().detail
      const group = catalog.groups.find((g: { name: string }) => g.name === 'table')
      expect(group.ops).toContain('setChart')
      expect((await run(['guide', 'slides', 'insert'])).stdout).toMatch(/use `setChart`/)
    },
    T,
  )

  it(
    'a rejected setChart gives its patch usage, not the app edit_chart tool',
    async () => {
      const { file } = businessDeck()
      const r = await applyOps(file, [{ op: 'setChart', target: { slide: 0, el: 'e_2' } }])
      expect(r.code).toBe(1)
      expect(r.stdout).not.toMatch(/edit_chart/)
      expect(r.json.detail.failures[0].usage).toMatch(/^Usage: setChart \{patch:\{/)
    },
    T,
  )

  it(
    'design check fixes name design ops, not the app restyle_design tool',
    async () => {
      const dir = tempDir()
      const file = join(dir, 'poster.glad')
      const made = await run(['design', 'create', '--blank', '1080x1080', '--out', file, '--json'])
      expect(made.code, made.stdout).toBe(0)
      const hues = ['#d62828', '#f77f00', '#fcbf49', '#2a9d8f', '#1d4ed8', '#7b2cbf']
      const ops = hues.map((fill, i) => ({
        op: 'addElement',
        page: 0,
        element: {
          type: 'shape',
          id: `s${i}`,
          x: 60 + i * 160,
          y: 400,
          width: 140,
          height: 140,
          fill,
        },
      }))
      const opsFile = join(dir, 'ops.json')
      writeFileSync(opsFile, JSON.stringify(ops))
      const applied = await run(['design', 'apply', file, '--ops', opsFile, '--json'])
      expect(applied.code, applied.stdout).toBe(0)
      const r = await run(['design', 'check', file, '--json'])
      const colours = r.json().detail.issues.find((i: { code: string }) => i.code === 'colors')
      expect(colours, r.stdout).toBeDefined()
      expect(colours.fix).not.toMatch(/restyle_design/)
      expect(colours.fix).toMatch(/the recolorDesign op/)
    },
    T,
  )
})
