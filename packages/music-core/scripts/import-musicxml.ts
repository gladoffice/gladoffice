// SPDX-License-Identifier: Apache-2.0
/** Batch MusicXML → .gladmusic; no third-party requests or score alterations. */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, join } from 'node:path'
import { importMusicXml } from '../src/interchange/musicxml'
import { serialize } from '../src/file'

const inputs: string[] = []
let out: string | undefined
let report = false
const args = process.argv.slice(2)
for (let i = 0; i < args.length; i++) {
  const arg = args[i]!
  if (arg === '--report') report = true
  else if (arg === '--out') {
    out = args[++i]
    if (!out) throw new Error('--out requires a directory')
  } else if (arg.startsWith('--')) throw new Error(`Unknown option: ${arg}`)
  else inputs.push(arg)
}
if (!inputs.length) {
  console.error(
    'Usage: bun packages/music-core/scripts/import-musicxml.ts [--report] <in.musicxml|mxl> … [--out dir]',
  )
  process.exitCode = 1
}
for (const file of inputs) {
  try {
    const name = basename(file, extname(file))
    const result = await importMusicXml(new Uint8Array(await readFile(file)), { title: name })
    const dir = out ?? dirname(file)
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, `${name}.gladmusic`), serialize(result.doc))
    if (report) for (const note of result.report) console.log(JSON.stringify({ file, ...note }))
  } catch (error) {
    console.error(`${file}: ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 1
  }
}
