// SPDX-License-Identifier: MIT
// Pieces of one path (docs/spec/svg-asset-library.md, 13): a filled shape whose path joins
// pieces that overlap and run opposite ways shows the overlap as a hole (the chemist's bun
// in video-acids-bases-ph-scale-g35214). This turns those pieces (`unitedWinding`); every
// other byte of a template stays. The generators live outside the repository, so the
// template tests reject such shapes (`windingProblems`), `--check` does the same for
// scripts/validate.mjs, and a delivery import repairs them (tools/import-delivery.mjs, winding).
// usage: bun tools/fix-winding.ts [--write | --check] [ids...]
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { unitedWinding } from '@gladoffice/artboard/utils/winding'

const TEMPLATES_DIR =
  process.env.TEMPLATES_DIR ?? fileURLToPath(new URL('../templates', import.meta.url))

export interface WindingFix {
  /** the shape's id, and the library asset it belongs to (the nearest `assetId`) */
  id: string
  asset?: string
  path: string
  fixed: string
}

/** the filled shapes of a template (any JSON value) whose pieces cancel each other */
export function windingFixes(t: unknown): WindingFix[] {
  const out: WindingFix[] = []
  const visit = (v: unknown, asset: string | undefined) => {
    if (Array.isArray(v)) return v.forEach((x) => visit(x, asset))
    if (!v || typeof v !== 'object') return
    const o = v as Record<string, unknown>
    const own = typeof o.assetId === 'string' ? o.assetId : asset
    const filled =
      typeof o.fill === 'object' ||
      (typeof o.fill === 'string' && o.fill !== 'transparent' && o.fill !== 'none')
    if (o.type === 'shape' && typeof o.path === 'string' && filled && /M.*M/s.test(o.path)) {
      const fixed = unitedWinding(o.path, o.fillRule === 'evenodd' ? 'evenodd' : undefined)
      if (fixed !== o.path)
        out.push({ id: String(o.id), ...(own ? { asset: own } : {}), path: o.path, fixed })
    }
    for (const x of Object.values(o)) if (x && typeof x === 'object') visit(x, own)
  }
  visit(t, undefined)
  return out
}

/** the validator's message for each shape `windingFixes` would change */
export const windingProblems = (t: { id?: unknown }): string[] =>
  windingFixes(t).map(
    (f) =>
      `shape ${f.id}${f.asset ? ` (${f.asset})` : ''}: pieces of its path run opposite ways and leave a hole where they overlap; run \`bun tools/fix-winding.ts --write ${String(t.id)}\``,
  )

/** the template text with every fix's path replaced */
export const applyWinding = (text: string, fixes: WindingFix[]) =>
  fixes.reduce((s, f) => s.replaceAll(JSON.stringify(f.path), JSON.stringify(f.fixed)), text)

if (import.meta.main) {
  const args = process.argv.slice(2)
  const write = args.includes('--write')
  const check = args.includes('--check')
  const ids = args.filter((a) => !a.startsWith('--'))
  const files = ids.length
    ? ids.map((id) => `${id}.json`)
    : readdirSync(TEMPLATES_DIR).filter((n) => n.endsWith('.json'))
  let changed = 0
  for (const f of files) {
    const file = join(TEMPLATES_DIR, f)
    const text = readFileSync(file, 'utf8')
    const t = JSON.parse(text)
    if (check) {
      const problems = windingProblems(t)
      for (const problem of problems) console.log(`${f}: ${problem}`)
      if (problems.length) changed++
      continue
    }
    const fixes = windingFixes(t)
    if (!fixes.length) continue
    changed++
    const assets = [...new Set(fixes.map((x) => x.asset ?? '-'))].join(', ')
    console.log(
      `${write ? 'write' : 'preview'} ${f.slice(0, -5)}: ${fixes.map((x) => x.id).join(' ')} (${assets})`,
    )
    if (write) writeFileSync(file, applyWinding(text, fixes))
  }
  if (check) process.exitCode = changed ? 1 : 0
  else console.log(`${changed} template(s)`)
}
