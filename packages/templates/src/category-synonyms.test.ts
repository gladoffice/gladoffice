// SPDX-License-Identifier: MIT
// From the design editor (MIT, same author as GladOffice); see NOTICE.
import { describe, expect, it } from 'vitest'
import { TEMPLATE_CATEGORIES } from './categories'
import { CATEGORY_SYNONYMS } from './category-synonyms'

describe('category synonyms', () => {
  it('cover every category with at least 25 terms', () => {
    for (const c of TEMPLATE_CATEGORIES)
      expect(CATEGORY_SYNONYMS[c.id]?.length ?? 0, c.id).toBeGreaterThanOrEqual(25)
  })
  it('contain the key cross-language sentinels', () => {
    const has = (id: keyof typeof CATEGORY_SYNONYMS, ...terms: string[]) =>
      terms.forEach((t) => {
        expect(CATEGORY_SYNONYMS[id], `${id}:${t}`).toContain(t)
      })
    has(
      'presentation',
      'ppt',
      'slides',
      'deck',
      'diapositivas',
      'スライド',
      'презентация',
      '幻灯片',
      'folien',
    )
    has('website', 'landing page', 'sitio web', 'ウェブサイト', 'веб-сайт', '网站', 'webseite')
    has('mobile-app', 'app', 'ui', 'aplicación', 'アプリ', '앱', 'приложение', '应用')
    has('resume', 'cv', 'currículum', 'lebenslauf', '履歴書', '이력서', 'резюме', '简历')
    has('social-post', 'instagram', 'post', 'publicación', '投稿', '게시물', 'пост')
  })
  it('are lowercase and unique per category', () => {
    for (const [id, list] of Object.entries(CATEGORY_SYNONYMS)) {
      expect(new Set(list).size, id).toBe(list.length)
      for (const t of list) expect(t, id).toBe(t.toLowerCase())
    }
  })
})
