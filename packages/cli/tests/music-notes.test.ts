// SPDX-License-Identifier: Apache-2.0
// setBarNotes from the command line (docs/spec/music/format-ops.md, Op catalog):
// the text music_read prints (the file's event grammar) goes back in unchanged.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { musicLibraryDir } from '../src/resources'
import { run, tempDir } from './helpers'

const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' }
const cli = (argv: string[], cwd: string) => run([...argv, '--json'], { cwd, env })

/** One setBarNotes op per track line of each bar of the score text. */
function rewriteOps(text: string): unknown[] {
  const ops: unknown[] = []
  let section = ''
  let bar = 0
  for (const line of text.split('\n')) {
    const head = /^Section id "([^"]+)"/.exec(line)
    if (head) section = head[1]!
    const b = /^ {2}bar (\d+)(?: \||$)/.exec(line)
    if (b) bar = Number(b[1])
    const notes = /^ {4}([\w-]+): (.*)$/.exec(line)
    if (notes && !notes[2]!.includes(' in this bar'))
      ops.push({ op: 'setBarNotes', section, bar, track: notes[1], notes: notes[2] })
  }
  return ops
}

const library = musicLibraryDir(env)

describe('music setBarNotes', () => {
  it.skipIf(!library)(
    "music_apply setBarNotes round-trips the library pieces' bars",
    async () => {
      const dir = tempDir()
      const pieces = join(library!, 'pieces')
      // every 100th piece: songs, classical piano and orchestra (the whole library passes in
      // music-core; this runs the command line end to end)
      const files = readdirSync(pieces)
        .filter((f) => f.endsWith('.gladmusic'))
        .sort()
        .filter((_, i) => i % 100 === 0)
      expect(files.length).toBeGreaterThan(5)
      for (const file of files) {
        const path = join(dir, file)
        // the library's own files can be read-only, and a copy would be too
        writeFileSync(path, readFileSync(join(pieces, file)))
        const before = (await cli(['music', 'read', path], dir)).json().detail.text as string
        const ops = rewriteOps(before)
        const opsFile = join(dir, 'ops.json')
        writeFileSync(opsFile, JSON.stringify(ops))
        const r = await cli(['music', 'apply', path, '--ops', opsFile], dir)
        expect(r.code, `${file}: ${r.stdout}`).toBe(0)
        const after = (await cli(['music', 'read', path], dir)).json().detail.text as string
        expect(after, file).toBe(before)
      }
    },
    300_000,
  )
})
