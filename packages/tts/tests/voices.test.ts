// SPDX-License-Identifier: Apache-2.0
// docs/spec/tts.md, 1: the shipped voices.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { settle } from '../src/engine'
import { ROBOT, VOICES } from '../src/voices'

describe('voices', () => {
  it('speaks in the voice asked for, else the first of the language, and refuses an unknown one', () => {
    expect(settle({ text: 'hello', voice: 'bf_vale' }).voice.id).toBe('bf_vale')
    expect(settle({ text: 'hello' }).voice.id).toBe('af_maple')
    expect(() => settle({ text: 'hello', voice: 'xyz' })).toThrow(
      /no voice "xyz"; one of .*bf_vale/,
    )
  })

  it('ships eight Chinese voices and four English ones, the default first', () => {
    const zh = VOICES.filter((v) => v.lang === 'zh')
    const en = VOICES.filter((v) => v.lang === 'en')
    expect(zh.map((v) => v.gender).sort()).toEqual([
      ...Array(4).fill('female'),
      ...Array(4).fill('male'),
    ])
    expect(zh[0]?.id).toBe('zf_044')
    expect(en.map((v) => v.id)).toEqual(['af_maple', 'af_sol', 'bf_vale', 'am_adam'])
  })

  it('includes Kokoro v1.0 am_adam as the English man, installed as its own voice file', () => {
    expect(VOICES.find((v) => v.id === 'am_adam')).toEqual({
      id: 'am_adam',
      lang: 'en',
      gender: 'male',
    })
    const install = readFileSync(
      fileURLToPath(new URL('../../../tools/tts/model/install.mjs', import.meta.url)),
      'utf8',
    )
    for (const { id } of VOICES) if (id !== ROBOT) expect(install).toContain(id)
  })

  it('the robot voice is the last, for both languages, and never the default', () => {
    expect(VOICES.at(-1)).toEqual({ id: 'robot', gender: 'male' })
    for (const text of ['hello', '你好'])
      expect(settle({ text, voice: 'robot' }).voice.id).toBe('robot')
    expect(settle({ text: '你好' }).voice.id).toBe('zf_044')
  })
})
