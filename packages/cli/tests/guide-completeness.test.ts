// SPDX-License-Identifier: Apache-2.0
// Guide completeness (docs/spec/agent-editors.md, Guide completeness): every numeric op field of
// every domain's catalogue says its unit and range, and every group shows a working example.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { defaultRegistry } from '../src/cli'
import { loadCatalog } from '../src/commands/guide-run'
import type { GuideDomain } from '../src/op-catalog'
import { catalogOffenders, offenderReport, type Allowlist } from './guide-completeness-rules'
import { env, FIXTURES } from './guide-fixtures'
import { run, tempDir } from './helpers'

// every catalogue, the 3D one included (docs/spec/scene3d.md, Feature switch)
vi.mock('@gladoffice/platform/features', async (orig) => ({
  ...(await orig<object>()),
  FEATURE_3D: true,
  FEATURE_SVG: true,
  FEATURE_VIDEO: true,
}))

const DOMAINS: GuideDomain[] = [
  'slides',
  'docs',
  'sheets',
  'design',
  'text',
  'music',
  '3d',
  'svg',
  'audio',
  'subtitles',
  'image',
  'pdf',
]

const ALLOW = (
  JSON.parse(
    readFileSync(join(import.meta.dirname, 'guide-completeness-allowlist.json'), 'utf8'),
  ) as { fields: Allowlist }
).fields

describe('guide completeness', () => {
  it('every numeric op field documents its unit and range', async () => {
    const offenders = []
    for (const domain of DOMAINS)
      offenders.push(...catalogOffenders(await loadCatalog(domain), ALLOW))
    expect(offenders.length, offenderReport(offenders)).toBe(0)
  }, 120_000)

  it('every group shows an example and every example passes a dry run of its domain apply', async () => {
    const registry = defaultRegistry(true, true)
    const cli = (argv: string[], cwd: string) => run(argv, { cwd, env, registry })
    const problems: string[] = []
    for (const domain of DOMAINS) {
      const catalog = await loadCatalog(domain)
      const live = catalog.ops.filter((e) => e.available !== false)
      for (const g of catalog.groups) {
        const ops = live.filter((e) => e.group === g.name)
        if (ops.length && !ops.some((e) => e.examples?.length))
          problems.push(`${domain} ${g.name}: no example (add one to an op of the group)`)
      }
      const dir = tempDir()
      let fixture
      try {
        fixture = await FIXTURES[domain](dir, cli)
      } catch (err) {
        problems.push(`${domain}: the fixture failed: ${String(err).slice(0, 300)}`)
        continue
      }
      for (const entry of live) {
        for (const [i, example] of (entry.examples ?? []).entries()) {
          let parsed: unknown
          try {
            parsed = JSON.parse(
              Object.entries(fixture.ids ?? {}).reduce(
                (text, [from, to]) => text.split(`"${from}"`).join(`"${to}"`),
                example,
              ),
            )
          } catch {
            problems.push(
              `${domain} ${entry.op} example ${i + 1}: not JSON: ${example.slice(0, 80)}`,
            )
            continue
          }
          writeFileSync(
            join(dir, 'example.json'),
            JSON.stringify(Array.isArray(parsed) ? parsed : [parsed]),
          )
          const file =
            fixture.opFiles?.[entry.op] ?? fixture.groupFiles?.[entry.group ?? ''] ?? fixture.file
          const r = await cli(
            [fixture.command, 'apply', file, '--ops', 'example.json', '--dry-run', '--json'],
            dir,
          )
          if (r.code !== 0) {
            let why = r.stdout || r.stderr
            try {
              const j = JSON.parse(r.stdout)
              why = j.message + (j.detail?.failures ? ` ${JSON.stringify(j.detail.failures)}` : '')
            } catch {}
            problems.push(
              `${domain} ${entry.op} example ${i + 1} (${fixture.command} apply ${file}): ${why.slice(0, 300)}`,
            )
          }
        }
      }
    }
    expect(
      problems.length,
      `${problems.length} guide example problems:\n${problems.join('\n')}`,
    ).toBe(0)
  }, 600_000)
})
