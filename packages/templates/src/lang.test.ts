// SPDX-License-Identifier: MIT
// From the design editor (MIT, same author as GladOffice); see NOTICE.
import { describe, expect, it } from 'vitest'
import {
  detectLanguage,
  detectTemplateLanguage,
  documentLanguage,
  templateText,
} from '../scripts/detect-lang.mjs'
import { readFamilies, readTemplate } from '../scripts/build-translations.mjs'
import { TEST_INDEX as index } from './test-catalog'

describe('template language detection', () => {
  it.each([
    ['Join us for a night of music and good food with your friends', 'en'],
    ['Rejoignez-nous pour une soirée de musique avec vos amis dans le jardin', 'fr'],
    ['Únete a nosotros para una noche de música con tus amigos en el jardín', 'es'],
    ['Komm vorbei und feiere mit uns den Tag der offenen Tür für die ganze Familie', 'de'],
    ['Vieni con noi per una serata di musica e buon cibo nel giardino della nonna', 'it'],
    ['Venha comemorar conosco uma noite de música no jardim da nossa cooperativa', 'pt'],
    ['春节快乐，万事如意', 'zh'],
    ['いらっしゃいませ、新しいカフェがオープンしました', 'ja'],
    ['새해 복 많이 받으세요', 'ko'],
    ['مرحبا بكم في معرض الكتاب السنوي', 'ar'],
    ['חג חנוכה שמח לכל המשפחה', 'he'],
    ['Добро пожаловать на наш весенний фестиваль', 'ru'],
    ['สวัสดีปีใหม่ ขอให้มีความสุข', 'th'],
    ['नमस्ते, हमारे वार्षिक उत्सव में आपका स्वागत है', 'hi'],
    ['Chào mừng bạn đến với quán cà phê của chúng tôi', 'vi'],
  ])('%s → %s', (text, lang) => {
    expect(detectLanguage(text)).toBe(lang)
  })

  it('ignores emails and URLs ("studio.com" is not Portuguese)', () => {
    expect(
      detectLanguage(
        'Mira Holt · Product designer · mira@northbound.com · northbound.com/work · Portfolio reviews every week',
      ),
    ).toBe('en')
  })

  it('falls through to the script with enough text (Hebrew card, short English address)', () => {
    expect(detectLanguage('נועה זהב צורפת · תל אביב Dizengoff 118')).toBe('he')
  })

  it('returns und when there is nothing to judge', () => {
    expect(detectLanguage('2026 · 01')).toBe('und')
  })

  it('recognizes Japanese with sparse kana and Japanese kanji forms', () => {
    expect(detectLanguage('東京都千代田区神田神保町'.repeat(10) + 'の')).toBe('ja')
    expect(detectLanguage('ｺｰﾋｰ')).toBe('ja')
    expect(detectLanguage('黒葉 自家焙煎 珈琲')).toBe('ja')
    expect(detectLanguage('静月歯科')).toBe('ja')
    expect(detectLanguage('新茶上市・每日开放')).toBe('zh')
    expect(detectLanguage('黑葉 自家烘焙 咖啡')).toBe('zh')
    expect(
      detectLanguage(
        templateText(readTemplate('photo-collage-local1000-kissaten-showa-cafe-g20478')),
      ),
    ).toBe('ja')
  })

  it('uses declared language and Japanese fonts on Han text', () => {
    const families = readFamilies()
    const t = readTemplate('logo-kasumi-woven-whisk-g7008')
    expect(detectTemplateLanguage(t, families)).toBe('ja')
    expect(detectTemplateLanguage({ ...t, lang: 'ja-JP' }, {})).toBe('ja')
    expect(detectTemplateLanguage({ ...t, lang: 'zh-TW' }, families)).toBe('zh')
    expect(detectTemplateLanguage({ ...t, lang: 'zh-CN' }, families)).toBe('zh')
    expect(detectTemplateLanguage({ ...t, lang: 'en' }, families)).toBe('en')
    const grouped = {
      pages: [
        {
          elements: [
            { type: 'group', children: [{ type: 'text', text: '霞茶寮', fontFamily: 'Yuji Mai' }] },
          ],
        },
      ],
    }
    expect(detectTemplateLanguage(grouped, families)).toBe('ja')
    grouped.pages[0]!.elements[0]!.children[0]!.text = 'Join us for a night of music'
    expect(detectTemplateLanguage(grouped, families)).toBe('en')
  })

  it('a pan-CJK family on Chinese text does not make it Japanese', () => {
    const families = readFamilies()
    for (const fontFamily of ['GladOffice WenKai GB', 'Resource Han Rounded CN']) {
      const t = { pages: [{ elements: [{ type: 'text', text: '云南步行月历', fontFamily }] }] }
      expect(detectTemplateLanguage(t, families), fontFamily).toBe('zh')
    }
  })
})

describe('catalog index', () => {
  it('the catalogue identifies the Kanji-heavy Japanese templates', () => {
    for (const id of [
      'business-card-coffee-roastery-swiss-international-g553',
      'business-card-kuroba-roast-dial-g13021',
      'business-card-local1000-wagashi-hanagoromo-g20764',
      'business-card-seitodo-night-bookplate-g13124',
      'logo-kasumi-woven-whisk-g7008',
      'logo-local1000-dental-clinic-gritty-textured-g20690',
    ]) {
      expect(detectTemplateLanguage(readTemplate(id), readFamilies()), id).toBe('ja')
      expect(index.find((m) => m.id === id)?.lang, id).toBe('ja')
    }
  })

  it('carries derived language, page count and photo-frame count for every template', () => {
    for (const m of index as { id: string; lang?: string; pageCount?: number; photos?: number }[]) {
      expect(typeof m.lang, m.id).toBe('string')
      expect(m.pageCount, m.id).toBeGreaterThanOrEqual(1)
      expect(m.photos, m.id).toBeGreaterThanOrEqual(0)
    }
  })
})

describe('documentLanguage (the language an HTML export declares)', () => {
  it('is the language of the text, whatever the interface language', () => {
    expect(documentLanguage('春节快乐，万事如意，欢迎光临我们的新店', 'en')).toEqual({
      lang: 'zh',
      dir: 'ltr',
    })
    expect(documentLanguage('مرحبا بكم في معرض الكتاب السنوي', 'en')).toEqual({
      lang: 'ar',
      dir: 'rtl',
    })
    expect(documentLanguage('Join us for a night of music and good food', 'fr')).toEqual({
      lang: 'en',
      dir: 'ltr',
    })
  })

  it('falls back to the interface language when the text cannot tell', () => {
    expect(documentLanguage('2026 · 01', 'he')).toEqual({ lang: 'he', dir: 'rtl' })
    expect(documentLanguage('', 'fr')).toEqual({ lang: 'fr', dir: 'ltr' })
  })

  it("keeps the interface language's region or script when it narrows the text's language", () => {
    expect(documentLanguage('春节快乐，万事如意，欢迎光临我们的新店', 'zh-TW').lang).toBe('zh-TW')
    expect(documentLanguage('Join us for a night of music and good food', 'en-GB').lang).toBe(
      'en-GB',
    )
  })

  it('reads only the start of a long text', () => {
    const text = 'Join us for a night of music and good food. '.repeat(200) + '春'.repeat(100_000)
    expect(documentLanguage(text, 'fr').lang).toBe('en')
  })
})
