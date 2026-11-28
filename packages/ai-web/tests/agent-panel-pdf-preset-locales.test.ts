// SPDX-License-Identifier: Apache-2.0
/// <reference types="vite/client" />
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { LANGS } from '@gladoffice/i18n'
import {
  agentPanelPdfPresetEnglish,
  type AgentPanelPdfPresetStrings,
} from '../src/agent-panel-pdf-preset-strings'

const modules = import.meta.glob<{ default: AgentPanelPdfPresetStrings }>(
  '../src/agent-panel-pdf-preset-locales/*.ts',
)
const languages = LANGS.filter((language) => language !== 'en')
const sourceKeys = Object.keys(agentPanelPdfPresetEnglish).sort()

function placeholders(text: string): string[] {
  return [...text.matchAll(/\{[^{}]+\}/g)].map(([placeholder]) => placeholder).sort()
}

describe('PDF preset label and composer prompt dictionaries', () => {
  it('ships exactly the 20 non-English supported dictionaries', () => {
    const files = Object.keys(modules).map((path) => path.split('/').at(-1)!.replace(/\.ts$/, ''))
    expect(files.sort()).toEqual([...languages].sort())
    expect(languages).toHaveLength(20)
    expect(sourceKeys).toHaveLength(9)
  })

  it.each(languages)(
    'loads local %s labels and prompts with exact keys and placeholders',
    async (language) => {
      const load = modules[`../src/agent-panel-pdf-preset-locales/${language}.ts`]
      expect(load).toBeTypeOf('function')
      const { default: dictionary } = await load()
      expect(Object.keys(dictionary).sort()).toEqual(sourceKeys)
      for (const id of sourceKeys as (keyof AgentPanelPdfPresetStrings)[]) {
        expect(Object.keys(dictionary[id]).sort(), `${language}:${id}`).toEqual(['label', 'prompt'])
        for (const field of ['label', 'prompt'] as const) {
          const value = dictionary[id][field]
          expect(value, `${language}:${id}:${field}`).toBeTypeOf('string')
          expect(value.trim(), `${language}:${id}:${field}`).not.toBe('')
          expect(value, `${language}:${id}:${field}`).toBe(value.trim())
          expect(value, `${language}:${id}:${field}`).not.toBe(
            agentPanelPdfPresetEnglish[id][field],
          )
          expect(placeholders(value), `${language}:${id}:${field}`).toEqual(
            placeholders(agentPanelPdfPresetEnglish[id][field]),
          )
        }
      }
    },
  )

  it.each(languages)(
    'declares %s as a local default object satisfying the source schema',
    (language) => {
      const source = readFileSync(
        new URL(`../src/agent-panel-pdf-preset-locales/${language}.ts`, import.meta.url),
        'utf8',
      )
      expect(source).toMatch(/^\/\/ SPDX-License-Identifier: Apache-2.0\n/)
      expect(source).toContain(
        "import type { AgentPanelPdfPresetStrings } from '../agent-panel-pdf-preset-strings'",
      )
      expect(source).toMatch(/export default \{/)
      expect(source).toMatch(/\} satisfies AgentPanelPdfPresetStrings\s*$/)
      expect(source.match(/^import /gm)).toHaveLength(1)
    },
  )

  it.each(['zh', 'zh-TW', 'ja'])(
    'avoids Latin/CJK script-boundary spaces in %s',
    async (language) => {
      const { default: dictionary } =
        await modules[`../src/agent-panel-pdf-preset-locales/${language}.ts`]()
      const script = '[\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}]'
      const boundary = new RegExp(`${script}\\s+[A-Za-z0-9]|[A-Za-z0-9]\\s+${script}`, 'u')
      for (const [id, pair] of Object.entries(dictionary)) {
        for (const field of ['label', 'prompt'] as const) {
          expect(pair[field], `${language}:${id}:${field}`).not.toMatch(boundary)
        }
      }
    },
  )
})
