// SPDX-License-Identifier: Apache-2.0
import { readdirSync } from 'node:fs'
import { expect, it } from 'vitest'
import { composePrompt, type PromptStrings } from '../src/prompt/style-prompt'
import { PROMPT_EN } from '../src/prompt/strings'
import { promptData } from '../tools/prompts/data'

const tokens = (text: string) => [...text.matchAll(/\{[^{}]+\}/g)].map(([token]) => token).sort()

function parity(source: unknown, translated: unknown, path: string): void {
  expect(typeof translated, path).toBe(typeof source)
  if (typeof source === 'string') {
    // CJK deliberately joins sentences without a space; this is punctuation, not missing text.
    if (!path.endsWith('.punct.space')) expect((translated as string).trim(), path).not.toBe('')
    expect(tokens(translated as string), path).toEqual(tokens(source))
  } else if (typeof source === 'function') {
    const fn = translated as (...args: unknown[]) => string
    expect(fn.length, path).toBe(source.length)
    const key = path.split('.').at(-1)!
    const name = 'STYLE_NAME'
    const args =
      key === 'lineDetail'
        ? [{ name, px: 2, dash: 'dotted', compound: 'dbl' }]
        : key === 'shapeDetail'
          ? [{ name, corners: 0.1, shadow: true, glow: true, outlined: true }]
          : path.includes('.plan.')
            ? [['LAYOUT_ONE', 'LAYOUT_TWO', 'LAYOUT_THREE']]
            : [name, 'deck']
    const output = fn(...args)
    expect(output.trim(), path).not.toBe('')
    expect(tokens(output), path).toEqual(tokens(source(...args)))
    if (['forKind', 'forUser', 'forAi', 'forUserKind'].includes(key))
      expect(output, path).toContain(name)
  } else if (Array.isArray(source)) {
    expect(Array.isArray(translated), path).toBe(true)
    expect(translated, path).toHaveLength(source.length)
    source.forEach((value, i) => parity(value, (translated as unknown[])[i], `${path}.${i}`))
  } else if (source && typeof source === 'object') {
    expect(Object.keys(translated as object).sort(), path).toEqual(Object.keys(source).sort())
    for (const [key, value] of Object.entries(source))
      parity(value, (translated as Record<string, unknown>)[key], `${path}.${key}`)
  }
}

it('every prompt strings file matches English structure, function contracts and tokens', async () => {
  const files = readdirSync(new URL('../src/prompt/', import.meta.url))
    .filter((file) => /^strings-.*\.ts$/.test(file))
    .sort()
  expect(files).toHaveLength(20)
  const dictionaries: [string, PromptStrings][] = [['en', PROMPT_EN]]
  for (const file of files) {
    const module = await import(`../src/prompt/${file.slice(0, -3)}.ts`)
    const dictionary = Object.entries(module).find(([key]) => key.startsWith('PROMPT_'))![1]
    dictionaries.push([file, dictionary as PromptStrings])
  }
  // `check` and `never` are optional: a language without one uses the English block until it
  // is translated; `video.craft` too: without it the prompt leaves the line out
  const { check: enCheck, never: enNever, ...own } = PROMPT_EN
  const { craft: enCraft, ...enVideo } = own.video!
  const en = { ...own, video: enVideo }
  for (const [file, { check, never, ...strings }] of dictionaries) {
    const { craft, ...video } = strings.video!
    parity(en, { ...strings, video }, file)
    if (craft) parity(enCraft, craft, `${file}.video.craft`)
    if (check) parity(enCheck, check, `${file}.check`)
    if (never) parity(enNever, never, `${file}.never`)
    expect(strings.picture, file).toBeDefined()
    for (const value of Object.values(strings.picture)) expect(value, file).toBeTruthy()
    expect(
      composePrompt(promptData('memphis', 'en'), strings, {
        purpose: 'user',
        kind: 'picture',
      }),
      file,
    ).toMatch(/^Memphis design illustration of \[subject\]/)
  }
})
