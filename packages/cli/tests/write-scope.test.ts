// SPDX-License-Identifier: Apache-2.0
// One command's writes (fs.ts, withWrites; docs/spec/agent-connector.md, Results and errors):
// an output that did not exist is created only if it still does not when the bytes are
// written, --force aside, and every file written is recorded for the HTTP downloads.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { resolveOutput, withWrites, writeChecked } from '../src/fs'
import { tempDir } from './helpers'

function setup() {
  const dir = tempDir()
  const ctx = {
    cwd: dir,
    env: { ...process.env, GLADOFFICE_ALLOWED_ROOTS: '', GLADOFFICE_HOME: dir },
  }
  return { dir, ctx, opts: { env: ctx.env } }
}

describe('writes checked when the bytes are written', () => {
  it('a new output another caller created meanwhile is refused without --force, and kept', async () => {
    const { dir, ctx, opts } = setup()
    const out = join(dir, 'new.txt')
    await withWrites(async () => {
      const path = resolveOutput(out, ctx, { fresh: true })
      writeFileSync(out, 'theirs')
      await expect(writeChecked(path, 'mine', opts)).rejects.toMatchObject({
        reason: 'output_exists',
      })
    })
    expect(readFileSync(out, 'utf8')).toBe('theirs')
    expect(readdirSync(dir).filter((name) => name.endsWith('.tmp'))).toEqual([])
  })

  it('a new file made without --out (the input path) is created, never replaced', async () => {
    // Codex review cli-parity r2: two callers creating new.pdf both saw it missing
    const { dir, ctx, opts } = setup()
    const out = join(dir, 'new.pdf')
    await withWrites(async () => {
      const path = resolveOutput(undefined, ctx, { fallback: out, fresh: false })
      writeFileSync(out, 'theirs')
      await expect(writeChecked(path, 'mine', opts)).rejects.toMatchObject({
        reason: 'output_exists',
      })
    })
    expect(readFileSync(out, 'utf8')).toBe('theirs')
  })

  it('of two concurrent creators of one file, one writes it and the other is refused', async () => {
    const { dir, ctx, opts } = setup()
    const out = join(dir, 'race.txt')
    const create = (text: string) =>
      withWrites(async () => {
        const path = resolveOutput(out, ctx, { fresh: true })
        // both have resolved before either writes
        await new Promise((r) => setTimeout(r, 10))
        await writeChecked(path, text, opts)
        return text
      })
    const results = await Promise.allSettled([create('a'), create('b')])
    const won = results.filter((r) => r.status === 'fulfilled')
    expect(won).toHaveLength(1)
    expect(results.find((r) => r.status === 'rejected')).toMatchObject({
      reason: { reason: 'output_exists' },
    })
    expect(readFileSync(out, 'utf8')).toBe((won[0] as PromiseFulfilledResult<string>).value)
  })

  it('--force replaces a file that appeared meanwhile', async () => {
    const { dir, ctx, opts } = setup()
    const out = join(dir, 'forced.txt')
    await withWrites(async () => {
      const path = resolveOutput(out, ctx, { fresh: true, force: true })
      writeFileSync(out, 'theirs')
      await writeChecked(path, 'mine', opts)
    })
    expect(readFileSync(out, 'utf8')).toBe('mine')
  })

  it('an existing output edited in place, and a file written twice by one command, are replaced', async () => {
    const { dir, ctx, opts } = setup()
    const input = join(dir, 'doc.txt')
    writeFileSync(input, 'old')
    const fresh = join(dir, 'pages.txt')
    await withWrites(async () => {
      await writeChecked(resolveOutput(undefined, ctx, { fallback: input }), 'edited', opts)
      const page = resolveOutput(fresh, ctx, { fresh: true })
      await writeChecked(page, 'first', opts)
      // render --rulers draws over the page it just wrote
      await writeChecked(page, 'second', opts)
    })
    expect(readFileSync(input, 'utf8')).toBe('edited')
    expect(readFileSync(fresh, 'utf8')).toBe('second')
  })

  it('records every file written, and only those, in the request scope', async () => {
    const { dir, ctx, opts } = setup()
    const planned = join(dir, 'planned.txt')
    const made = join(dir, 'made.txt')
    const written = new Set<string>()
    await withWrites(async () => {
      resolveOutput(planned, ctx, { fresh: true })
      // a command run inside the request (runCli) shares the request's record
      await withWrites(async () => {
        await writeChecked(resolveOutput(made, ctx, { fresh: true }), 'x', opts)
      })
    }, written)
    expect([...written]).toEqual([made])
    expect(existsSync(planned)).toBe(false)
  })
})
