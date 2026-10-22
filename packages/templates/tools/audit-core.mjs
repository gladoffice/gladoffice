// SPDX-License-Identifier: MIT
// From artboard (MIT, same author as GladOffice); see NOTICE.
/**
 * Quality checks the validator cannot see (lessons from past batches). Pure:
 * the CLI (tools/audit.mjs) supplies the font catalog and the name index.
 *   auditTemplate(t, { fonts: Map<family, { w, s: Set, i }>, names: Map<lowerName, slug[]> })
 *   → [{ slug, level: 'warn', rule, where, detail }]
 */

// letters only Vietnamese uses (â/ê/ô are French/Portuguese, ă Romanian, đ Croatian — not here)
const VIETNAMESE = /[ơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/
const LATIN_EXT = /[ăĂđĐșțȘȚğışĞİŞąęłńśźżĄĘŁŃŚŹŻčďěňřšťůžČĎĚŇŘŠŤŮŽőűŐŰ]/
const TRADITIONAL_ONLY =
  /[們個這來時說為會學國過還對開發經後點從動實現與關體當張種將應頭見長問題電話車門書馬鳥魚雲風飛龍東臺灣廣樂萬歲禮義愛聽讀寫]/
const ARABIC = /\p{Script=Arabic}/u
const DINGBATS = /[✀-➿]|\p{Emoji_Presentation}/u
const FIRST_ARTWORK_SLOT = 2262

function texts(els, out = []) {
  for (const el of els) {
    if (el.type === 'text') out.push(el)
    else if (el.type === 'group') texts(el.children, out)
  }
  return out
}

function filledImages(els) {
  let n = 0
  for (const el of els) {
    if (el.type === 'image' && el.src) n++
    else if (el.type === 'group') n += filledImages(el.children)
  }
  return n
}

/** page ids the elements link to */
function linksTo(els, out = []) {
  for (const el of els) {
    if (el.link?.page) out.push(el.link.page)
    if (el.type === 'group') linksTo(el.children, out)
  }
  return out
}

export function auditTemplate(t, { fonts, names }) {
  const out = []
  const warn = (rule, where, detail) => out.push({ slug: t.id, level: 'warn', rule, where, detail })

  t.pages.forEach((page, pi) => {
    for (const el of texts(page.elements)) {
      const where = `page${pi}#${el.id}`
      const font = fonts.get(el.fontFamily)
      const subsets = font?.s ?? new Set()
      const sample = `"${String(el.text).slice(0, 24)}"`
      // a weight the family ships, or one a variable face's weight axis covers (AUTHORING.md, Fonts)
      const covered = (font?.r ?? []).some(([lo, hi]) => lo < hi && lo <= el.fontWeight && el.fontWeight <= hi)
      if (font && !font.w.includes(el.fontWeight) && !covered)
        warn(
          'font-weight',
          where,
          `${el.fontFamily} ${el.fontWeight} — ships ${font.w.join('/')}${font.r?.length ? `, variable ${font.r.map((x) => x.join('–')).join(', ')}` : ''}`,
        )
      const lower = String(el.text).toLowerCase()
      if (VIETNAMESE.test(lower) && !subsets.has('vietnamese'))
        warn('vietnamese', where, `${el.fontFamily} has no vietnamese subset: ${sample}`)
      // the vietnamese subset also carries ă and đ, so Vietnamese text needs no latin-ext
      const latinExtText = subsets.has('vietnamese') ? el.text.replace(/[ăĂđĐ]/g, '') : el.text
      if (LATIN_EXT.test(latinExtText) && !subsets.has('latin-ext'))
        warn('latin-ext', where, `${el.fontFamily} has no latin-ext subset: ${sample}`)
      if (/\p{Script=Bengali}/u.test(el.text) && !subsets.has('bengali'))
        warn('bengali', where, `${el.fontFamily} cannot render Bengali: ${sample}`)
      if (/\p{Script=Tamil}/u.test(el.text) && !subsets.has('tamil'))
        warn('tamil', where, `${el.fontFamily} cannot render Tamil: ${sample}`)
      if (ARABIC.test(el.text) && el.letterSpacing)
        warn('arabic-spacing', where, `letterSpacing ${el.letterSpacing} breaks Arabic joining`)
      if (el.text.includes('・') && !subsets.has('japanese') && !subsets.has('chinese-simplified'))
        warn(
          'nakaguro',
          where,
          `"・" in ${el.fontFamily} — use "·" (U+00B7) outside Japanese fonts`,
        )
      if (DINGBATS.test(el.text) && !subsets.has('emoji'))
        warn(
          'dingbats',
          where,
          `dingbat/emoji in ${el.fontFamily} renders as tofu or a fallback: ${sample}`,
        )
    }
  })

  const zh = t.i18n?.zh
  if (zh) {
    const zhText = [zh.name, ...(zh.tags ?? []), zh.description ?? ''].join(' ')
    const hits = [...new Set(zhText.match(new RegExp(TRADITIONAL_ONLY, 'g')) ?? [])]
    if (hits.length)
      warn(
        'zh-simplified',
        'i18n.zh',
        `Traditional-only characters ${hits.join('')} — i18n.zh is Simplified`,
      )
  }

  if (t.category === 'presentation' && (t.pages.length < 4 || t.pages.length > 8))
    warn('deck-pages', 'pages', `${t.pages.length} pages — decks should have 4–8`)

  const multi = t.pages.length > 1
  if (t.category === 'website') {
    const tooShort = t.pages.filter((p) => (p.height ?? t.height) < 2000).length
    if (t.width !== 1440 || tooShort)
      warn(
        'site-format',
        'pages',
        `websites are 1440 wide with pages ≥ 2000 tall (width ${t.width}, ${tooShort} short page(s))`,
      )
    const home = t.pages[0]
    if (multi && !linksTo(home.elements).some((id) => id !== home.id))
      warn('site-links', 'page0', 'the home page has no navigation links to the other pages')
  }
  if ((t.category === 'website' || t.category === 'mobile-app') && multi) {
    const unnamed = t.pages.map((p, i) => (p.name ? null : i + 1)).filter(Boolean)
    if (unnamed.length) warn('page-names', 'pages', `page(s) ${unnamed.join(', ')} have no name`)
  }

  const same = (names.get(String(t.name).toLowerCase()) ?? []).filter((s) => s !== t.id)
  if (same.length) warn('duplicate-name', 'name', `"${t.name}" is also used by ${same.join(', ')}`)

  const slot = Number(/-g(\d+)$/.exec(t.id)?.[1] ?? 0)
  if (slot >= FIRST_ARTWORK_SLOT && !t.pages.some((p) => filledImages(p.elements) > 0))
    warn('no-artwork', 'pages', 'new templates ship at least one asset: image (see IMAGES.md)')

  return out
}
