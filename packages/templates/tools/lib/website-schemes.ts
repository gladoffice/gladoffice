// SPDX-License-Identifier: MIT
/**
 * The two colour schemes the editor's web export carries for each template (ExportDialog:
 * the document's own `colorScheme`, else the design service's `schemeOf`), as JSON
 * `{ id: scheme }` on stdout. A Bun script: stylepick's engine imports JSON modules.
 *
 *   bun tools/lib/website-schemes.ts <id…>
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { schemeOf } from '../../../stylepick/src/engine/dark'

const dir = join(import.meta.dir, '..', '..', 'templates')
const out: Record<string, unknown> = {}
for (const id of process.argv.slice(2)) {
  const t = JSON.parse(readFileSync(join(dir, `${id}.json`), 'utf8'))
  try {
    out[id] = t.colorScheme ?? schemeOf(t)
  } catch {
    out[id] = null
  }
}
process.stdout.write(JSON.stringify(out))
