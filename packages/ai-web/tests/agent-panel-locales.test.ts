// SPDX-License-Identifier: Apache-2.0
/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest'
import { LANGS, platformShortcuts } from '@gladoffice/i18n'
import { KEY_NAMES } from '@gladoffice/i18n/key-names'
import { agentPanelEnglish, type AgentPanelStrings } from '../src/agent-panel-strings'

const modules = import.meta.glob<{ default: AgentPanelStrings }>('../src/agent-panel-locales/*.ts')
const languages = LANGS.filter((language) => language !== 'en')
const sourceKeys = Object.keys(agentPanelEnglish).sort()

function placeholders(text: string): string[] {
  return [...text.matchAll(/\{[^{}]+\}/g)].map(([placeholder]) => placeholder).sort()
}

describe('shared AI panel dictionaries', () => {
  it('ships exactly the 20 non-English supported dictionaries', () => {
    const files = Object.keys(modules).map((path) => path.split('/').at(-1)!.replace(/\.ts$/, ''))
    expect(files.sort()).toEqual([...languages].sort())
    expect(languages).toHaveLength(20)
  })

  it('uses the agreed 116-key English source and count placeholder', () => {
    expect(sourceKeys).toHaveLength(116)
    expect(agentPanelEnglish.changeCount).toBe('Changes: {count}')
  })

  it.each(languages)(
    'loads %s with every English key and the same placeholders',
    async (language) => {
      const load = modules[`../src/agent-panel-locales/${language}.ts`]
      expect(load).toBeTypeOf('function')
      const { default: dictionary } = await load()
      expect(Object.keys(dictionary).sort()).toEqual(sourceKeys)
      for (const key of sourceKeys as (keyof AgentPanelStrings)[]) {
        expect(dictionary[key], `${language}:${key}`).toBeTypeOf('string')
        expect(dictionary[key].trim(), `${language}:${key}`).not.toBe('')
        expect(dictionary[key], `${language}:${key}`).toBe(dictionary[key].trim())
        expect(placeholders(dictionary[key]), `${language}:${key}`).toEqual(
          placeholders(agentPanelEnglish[key]),
        )
      }
    },
  )

  it.each(languages)('uses Office key names and canonical chords in %s', async (language) => {
    const { default: dictionary } = await modules[`../src/agent-panel-locales/${language}.ts`]()
    // stored in Mac notation like the English (quality.md, Shortcut display), or in the older
    // Shift+Enter while a language's retranslation is held; shown per system either way
    expect(dictionary.keyboardHint).toMatch(/⇧Enter|Shift\+Enter/)
    const hint = platformShortcuts(dictionary.keyboardHint, language, false)
    const keys = KEY_NAMES[language]
    expect(hint).toContain(`${keys.Shift}+${keys.Enter}`)
    expect(hint).toContain(keys.Esc)
    expect(hint.split(keys.Enter)).toHaveLength(3)
  })

  it.each(['zh', 'zh-TW', 'ja'])('avoids spaces at script boundaries in %s', async (language) => {
    const { default: dictionary } = await modules[`../src/agent-panel-locales/${language}.ts`]()
    const script = '[\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}]'
    const boundary = new RegExp(`${script}\\s+[A-Za-z0-9]|[A-Za-z0-9]\\s+${script}`, 'u')
    for (const [key, value] of Object.entries(dictionary)) {
      expect(value, `${language}:${key}`).not.toMatch(boundary)
    }
  })
})
