// SPDX-License-Identifier: Apache-2.0
/**
 * Batch MusicXML (and ABC, by its `.abc` extension: the first tune) → .gladmusic; no
 * third-party requests or score alterations.
 * `--manifest sources.json` ({"<file name>": {url, edition?, license}}) records each
 * piece's source, its licence and the importer's deviations in `meta.source`, `license` or
 * `licenseText` and `meta.transcription` (docs/spec/music.md, Classical and public-domain
 * imports). `--explain-harmless` marks the deviations on the harmless allowlist explained
 * by rule.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, join } from 'node:path'
import { importMusicXml } from '../src/interchange/musicxml'
import { importAbc } from '../src/interchange/abc'
import { serialize } from '../src/file'
import { fromSourceRecord, type SourceRecord } from '../src/file-meta'
import { explainHarmless } from '../src/interchange/report'

const inputs: string[] = []
let out: string | undefined
let report = false
let explain = false
let manifest: Record<string, Omit<SourceRecord, 'deviations'>> | undefined
const args = process.argv.slice(2)
for (let i = 0; i < args.length; i++) {
  const arg = args[i]!
  if (arg === '--report') report = true
  else if (arg === '--explain-harmless') explain = true
  else if (arg === '--manifest') {
    const path = args[++i]
    if (!path) throw new Error('--manifest requires a JSON file')
    manifest = JSON.parse(await readFile(path, 'utf8'))
  } else if (arg === '--out') {
    out = args[++i]
    if (!out) throw new Error('--out requires a directory')
  } else if (arg.startsWith('--')) throw new Error(`Unknown option: ${arg}`)
  else inputs.push(arg)
}
if (!inputs.length) {
  console.error(
    'Usage: bun packages/music-core/scripts/import-musicxml.ts [--report] [--explain-harmless] [--manifest sources.json] <in.musicxml|mxl|abc> … [--out dir]',
  )
  process.exitCode = 1
}
for (const file of inputs) {
  try {
    const name = basename(file, extname(file))
    const source = manifest?.[basename(file)]
    if (manifest && !source) throw new Error('not in the manifest: every piece needs its source')
    if (source && !['CC0', 'public-domain'].includes(source.license))
      throw new Error(`licence ${source.license} is not CC0 or public domain`)
    const bytes = new Uint8Array(await readFile(file))
    const result = /\.abc$/i.test(file)
      ? importAbc(bytes, { title: name })
      : await importMusicXml(bytes, { title: name })
    if (explain) result.report = explainHarmless(result.report)
    if (source)
      result.doc.meta = {
        ...result.doc.meta,
        ...fromSourceRecord({ ...source, deviations: result.report }),
      }
    const dir = out ?? dirname(file)
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, `${name}.gladmusic`), serialize(result.doc))
    if (report) {
      for (const note of result.report) console.log(JSON.stringify({ file, ...note }))
      // the default mix: information, never a deviation (docs/spec/music.md, Default import mix)
      for (const mix of result.mix) console.log(JSON.stringify({ file, mix }))
    }
  } catch (error) {
    console.error(`${file}: ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 1
  }
}
