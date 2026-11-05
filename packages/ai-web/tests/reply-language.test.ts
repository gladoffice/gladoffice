// SPDX-License-Identifier: Apache-2.0
// docs/spec/ai.md, Prompt caching: the reply-language line names the language (replies
// flipped to Chinese at the end of tool runs, 2026-11-05).
import { expect, it } from 'vitest'
import { replyLanguage, replyLanguageLine } from '../src/reply-language'

it('the reply-language line names the language of the latest message', () => {
  expect(replyLanguage('Make the title bigger and use our brand colour #0F766E.')).toBe('English')
  expect(replyLanguage('把标题放大一些，主色改成 #0F766E。')).toBe('Chinese')
  expect(replyLanguage('タイトルを大きくしてください')).toBe('Japanese')
  expect(replyLanguage('제목을 크게 해 주세요')).toBe('Korean')
  expect(replyLanguage('اجعل العنوان أكبر')).toBe('Arabic')
  expect(replyLanguage('Сделай заголовок больше')).toBe('Russian')
  // Latin text that is not plainly English is left to the generic directive
  expect(replyLanguage('Mach den Titel größer')).toBeUndefined()
  expect(replyLanguage('1234')).toBeUndefined()
  expect(replyLanguageLine('Summarize this PDF for me')).toBe(
    " The user's latest message is in English: reply in English.",
  )
  expect(replyLanguageLine('Mach den Titel größer')).toBe('')
})
