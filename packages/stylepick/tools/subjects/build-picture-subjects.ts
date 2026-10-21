// SPDX-License-Identifier: Apache-2.0
/**
 * bun tools/subjects/build-picture-subjects.ts <labels dir> — data/picture-subjects.json: every
 * picture's subject (docs/spec/stylepick.md 6). Template pictures come from the labelling shards
 * (`shard-NN.json`, one subject id per picture name, written by Codex; prepared by
 * label-shards.ts) over the committed labels; style pictures by their theme; a derived picture
 * (`derivedFrom`, a cut-out) by its source. Fails unless every picture has exactly one known subject.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { SubjectData } from '../../src/picker/subjects'
import { ROOT, readJson } from '../lib/data'

/** A style picture's subject by its theme. */
export const THEME_SUBJECT: Record<string, string> = {
  still: 'home/still-life',
  scene: 'nature/countryside',
  person: 'people/portrait',
}

export function pictureSubjects(labels: Record<string, string>) {
  const known = new Set(
    readJson<SubjectData>('data/subjects.json').groups.flatMap((g) => g.subjects.map((s) => s.id)),
  )
  const assets = readJson<{ assets: Record<string, { origin?: string; derivedFrom?: string }> }>(
    '../templates/assets/manifest.json',
  ).assets
  const out: Record<string, string> = {}
  const problems: string[] = []
  for (const name of Object.keys(assets).sort()) {
    const style = /--(still|scene|person)\.webp$/.exec(name)
    // a derived picture (a cut-out) shows what its source shows
    const from = assets[name]!.derivedFrom
    const subject =
      assets[name]!.origin === 'stylepick' && style
        ? THEME_SUBJECT[style[1]!]
        : (labels[name] ?? (from ? labels[from] : undefined))
    if (!subject) problems.push(`${name}: no subject`)
    else if (!known.has(subject)) problems.push(`${name}: unknown subject ${subject}`)
    else out[name] = subject
  }
  for (const name of Object.keys(labels)) if (!assets[name]) problems.push(`${name}: not a picture`)
  return { out, problems }
}

if (import.meta.main) {
  const dir = process.argv[2]!
  // the labels already committed, then the new shards
  const labels: Record<string, string> = existsSync(join(ROOT, 'data/picture-subjects.json'))
    ? readJson<Record<string, string>>('data/picture-subjects.json')
    : {}
  for (const f of readdirSync(dir)
    .filter((f) => /^shard-\d+\.json$/.test(f))
    .sort())
    Object.assign(labels, JSON.parse(readFileSync(join(dir, f), 'utf8')))
  const { out, problems } = pictureSubjects(labels)
  for (const p of problems.slice(0, 20)) console.error(p)
  if (problems.length) {
    console.error(`${problems.length} problems`)
    process.exit(1)
  }
  writeFileSync(join(ROOT, 'data/picture-subjects.json'), JSON.stringify(out, null, 1) + '\n')
  console.log(`wrote ${Object.keys(out).length} picture subjects`)
}
