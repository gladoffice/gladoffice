// SPDX-License-Identifier: MIT
// From artboard (MIT, same author as GladOffice); see NOTICE.
import { describe, expect, it } from 'vitest'
import { detectLanguage } from '../scripts/detect-lang.mjs'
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
})

describe('catalog index', () => {
  it('carries derived language, page count and photo-frame count for every template', () => {
    for (const m of index as { id: string; lang?: string; pageCount?: number; photos?: number }[]) {
      expect(typeof m.lang, m.id).toBe('string')
      expect(m.pageCount, m.id).toBeGreaterThanOrEqual(1)
      expect(m.photos, m.id).toBeGreaterThanOrEqual(0)
    }
  })
})
