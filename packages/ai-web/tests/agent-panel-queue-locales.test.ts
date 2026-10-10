// SPDX-License-Identifier: Apache-2.0
/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest'
import { LANGS } from '@gladoffice/i18n'
import {
  agentPanelQueueEnglish,
  type AgentPanelQueueStrings,
} from '../src/agent-panel-queue-strings'

const modules = import.meta.glob<{ default: AgentPanelQueueStrings }>(
  '../src/agent-panel-queue-locales/*.ts',
)
const languages = LANGS.filter((language) => language !== 'en')
const sourceKeys = Object.keys(agentPanelQueueEnglish).sort()

function placeholders(text: string): string[] {
  return [...text.matchAll(/\{[^{}]+\}/g)].map(([placeholder]) => placeholder).sort()
}

describe('shared AI panel batch queue dictionaries', () => {
  it('ships exactly the 20 non-English supported queue dictionaries', () => {
    const files = Object.keys(modules).map((path) => path.split('/').at(-1)!.replace(/\.ts$/, ''))
    expect(files.sort()).toEqual([...languages].sort())
    expect(languages).toHaveLength(20)
  })

  it('keeps the supplemental 12-key source separate from the base panel source', () => {
    expect(sourceKeys).toHaveLength(12)
    expect(agentPanelQueueEnglish.count).toBe('{count} / {max}')
  })

  it.each(languages)(
    'loads queue labels in %s with every key and placeholder',
    async (language) => {
      const load = modules[`../src/agent-panel-queue-locales/${language}.ts`]
      expect(load).toBeTypeOf('function')
      const { default: dictionary } = await load()
      expect(Object.keys(dictionary).sort()).toEqual(sourceKeys)
      for (const key of sourceKeys as (keyof AgentPanelQueueStrings)[]) {
        expect(dictionary[key], `${language}:${key}`).toBeTypeOf('string')
        expect(dictionary[key].trim(), `${language}:${key}`).not.toBe('')
        expect(dictionary[key], `${language}:${key}`).toBe(dictionary[key].trim())
        expect(placeholders(dictionary[key]), `${language}:${key}`).toEqual(
          placeholders(agentPanelQueueEnglish[key]),
        )
      }
    },
  )

  it.each(['zh', 'zh-TW', 'ja'])(
    'avoids queue-label script-boundary spaces in %s',
    async (language) => {
      const { default: dictionary } =
        await modules[`../src/agent-panel-queue-locales/${language}.ts`]()
      const script = '[\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}]'
      const boundary = new RegExp(`${script}\\s+[A-Za-z0-9]|[A-Za-z0-9]\\s+${script}`, 'u')
      for (const [key, value] of Object.entries(dictionary)) {
        expect(value, `${language}:${key}`).not.toMatch(boundary)
      }
    },
  )
})
