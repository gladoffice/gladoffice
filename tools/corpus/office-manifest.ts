// SPDX-License-Identifier: Apache-2.0
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { mainCheckoutParent, OFFICE_CORPUS } from './corpus.mjs'

export function readCorpusManifest(kind: 'docx' | 'xlsx', args = process.argv.slice(2)) {
  const flag = (name: string) => {
    const i = args.indexOf(name)
    return i >= 0 ? args[i + 1] : undefined
  }
  const dir =
    args.find((a) => !a.startsWith('--') && existsSync(a)) ??
    join(mainCheckoutParent(), OFFICE_CORPUS)
  const manifest = join(dir, 'MANIFEST.tsv')
  if (!existsSync(manifest)) {
    console.log(`no corpus at ${dir}`)
    process.exit(0)
  }
  const rows = readFileSync(manifest, 'utf8')
    .split('\n')
    .slice(1)
    .filter(Boolean)
    .map((l) => l.split('\t'))
  const files = rows
    .filter((r) => r[8] === kind && (args.includes('--all') || r[10] === 'high'))
    .map((r) => ({ path: join(dir, r[1]!), flags: (r[7] ?? '').split(',').filter(Boolean) }))
    .slice(0, Number(flag('--limit') ?? Infinity))
  return { files, flag }
}
