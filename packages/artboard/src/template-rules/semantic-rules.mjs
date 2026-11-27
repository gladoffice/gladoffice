// SPDX-License-Identifier: Apache-2.0
// Semantic websites (docs/spec/template-semantics.md, Roles and Semantic websites): the role
// vocabulary and the checks of a website page's bands, title, picture alt texts and standard
// pages. Warnings while the templates are relabelled; errors once the pass is done.

// What an element or a page is for: the values of packages/artboard/src/roles.ts, repeated
// here so the validator stays plain JavaScript (src/roles-validate.test.ts keeps them equal).
export const TEXT_ROLES = [
  'title',
  'subtitle',
  'eyebrow',
  'heading',
  'body',
  'list',
  'quote',
  'attribution',
  'stat',
  'stat-label',
  'date',
  'time',
  'location',
  'cta',
  'caption',
  'label',
  'nav',
  'brand',
  'contact',
  'footer',
  'price',
  'name',
  'role-title',
  'page-number',
  'blank',
  'tag',
  'author',
  'lead',
  'legal',
]
export const MEDIA_ROLES = ['picture', 'logo', 'icon', 'chart', 'table', 'video', 'qr']
export const ELEMENT_ROLES = [...TEXT_ROLES, ...MEDIA_ROLES, 'collection', 'item', 'section']
export const DECK_PAGE_ROLES = [
  'title',
  'section',
  'content',
  'two-content',
  'comparison',
  'picture',
  'quote',
  'stats',
  'agenda',
  'team',
  'timeline',
  'closing',
]
export const SITE_PAGE_ROLES = [
  'home',
  'about',
  'services',
  'work',
  'contact',
  'events',
  'article',
  'archive',
  'not-found',
  'other',
]
export const APP_PAGE_ROLES = [
  'onboarding',
  'home',
  'list',
  'detail',
  'form',
  'profile',
  'settings',
  'other',
]
export const SECTION_KINDS = [
  'nav',
  'hero',
  'features',
  'gallery',
  'testimonial',
  'pricing',
  'team',
  'faq',
  'cta',
  'contact',
  'footer',
  'intro',
  'posts',
  'article',
  'newsletter',
]

/** every element under `els`, depth first */
function* walk(els) {
  for (const el of Array.isArray(els) ? els : []) {
    yield el
    if (el?.type === 'group') yield* walk(el.children)
  }
}

/** an element with a text or media role, here or inside */
const hasContent = (el) => [...walk([el])].some((e) => CONTENT.has(e?.role))
const CONTENT = new Set([...TEXT_ROLES, ...MEDIA_ROLES])

/** a top-level element that is a band: a group with content (a divider is decoration) */
const isBand = (el) =>
  el?.type === 'group' &&
  el.deco === undefined &&
  !el.hidden &&
  !MEDIA_ROLES.includes(el.role) &&
  hasContent(el)
/** a page's bands top to bottom (a header drawn over the hero is stored last but comes first) */
const bandsOf = (els) =>
  (Array.isArray(els) ? els : []).filter(isBand).sort((a, b) => a.y - b.y || a.height - b.height)

/** the kind of a band, or of the first section group inside it (a nav nested in the hero) */
function kindsIn(band) {
  const kinds = []
  for (const el of walk([band])) if (el?.role === 'section' && el.section) kinds.push(el.section)
  return kinds
}

/**
 * A picture's `alt` belongs to an image (an error elsewhere); the semantic checks of a website
 * page are warnings (`code: 'semantics'`), one per page and rule.
 */
export function semanticErrors(el, where) {
  if (el.alt === undefined) return []
  if (el.type !== 'image') return [`${where}: alt is for pictures`]
  if (typeof el.alt !== 'string' || el.alt.length > 250)
    return [`${where}: alt must be a string of at most 250 characters`]
  return []
}

/**
 * The semantic checks of a website template's pages (template-semantics.md, Semantic websites,
 * Checks): errors; the alt text checks are notes (`code: 'semantics'`) until every picture has
 * its alt text (tools/alt-texts.mjs).
 */
export function semanticChecks(pages, errors, warnings) {
  const warn = (message) => errors.push(message)
  const note = (message) => warnings.push({ code: 'semantics', message })
  const count = { article: 0, archive: 0 }
  pages.forEach((p, i) => {
    if (p.role === 'article' || p.role === 'archive') count[p.role]++
    const bands = bandsOf(p.elements)
    const unkinded = bands.filter((b) => !(b.role === 'section' && b.section)).length
    if (unkinded) warn(`page ${i}: ${unkinded} band(s) without a section kind`)
    // the header is the first band (or inside it), the footer the last; a page without them
    // is a design to finish (a note)
    const navAt = bands.findIndex((b) => kindsIn(b).includes('nav'))
    if (navAt > 0) warn(`page ${i}: the nav band is not first`)
    if (bands.length && navAt < 0) note(`page ${i}: no nav band`)
    const footAt = bands.findIndex((b) => kindsIn(b).includes('footer'))
    if (footAt >= 0 && footAt !== bands.length - 1) warn(`page ${i}: the footer band is not last`)
    if (bands.length && footAt < 0) note(`page ${i}: no footer band`)
    let titles = 0
    let noAlt = 0
    let decoAlt = 0
    const kinds = []
    for (const el of walk(p.elements)) {
      if (el?.role === 'title') titles++
      if (el?.role === 'section' && el.section) kinds.push(el)
      if (el?.type !== 'image') continue
      if (el.role === 'picture' && !el.alt?.trim()) noAlt++
      if (el.role === undefined && el.alt) decoAlt++
    }
    if (titles !== 1) warn(`page ${i}: ${titles} titles, a page has exactly one`)
    if (noAlt) note(`page ${i}: ${noAlt} picture(s) without alt text`)
    if (decoAlt) note(`page ${i}: ${decoAlt} decorative picture(s) with alt text`)
    const article = kinds.filter((s) => s.section === 'article')
    if (p.role === 'article') {
      const roles =
        article.length === 1 ? new Set([...walk([article[0]])].map((e) => e?.role)) : null
      if (!roles?.has('title') || !roles.has('body'))
        warn(`page ${i}: an article page has one article band with a title and body`)
    }
    const posts = kinds.filter((s) => s.section === 'posts')
    if (
      p.role === 'archive' &&
      !posts.some((s) => [...walk(s.children)].some((e) => e?.role === 'collection'))
    )
      warn(`page ${i}: a list page has a posts band with a collection`)
    for (const band of posts)
      for (const item of walk(band.children)) {
        if (item?.role !== 'item') continue
        const roles = new Set([...walk(item.children)].map((e) => e?.role))
        if (!roles.has('heading') || !(roles.has('date') || roles.has('time')))
          warn(`page ${i}: a post card "${item.id}" needs a heading and a date`)
      }
  })
  for (const role of ['article', 'archive'])
    if (count[role] > 1) warn(`${count[role]} ${role} pages, a website has at most one`)
}
