// SPDX-License-Identifier: Apache-2.0
// Warning and issue codes are snake_case and listed by the module that gives them, so a
// contract snapshot can collect them (docs/spec/agent-connector.md, Op names and compatibility).
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ISSUE_CODE_LISTS, WARNING_CODE_LISTS } from './code-lists'
import { EXIT_CODES } from '../src/result'

const { AUDIO_CHECKS, MUSIC_CHECKS, VIDEO_ISSUE_CODES } = ISSUE_CODE_LISTS
const LISTS: readonly (readonly string[])[] = [
  ...Object.values(WARNING_CODE_LISTS),
  ...Object.values(ISSUE_CODE_LISTS),
].filter((list) => list !== AUDIO_CHECKS && list !== MUSIC_CHECKS)
/**
 * The audio and music checkers' codes (audio-core, music-core) stay kebab-case: the music
 * library's repair files and the Music editor's names store them. A rename waits for its own
 * change with those files.
 */
const KEBAB: readonly (readonly string[])[] = [AUDIO_CHECKS, MUSIC_CHECKS]
const listed = new Set(LISTS.flat())

/** every `code: '…'` a source file under src/ writes, with its file */
function literalCodes(dir: string): [string, string][] {
  const out: [string, string][] = []
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) out.push(...literalCodes(path))
    else if (name.endsWith('.ts'))
      for (const m of readFileSync(path, 'utf8').matchAll(/\bcode: '([^']+)'/g))
        out.push([path, m[1]!])
  }
  return out
}

describe('issue codes', () => {
  it('every listed code is snake_case', () => {
    for (const code of listed) expect(code).toMatch(/^[a-z][a-z0-9]*(_[a-z0-9]+)*$/)
  })

  it('one name each for the codes that had two', () => {
    for (const old of ['formula_errors', 'images_dropped', 'placeholder_left'])
      expect(listed.has(old), old).toBe(false)
    for (const kept of ['formula_error', 'pictures_dropped', 'unresolved_placeholder'])
      expect(listed.has(kept), kept).toBe(true)
    expect(VIDEO_ISSUE_CODES).toContain('motion_end_hold')
  })

  it('every literal warning or issue code in the source is in its module list', () => {
    const src = join(import.meta.dirname, '..', 'src')
    // live.ts answers the app's own refusal codes; the MCP live failure is an error, not a
    // warning. Error codes (a skipped file's, a rejected op's) are EXIT_CODES' own.
    const known = new Set([...listed, ...KEBAB.flat(), ...Object.keys(EXIT_CODES)])
    const missing = literalCodes(src).filter(
      ([file, code]) => !known.has(code) && !file.endsWith(join('mcp', 'live.ts')),
    )
    expect(missing).toEqual([])
  })
})
