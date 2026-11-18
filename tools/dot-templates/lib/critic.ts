// SPDX-License-Identifier: Apache-2.0
// The design critic as the template scan runs it (packages/templates/tools/critic-scan.mjs;
// docs/spec/agent-editors.md, Design critic): text measured with the GladOffice fonts'
// advances, no pixels behind text. A Bun script (the critic is TypeScript).
//   bun tools/dot-templates/lib/critic.ts < files.json > issues.json
// files: [{ key, path }] (template JSON files); issues: { [key]: [{ check, severity, page,
// ids, message }] }, or { [key]: { failed } } when the critic throws.
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { critiqueDesign } from '../../../packages/artboard/src/agent/critic.ts'
import { docKindFor } from '../../../packages/artboard/src/utils/pages.ts'
import { fontLayouter } from '../../../packages/cli/src/formats/font-layouter.ts'

const ROOT = resolve(import.meta.dir, '..', '..', '..')
const layouter = await fontLayouter(join(ROOT, 'packages', 'fonts', 'hosted'))
const files = JSON.parse(await Bun.stdin.text()) as { key: string; path: string }[]
const out: Record<string, unknown> = {}
for (const { key, path } of files) {
  try {
    const t = JSON.parse(readFileSync(path, 'utf8'))
    const doc = { ...t, kind: t.kind ?? docKindFor(t.category) }
    out[key] = critiqueDesign(doc, { layouter, estimate: true }).map((i) => ({
      check: i.check,
      severity: i.severity,
      page: i.page,
      ids: i.ids,
      message: i.message,
    }))
  } catch (err) {
    out[key] = { failed: (err as Error).message }
  }
}
process.stdout.write(JSON.stringify(out))
