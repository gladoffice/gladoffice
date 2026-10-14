// SPDX-License-Identifier: MIT
import { spawnSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const script = join(dirname(fileURLToPath(import.meta.url)), '..', 'tools', 'decide-roles.mjs')
const template = 'resume-local1000-data-scientist-hand-drawn-g20707'
const run = (...args: string[]) => {
  // homedir() reads HOME, or USERPROFILE on Windows
  const home = mkdtempSync(join(tmpdir(), 'decide-roles-'))
  return spawnSync(process.execPath, [script, ...args], {
    encoding: 'utf8',
    env: { ...process.env, HOME: home, USERPROFILE: home, TYPESAFE_API_KEY: '' },
  })
}

describe('decide-roles', () => {
  it('exits with a clear message when there is no TypeSafe key', () => {
    const result = run(template)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('No TypeSafe API key')
    expect(result.stderr).toContain(join('.config', 'typesafe', 'key'))
  })

  it('asks one role question per text and image element', () => {
    const result = run(template, '--dry-run')
    expect(result.status).toBe(0)
    const request = JSON.parse(result.stdout)
    expect(request.url).toBe('https://api.typesafe.ai/v1/systemone')
    const questions = Object.values(request.questions) as {
      type: string
      criteria: Record<string, string | null>
    }[]
    expect(questions.length).toBeGreaterThan(0)
    expect(questions.every((q) => q.type === 'choice' && 'none' in q.criteria)).toBe(true)
    expect(questions.some((q) => 'title' in q.criteria)).toBe(true)
    expect(questions.some((q) => 'picture' in q.criteria)).toBe(true)
  })
})
