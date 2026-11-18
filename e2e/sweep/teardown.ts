// SPDX-License-Identifier: Apache-2.0
// After the UI sweep (docs/testing/ui-sweep.md, Output): every kind's findings.json in the
// output folder, this run's and earlier ones', becomes findings.json and REPORT.md.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { outDir, testUrl, today } from './out'
import { allowedReason } from './allow'
import { dedupe, renderReport, type Finding, type KindStats } from './report'

export default function writeReport(): void {
  const out = outDir()
  if (!existsSync(out)) return
  const findings: Finding[] = []
  const stats: Record<string, KindStats> = {}
  for (const entry of readdirSync(out, { withFileTypes: true })) {
    const file = join(out, entry.name, 'findings.json')
    if (!entry.isDirectory() || !existsSync(file)) continue
    const data = JSON.parse(readFileSync(file, 'utf8')) as {
      kind: string
      stats: KindStats
      findings: Finding[]
    }
    stats[data.kind] = data.stats
    findings.push(...data.findings)
  }
  const groups = dedupe(findings).map((group) => ({ ...group, allowed: allowedReason(group) }))
  const project = process.env.GLADOFFICE_SWEEP_PROJECT ?? 'chromium'
  writeFileSync(join(out, 'findings.json'), JSON.stringify(groups, null, 1))
  writeFileSync(
    join(out, 'REPORT.md'),
    renderReport(groups, { date: today(), url: testUrl(), project, stats }),
  )
  console.log(`UI sweep: ${groups.length} findings in ${join(out, 'REPORT.md')}`)
}
