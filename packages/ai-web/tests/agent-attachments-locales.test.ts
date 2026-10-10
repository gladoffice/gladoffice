// SPDX-License-Identifier: Apache-2.0
/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest'
import { LANGS } from '@gladoffice/i18n'
import { AgentAttachmentError, type AgentAttachmentErrorCode } from '../src/agent-attachments'
import {
  agentAttachmentEnglish,
  attachmentErrorMessage,
  loadAgentAttachmentStrings,
  type AgentAttachmentStrings,
} from '../src/agent-attachments-strings'

const modules = import.meta.glob<{ default: AgentAttachmentStrings }>(
  '../src/agent-attachments-locales/*.ts',
)
const languages = LANGS.filter((language) => language !== 'en')
const codes: AgentAttachmentErrorCode[] = [
  'unsupported',
  'needsOcr',
  'fileTooLarge',
  'totalTooLarge',
  'tooMany',
  'unavailable',
]

describe('attachment dictionaries', () => {
  it('attachment error codes have localized messages in every language', async () => {
    const files = Object.keys(modules).map((path) => path.split('/').at(-1)!.replace(/\.ts$/, ''))
    expect(files.sort()).toEqual([...languages].sort())
    const keys = Object.keys(agentAttachmentEnglish).sort()
    expect(keys).toEqual([...codes, 'ocrToggle'].sort())
    const dictionaries = await Promise.all(languages.map(loadAgentAttachmentStrings))
    for (const [index, language] of languages.entries()) {
      const dictionary = dictionaries[index]!
      expect(Object.keys(dictionary).sort(), language).toEqual(keys)
      for (const key of keys as (keyof AgentAttachmentStrings)[])
        expect(dictionary[key].trim(), `${language}:${key}`).not.toBe('')
    }
    for (const code of codes)
      expect(
        attachmentErrorMessage(
          new AgentAttachmentError(code, 'English detail'),
          agentAttachmentEnglish,
        ),
      ).toBe(agentAttachmentEnglish[code])
    expect(attachmentErrorMessage(new Error('host detail'), agentAttachmentEnglish)).toBeNull()
  }, 30_000)
})
