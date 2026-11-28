// SPDX-License-Identifier: Apache-2.0
// The site's strings (docs/spec/styles-site.md, Languages).
import { readdirSync, readFileSync } from 'node:fs'
import { LANGS, htmlDir } from '@gladoffice/i18n'
import { expect, it } from 'vitest'
import en from '../src/i18n/en'
import { ownPromptStrings } from '@gladoffice/stylepick/prompt'
import type { DataLang } from '@gladoffice/stylepick/core/i18n'
import { promptData } from '@gladoffice/stylepick/tools/prompts/data'
import { SITE_LANGS } from '../src/lib/types'
import { buildPrompts, buildPromptBuckets } from '../src/lib/build-data'

const placeholders = (s: string) => [...s.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort()

const markup = (s: string) => [...s.matchAll(/<[^>]+>/g)].map((m) => m[0])

it('every site language names the Image prompt choice', async () => {
  expect(en.promptKindPicture).toBe('Image')
  for (const lang of LANGS) {
    const dictionary = (await import(`../src/i18n/${lang}.ts`)).default as Record<string, string>
    expect(dictionary.promptKindPicture?.trim(), lang).toBeTruthy()
    if (lang === 'zh') expect(dictionary.promptKindPicture).toBe('图片')
    if (lang === 'zh-TW') expect(dictionary.promptKindPicture).toBe('圖片')
  }
})

it('every site language names the Video prompt choice', async () => {
  expect(en.promptKindVideo).toBe('Video')
  for (const lang of LANGS) {
    const dictionary = (await import(`../src/i18n/${lang}.ts`)).default as Record<string, string>
    expect(dictionary.promptKindVideo?.trim(), lang).toBeTruthy()
    // a translation, not an English copy (a few languages write the loanword "Video" too)
    if (lang === 'zh') expect(dictionary.promptKindVideo).toBe('视频')
    if (lang === 'zh-TW') expect(dictionary.promptKindVideo).toBe('影片')
  }
})

it('the site supports all 21 interface languages in menu order', () => {
  expect(SITE_LANGS).toEqual(LANGS)
})

it('every language has every English key with the same placeholders and markup', async () => {
  const files = readdirSync(new URL('../src/i18n/', import.meta.url))
  for (const lang of LANGS) {
    if (lang === 'en') continue
    expect(files, lang).toContain(`${lang}.ts`)
    const dictionary = (await import(`../src/i18n/${lang}.ts`)).default as Record<string, string>
    expect(Object.keys(dictionary).sort(), lang).toEqual(Object.keys(en).sort())
    for (const [key, text] of Object.entries(en)) {
      expect(dictionary[key]?.trim(), `${lang} ${key}`).toBeTruthy()
      expect(placeholders(dictionary[key]!), `${lang} ${key}`).toEqual(placeholders(text))
      expect(markup(dictionary[key]!), `${lang} ${key}`).toEqual(markup(text))
    }
  }
})

/** "Website template: {name}" with the colon as each language writes it (Style page, The preview bar) */
const COLON: Record<string, RegExp> = {
  en: /^[^:：]+: \{name\}$/,
  fr: /^[^:：\s]+(?: [^:：\s]+)*\u00a0: \{name\}$/,
  zh: /^[^:：\s]+：\{name\}$/,
  'zh-TW': /^[^:：\s]+：\{name\}$/,
  ja: /^[^:：\s]+：\{name\}$/,
  de: /^[^:：]*[^\s:：]: \{name\}$/,
  es: /^[^:：]*[^\s:：]: \{name\}$/,
  ko: /^[^:：]*[^\s:：]: \{name\}$/,
  pt: /^[^:：]*[^\s:：]: \{name\}$/,
  it: /^[^:：]*[^\s:：]: \{name\}$/,
}

it('the website-template label puts the colon as each language writes it', async () => {
  for (const lang of LANGS) {
    const dictionary = (await import(`../src/i18n/${lang}.ts`)).default as Record<string, string>
    expect(dictionary.websiteTemplateName, lang).toMatch(
      COLON[lang] ?? /^[^:：]*[^\s:：]: \{name\}$/,
    )
  }
})

it('the Use titles name GladOffice untranslated', async () => {
  for (const lang of LANGS) {
    const dictionary = (await import(`../src/i18n/${lang}.ts`)).default as Record<string, string>
    expect(dictionary.useTemplate, lang).toContain('GladOffice')
    expect(dictionary.useWebsiteTemplate, lang).toContain('GladOffice')
    // Start blank in this style: every format's full name, and the section's heading
    for (const [key, text] of Object.entries(dictionary).filter(([k]) => /^start[A-Z]/.test(k)))
      if (key !== 'startBlankHeading') expect(text, `${lang} ${key}`).toContain('GladOffice')
    expect(dictionary.inGladOffice, lang).toContain('GladOffice')
  }
})

/** "Template in use:" ends with the colon as each language writes it */
const END_COLON: Record<string, RegExp> = {
  fr: /[^\s]\u00a0:$/,
  zh: /[^\s]：$/,
  'zh-TW': /[^\s]：$/,
  ja: /[^\s]：$/,
}
/** the short status: the occasion's name in the language's quotation marks */
const QUOTED: Record<string, string> = {
  en: '“{name}”',
  fr: '«\u00a0{name}\u00a0»',
  zh: '“{name}”',
  'zh-TW': '「{name}」',
  ja: '「{name}」',
}

it('the occasion strings put the colon and the quotes as each language writes them', async () => {
  for (const lang of LANGS) {
    const dictionary = (await import(`../src/i18n/${lang}.ts`)).default as Record<string, string>
    expect(dictionary.occasionStyle, lang).toMatch(COLON[lang] ?? /^[^:：]*[^\s:：]: \{name\}$/)
    expect(dictionary.occasionInUse, lang).toMatch(END_COLON[lang] ?? /[^\s:：]:$/)
    if (QUOTED[lang]) expect(dictionary.occasionShort, lang).toBe(QUOTED[lang])
    expect(dictionary.occasionTemplateIn, lang).toMatch(END_COLON[lang] ?? /[^\s:：]:$/)
    for (const key of ['occasionTemplateIn', 'occasionPreviewNamed', 'occasionUseNamed']) {
      expect(dictionary[key], `${lang} ${key}`).toContain('GladOffice')
      expect(dictionary[key], `${lang} ${key}`).toContain('{name}')
    }
    // CJK: no space beside the full-width punctuation or the name
    if (['zh', 'zh-TW', 'ja'].includes(lang))
      for (const [key, text] of Object.entries(dictionary).filter(([k]) =>
        k.startsWith('occasion'),
      ))
        expect(text, `${lang} ${key}`).not.toMatch(
          / [“”「」：（）]|[“”「」：（）] |\{name\} | \{name\}/,
        )
  }
})

/** the Chinese lunar date: the code fills Chinese numerals in Chinese, digits elsewhere */
const LUNAR: Record<string, [string, string]> = {
  zh: ['{month}月{day}', '闰{month}月{day}'],
  'zh-TW': ['{month}月{day}', '閏{month}月{day}'],
  ja: ['{month}月{day}日', '閏{month}月{day}日'],
  ko: ['{month}월 {day}일', '윤{month}월 {day}일'],
}

it('the Chinese lunar date is written as each language writes it', async () => {
  for (const [lang, [plain, leap]] of Object.entries(LUNAR)) {
    const dictionary = (await import(`../src/i18n/${lang}.ts`)).default as Record<string, string>
    expect([dictionary.dayLunar, dictionary.dayLunarLeap], lang).toEqual([plain, leap])
  }
})

it("the prompt note is in every language, the Chinese the owner's own", async () => {
  expect(en.promptNote).toBe(
    'After copying the prompt, paste it into any AI chat, app, or harness (coding tool/agent) to use it.',
  )
  for (const lang of LANGS) {
    const dictionary = (await import(`../src/i18n/${lang}.ts`)).default as Record<string, string>
    expect(dictionary.promptNote?.trim(), lang).toBeTruthy()
    if (lang !== 'en') expect(dictionary.promptNote, lang).not.toBe(en.promptNote)
  }
  const zh = (await import('../src/i18n/zh.ts')).default as Record<string, string>
  expect(zh.promptNote).toBe(
    '复制提示词后，粘贴到任何AI聊天窗口、App、编程工具/智能体/harness中，即可使用。',
  )
})

it('the prompt check line follows the note in every language', async () => {
  expect(en.promptCheck).toBe(
    'Check what AI makes from a prompt before you use it, including whether it infringes anyone’s rights.',
  )
  for (const lang of LANGS) {
    const dictionary = (await import(`../src/i18n/${lang}.ts`)).default as Record<string, string>
    expect(dictionary.promptCheck?.trim(), lang).toBeTruthy()
    if (lang !== 'en') expect(dictionary.promptCheck, lang).not.toBe(en.promptCheck)
  }
  const page = readFileSync(new URL('../src/components/StylePrompt.astro', import.meta.url), 'utf8')
  expect(page.indexOf('prompt-check')).toBeGreaterThan(page.indexOf('prompt-note'))
})

it('the page layout sets the reading direction for Arabic and Hebrew', () => {
  const layout = readFileSync(new URL('../src/layouts/Page.astro', import.meta.url), 'utf8')
  expect(layout).toContain('dir={htmlDir(lang)}')
  for (const lang of LANGS)
    expect(htmlDir(lang), lang).toBe(['ar', 'he'].includes(lang) ? 'rtl' : 'ltr')
})

it('every page language gets its own prompt frame and its own data', async () => {
  const prompts = await buildPrompts(['woodcut'])
  const buckets = buildPromptBuckets(['woodcut'])
  expect([...new Set(Object.keys(buckets).map((k) => k.split('/')[0]))].sort()).toEqual(
    [...LANGS].sort(),
  )
  for (const lang of LANGS) {
    const strings = await ownPromptStrings(lang)
    expect(strings, lang).toBeDefined()
    const text = prompts[lang].woodcut!
    expect(text, lang).not.toContain("Answer in the user's language.")
    expect(text, lang).toContain(`## ${strings!.look}`)
    expect(text, lang).toContain(`## ${strings!.palette}`)
    expect(text, lang).toContain(promptData('woodcut', lang as DataLang | 'zh-TW').summary)
  }
})
