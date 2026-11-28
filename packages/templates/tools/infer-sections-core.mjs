// SPDX-License-Identifier: MIT
import {
  MEDIA_ROLES,
  SECTION_KINDS,
  SITE_PAGE_ROLES,
  TEXT_ROLES,
} from '../scripts/validate-rules.mjs'
import { guardedEdit } from './delivery/jobs-core.mjs'
import { writeRoles } from './infer-roles-core.mjs'
import { setAt, valueAt } from './lib/json-text-edit.mjs'

/** @import { Inference, SectionEdit, WebsiteTemplate, TemplateElement, TemplatePage } from './infer-sections-core.mjs' */
/** @typedef {{ el: TemplateElement, path: number[], y: number, insideItem: boolean, children: BandNode[] }} BandNode */
/** @typedef {{ kind: string, conf: number, alternative?: string }} Guess */
/** @typedef {{ source: string, template: WebsiteTemplate, edits: SectionEdit[], seen: Set<string> }} LabelPlan */

const contentRoles = new Set([...TEXT_ROLES, ...MEDIA_ROLES])
const isWebsite = (template) => template.category.startsWith('website')
const hasStage = (page) => 'stage' in page
const isTitle = (role) => role === 'title' || role === 'heading'
/** @type {ReadonlySet<TemplateElement['role']>} */
const footerRoles = new Set(['footer', 'legal', 'contact', 'nav'])
/** @type {ReadonlySet<TemplateElement['role']>} */
const contactRoles = new Set(['contact', 'location'])

/** Build paths and page-space offsets, omitting decoration subtrees. @returns {BandNode[]} */
function bandNodes(
  /** @type {TemplateElement[]} */ elements,
  path = /** @type {number[]} */ ([]),
  y = 0,
  insideItem = false,
) {
  return elements.flatMap((el, index) => {
    if (el.deco) return []
    const nodePath = [...path, index]
    const top = y + (el.y ?? 0)
    return [
      {
        el,
        path: nodePath,
        y: top,
        insideItem,
        children: bandNodes(el.children ?? [], nodePath, top, insideItem || el.role === 'item'),
      },
    ]
  })
}

/** @param {BandNode[]} nodes @param {readonly BandNode[]} [skip] @returns {Generator<BandNode>} */
function* walk(nodes, skip = []) {
  for (const node of nodes) {
    if (skip.includes(node)) continue
    yield node
    yield* walk(node.children, skip)
  }
}

const isGroup = ({ el }) => el.type === 'group'
const isForm = ({ el }) => el.type === 'form'
const isMap = ({ el }) =>
  el.type === 'map' ||
  (el.type === 'embed' && /(?:maps|openstreetmap)/i.test(el.host ?? el.src ?? '')) ||
  /(?:\/maps(?:\/|$)|maps\.app\.goo\.gl|maps\.apple\.com|openstreetmap\.org)/i.test(
    el.link?.url ?? '',
  )
const hasContent = (node) => contentRoles.has(node.el.role) || isForm(node) || isMap(node)
const isBand = (node) => isGroup(node) && [...walk(node.children)].some(hasContent)

/** Texts of the band's top 220 px, where a header sits. */
const topTexts = (/** @type {BandNode} */ band, /** @type {BandNode[]} */ nodes) =>
  nodes.filter(({ el, y }) => el.type === 'text' && y >= band.y && y - band.y <= 220)

/** The header's rule: the brand and at least two links in the band's top 220 px. */
const hasHeaderTexts = (top) =>
  top.some(({ el }) => el.role === 'brand') && top.filter(({ el }) => el.role === 'nav').length >= 2

/** A bar of at least two links, perhaps with a brand or logo and a button, is a header too. */
const isLinkBar = (/** @type {BandNode[]} */ texts) =>
  texts.filter(({ el }) => el.role === 'nav').length >= 2 &&
  texts.every(({ el }) => ['nav', 'brand', 'logo', 'cta'].includes(el.role ?? ''))

/** The roles of a footer's texts: the small print, the contacts and the brand. */
const footerTextRoles = new Set([
  ...footerRoles,
  ...['brand', 'logo', 'location', 'time', 'date', 'label', 'caption', 'cta'],
])

/** The footer's rule: small print among texts that belong to a footer. */
const hasFooterTexts = (/** @type {BandNode[]} */ texts) =>
  texts.some(({ el }) => el.role === 'legal' || el.role === 'footer') &&
  texts.every(({ el }) => footerTextRoles.has(el.role ?? ''))

/**
 * A group of a band that the rule picks as the band's header or footer, while other content
 * stays in the band (otherwise the band itself is the header or footer). The outermost group
 * is taken, so its background decoration stays inside.
 */
function nestedGroup(
  /** @type {BandNode} */ band,
  /** @type {(texts: BandNode[]) => boolean} */ matches,
) {
  const search = (/** @type {BandNode[]} */ nodes) => {
    for (const node of nodes) {
      const texts = [...walk(node.children)].filter(({ el }) => el.type === 'text')
      if (isGroup(node) && matches(texts) && [...walk(band.children, [node])].some(hasContent))
        return node
      const deeper = search(node.children)
      if (deeper) return deeper
    }
    return undefined
  }
  return search(band.children)
}

/**
 * The page's header: an authored nav section in the first band, or, when the page has no nav
 * section, the first band's nested group with the brand and links and no title. A first band
 * labelled nav that holds the title is the hero with its header inside: the same group search
 * applies, unless another nav section exists.
 */
function nestedHeader(/** @type {BandNode} */ first, /** @type {BandNode[]} */ roots) {
  const authored = [...walk(first.children)].find(
    (node) => node.el.section === 'nav' && isBand(node),
  )
  const navs = [...walk(roots)].filter(({ el }) => el.section === 'nav')
  const holdsTitle =
    first.el.section === 'nav' && [...walk(first.children)].some(({ el }) => el.role === 'title')
  if (authored || (holdsTitle ? navs.some((node) => node !== first) : navs.length)) return authored
  return nestedGroup(
    first,
    (texts) =>
      hasHeaderTexts(topTexts(first, texts)) && !texts.some(({ el }) => el.role === 'title'),
  )
}

/** The page's footer: an authored footer section in the last band, or, when the page has no
 * footer section, the last band's nested group of small print and contacts. */
function nestedFooter(/** @type {BandNode} */ last, /** @type {BandNode[]} */ roots) {
  const authored = [...walk(last.children)].find(
    (node) => node.el.section === 'footer' && isBand(node),
  )
  if (authored || [...walk(roots)].some(({ el }) => el.section === 'footer')) return authored
  return nestedGroup(last, hasFooterTexts)
}

/**
 * Band groups in visual order, with the header and footer groups that sit inside the first and
 * last band as bands of their own (`nested` lists each host and the group taken out of it;
 * `demoted` holds a first band authored as nav that is the hero of its header).
 * Bands that start at the same height come shortest first: a header drawn over a hero
 * precedes it.
 */
function pageBands(/** @type {BandNode[]} */ roots, viewportHeight) {
  let bands = roots.filter(isBand)
  const [outer] = bands
  if (bands.length === 1 && (outer.el.height ?? 0) > 1.5 * viewportHeight) {
    const frames = outer.children.filter(isBand)
    const headed = frames.filter((frame) =>
      [...walk(frame.children)].some(({ el }) => el.type === 'text' && isTitle(el.role)),
    )
    if (headed.length >= 2) bands = frames
  }
  bands.sort((a, b) => a.y - b.y || (a.el.height ?? 0) - (b.el.height ?? 0))
  const first = bands[0]
  const last = bands.at(-1)
  const nav = first && nestedHeader(first, roots)
  // a one-band page holds everything in its only band: nothing in it is a footer of its own
  const foot = last && last !== first && nestedFooter(last, roots)
  /** @type {Map<BandNode, BandNode[]>} */
  const nested = new Map()
  if (nav) nested.set(first, [nav])
  const demoted = new Set(
    nav && first.el.section === 'nav' && nav.el.section !== 'nav' ? [first] : [],
  )
  if (foot) nested.set(last, [...(nested.get(last) ?? []), foot])
  return { bands: [...(nav ? [nav] : []), ...bands, ...(foot ? [foot] : [])], nested, demoted }
}

/** A text box's paragraphs retain line breaks and the order of its runs. */
function textOf(/** @type {TemplateElement} */ element) {
  return element.paragraphs?.length
    ? element.paragraphs.map(({ runs }) => runs.map(({ text }) => text).join('')).join('\n')
    : String(element.text ?? '')
}

const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu
const segmenter = new Intl.Segmenter('en', { granularity: 'word' })
function words(text) {
  const characters = text.match(cjk)?.length ?? 0
  let count = characters / 2
  for (const segment of segmenter.segment(text.replace(cjk, ' '))) {
    if (segment.isWordLike) count++
  }
  return count
}

const questionMark = /[?？؟;;؛]$/u
/** Count a heading once when body text follows it before the next heading. */
function headingBodyPairs(texts, matchesHeading) {
  let count = 0
  let heading = false
  for (const { el } of texts) {
    if (isTitle(el.role)) heading = matchesHeading(el)
    else if (el.role === 'body' && heading) {
      count++
      heading = false
    }
  }
  return count
}

const signup =
  /\b(?:subscrib(?:e[sd]?|ing)|newsletters?|sign[\s-]*up|mailing\s+lists?|inbox(?:es)?|infolettres?|lettres?\s+d[’']information|listes?\s+de\s+diffusion|bo[îi]tes?\s+de\s+r[ée]ception|s[’'](?:abonner|inscrire)|abonnez-vous|inscrivez-vous|suscr[íi]b(?:ete|ase|irse|ir)|suscripci[óo]n|bolet[íi]n(?:es)?|listas?\s+de\s+(?:correo|distribuci[óo]n)|bandejas?\s+de\s+entrada|inscr[íi]b(?:ete|ase|irse)|reg[íi]strate|registrarse)\b|订阅|訂閱|电子报|電子報|邮件列表|郵件列表|收件[箱匣]|报名|報名|注册|註冊|購読|ニュースレター|メールマガジン|メルマガ|メール配信|メーリングリスト|受信(?:トレイ|箱)|登録する|(?:配信|メール)登録|申し込[むみ]|뉴스레터|구독|가입|신청|메일링\s*리스트|받은\s*(?:편지|메일)함/iu
const emailCue =
  /[@＠]|\b(?:e[\s-]?mail|courriels?|adresses?\s+[ée]lectroniques?|courriers?\s+[ée]lectroniques?|mél|correos?(?:\s+electr[óo]nicos?)?)\b|[邮郵](?:箱|件(?!列表))|電郵|メール(?!マガジン|ング)|電子郵便|전자\s*우편|메일(?!링)/iu
const fieldPlaceholder =
  /^(?:\[[^\]\n]+\]|\{[^}\n]+\}|_{3,}|\.{3,}|…|your\s+address|(?:enter|type)\s+(?:(?:your\s+)?address|here))$/iu

/** Items may sit directly in a collection or inside its role-less layout groups. */
function* collectionItems(/** @type {BandNode[]} */ nodes) {
  for (const node of nodes) {
    const { el, children } = node
    if (el.role === 'item') yield node
    else if (isGroup(node) && !el.role && (el.autoLayout || el.scaleContent))
      yield* collectionItems(children)
  }
}

function hasFeatureItems(/** @type {BandNode} */ collection) {
  const items = [...collectionItems(collection.children)]
  return (
    items.length >= 3 &&
    items.every((item) =>
      [...walk(item.children)].some(({ el }) => el.role === 'heading' || el.role === 'picture'),
    )
  )
}

/** Apply the first matching rule. Lower-confidence guesses also name the closest alternative. */
function bandGuess(/** @type {BandNode} */ band, /** @type {BandNode[]} */ nodes, first, last) {
  const texts = nodes.filter(({ el }) => el.type === 'text')
  const has = (role) => texts.some(({ el }) => el.role === role)
  const hasTitle = has('title')
  if (first && (hasHeaderTexts(topTexts(band, texts)) || isLinkBar(texts)))
    return { kind: 'nav', conf: 0.99 }
  if (last && !hasTitle && texts.some(({ el }) => footerRoles.has(el.role)))
    return { kind: 'footer', conf: 0.99 }
  if (hasTitle) return { kind: 'hero', conf: 0.95 }
  const content = nodes.filter(hasContent)
  if (content.filter((n) => contactRoles.has(n.el.role) || isMap(n)).length > content.length / 2)
    return { kind: 'contact', conf: 0.9 }
  const controls = nodes.filter(isForm)
  if (controls.length <= 3 && controls.some(({ el }) => el.control === 'email'))
    return { kind: 'newsletter', conf: 0.9 }
  if (controls.length) return { kind: 'contact', conf: 0.9 }

  const headings = texts.filter(({ el }) => el.role === 'heading').length
  const collections = nodes.filter(({ el }) => el.role === 'collection')
  if (band.el.role === 'collection') collections.unshift(band)
  if (!first && !last && headings <= 2 && !collections.length) {
    const copy = texts.map(({ el }) => textOf(el))
    if (
      copy.some((text) => signup.test(text)) &&
      copy.some((text) => emailCue.test(text) || fieldPlaceholder.test(text.trim()))
    )
      return { kind: 'newsletter', conf: 0.85 }
  }

  const itemRoles = nodes
    .filter((n) => n.el.role === 'item')
    .map(
      (item) =>
        new Set(
          [...walk(item.children)].filter(({ el }) => el.type === 'text').map(({ el }) => el.role),
        ),
    )
  if (itemRoles.some((roles) => roles.has('price'))) return { kind: 'pricing', conf: 0.9 }
  if (has('quote') && (has('attribution') || has('name'))) return { kind: 'testimonial', conf: 0.9 }
  if (itemRoles.some((roles) => roles.has('name') && roles.has('role-title')))
    return { kind: 'team', conf: 0.9 }
  const questions = headingBodyPairs(texts, (el) => questionMark.test(textOf(el).trim()))
  if (questions >= 3) return { kind: 'faq', conf: 0.9 }

  if (collections.some(hasFeatureItems)) return { kind: 'features', conf: 0.85 }
  if (
    !collections.length &&
    headings >= 3 &&
    headingBodyPairs(
      texts.filter(({ insideItem }) => !insideItem),
      (el) => el.role === 'heading',
    ) >= 3
  )
    return { kind: 'features', conf: 0.8 }

  const pictures = nodes.filter(({ el }) => el.role === 'picture').length
  if (pictures >= 3 && texts.length <= 2 * pictures) return { kind: 'gallery', conf: 0.85 }
  const body = texts.filter(({ el }) => el.role === 'body')
  const hasCta = has('cta')
  if (headings === 1 && body.length <= 2 && hasCta) return { kind: 'cta', conf: 0.85 }
  if (headings && !collections.length) {
    const bodyWords = body.reduce((n, { el }) => n + words(textOf(el)), 0)
    if (headings === 1 && bodyWords >= 60 && pictures <= 1 && !hasCta)
      return { kind: 'intro', conf: 0.8 }
    if (bodyWords >= 120) return { kind: 'intro', conf: 0.7, alternative: 'features' }
  }
  const alternative = questions
    ? 'faq'
    : pictures >= 2
      ? 'gallery'
      : headings && hasCta
        ? 'cta'
        : 'intro'
  return { kind: 'features', conf: 0.6, alternative }
}

const copyright =
  /©|\(\s*c\s*\)|\bcopyright\b|all rights reserved|droits (?:d[’']auteur|réservés)|derechos (?:de autor|reservados)|direitos (?:autorais|reservados)|diritti riservati|diritto d[’']autore|urheberrecht|alle rechte vorbehalten|auteursrecht|alle rechten voorbehouden|prawa autorskie|veškerá práva vyhrazena|авторское право|все права защищены|telif hakkı|hak cipta|bản quyền|ลิขสิทธิ์|कॉपीराइट|حقوق (?:الطبع|النشر)|جميع الحقوق محفوظة|זכויות יוצרים|כל הזכויות שמורות|版权|版權|著作権|저작권/iu
const yearRange = /(?:18|19|20)\d{2}\s*[-‐‑‒–—−~～]\s*(?:18|19|20)\d{2}/u

function lastTextRow(nodes) {
  const texts = nodes.filter(({ el }) => el.type === 'text')
  const lastRow = Math.max(...texts.map(({ y }) => y))
  return texts.filter(({ y }) => y >= lastRow - 8)
}

function isCopyright(/** @type {TemplateElement} */ el, lastRow) {
  if (el.type !== 'text' || el.role !== 'footer') return false
  const text = textOf(el)
  if (copyright.test(text)) return true
  const lastLine = text.trim().split('\n').at(-1) ?? ''
  return lastRow && yearRange.test(lastLine) && /\p{L}{2}/u.test(lastLine.replace(yearRange, ''))
}

// Match whole words in spaced scripts and phrases in East Asian page names.
/** @type {[string, string, RegExp][]} */
const pageKeywords = [
  [
    'events',
    'programme|program|schedule|lineup|line up|fixtures|calendar|events|sessions|festival days|programm|veranstaltungen|programa|horario|calendario|eventos|evenements|calendrier|jadwal',
    /日程|节目|節目|活動|活动|行事|イベント|일정/u,
  ],
  [
    'about',
    'about|story|people|team|history|mission|a propos|equipe|histoire|uber uns|historia|equipo|sobre nosotros|tentang kami',
    /关于|關於|团队|團隊|沿革|私たちについて|소개/u,
  ],
  [
    'services',
    'services|classes|workshops|menu|prices|pricing|rates|offer|courses|leistungen|preise|kurse|cours|tarifs|ateliers|servicios|clases|talleres|precios|cursos|layanan',
    /服务|服務|课程|課程|菜单|菜單|料金|サービス|서비스/u,
  ],
  [
    'work',
    'work|portfolio|projects|collection|stories|studies|cases|projets|projekte|proyectos|coleccion|projetos|portofolio',
    /作品|项目|項目|制作実績|포트폴리오/u,
  ],
  [
    'contact',
    'contact|visit|join|book|tickets|find us|location|contacto|kontakt|contato|visita|standort|billets|entradas|kontak',
    /联系|聯絡|联系我们|お問い合わせ|アクセス|문의/u,
  ],
]
const pageWords = pageKeywords.map(([role, words, eastAsian]) => ({
  role,
  spaced: new RegExp(` (?:${words}) `, 'u'),
  eastAsian,
}))

const spacedName = (text) =>
  ` ${text
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')} `

function pageGuess(/** @type {TemplatePage} */ page, /** @type {string[]} */ kinds) {
  const names = [page.id, page.name ?? '']
  const spaced = names.map(spacedName)
  const named = pageWords.find(
    ({ spaced: re, eastAsian }) =>
      spaced.some((name) => re.test(name)) || names.some((name) => eastAsian.test(name)),
  )
  if (named) return { role: named.role, guesses: [] }
  const main = kinds.filter((kind) => kind !== 'nav' && kind !== 'footer')
  const pricing = main.filter((kind) => kind === 'pricing').length
  const contact = main.filter((kind) => kind === 'contact').length
  if (pricing > main.length / 2) return { role: 'services', guesses: [] }
  if (contact > main.length / 2) return { role: 'contact', guesses: [] }
  if (page.role === 'pricing') return { role: 'services', guesses: [] }
  return {
    role: 'other',
    guesses: ['other', ...(pricing ? ['services'] : []), ...(contact ? ['contact'] : [])],
  }
}

/** @param {WebsiteTemplate} template @returns {Inference} */
export function inferSections(template) {
  /** @type {Inference} */
  const result = {
    edits: [],
    bandsKept: 0,
    bandsNewlyKinded: [],
    featuresResplit: [],
    disagreements: [],
    ambiguousBands: [],
    pageRolesChanged: [],
    ambiguousPages: [],
    stagePagesSkipped: [],
  }
  if (!isWebsite(template)) return result
  for (const [pageIndex, page] of (template.pages ?? []).entries()) {
    const address = { t: template.id, p: page.id }
    const stage = hasStage(page)
    const roots = bandNodes(page.elements)
    const { bands, nested, demoted } = pageBands(roots, template.height)
    const kinds = []
    const footerRows = new Set()
    if (stage) result.stagePagesSkipped.push(address)
    for (const [index, band] of bands.entries()) {
      const authored =
        SECTION_KINDS.includes(band.el.section ?? '') && !demoted.has(band)
          ? band.el.section
          : undefined
      if (stage) {
        if (authored) kinds.push(authored)
        continue
      }
      const nodes = [...walk(band.children, nested.get(band))]
      /** @type {Guess} */
      const guess = bandGuess(band, nodes, index === 0, index === bands.length - 1)
      const bandAddress = { ...address, b: band.el.id }
      let kind = guess.kind
      if (!authored) {
        result.bandsNewlyKinded.push(kind)
        if (guess.conf < 0.8 && guess.alternative)
          result.ambiguousBands.push({
            ...bandAddress,
            guesses: [kind, guess.alternative],
            conf: guess.conf,
          })
      } else if (
        authored === 'features' &&
        (kind === 'intro' || kind === 'newsletter' || kind === 'nav')
      ) {
        result.featuresResplit.push(kind)
      } else {
        result.bandsKept++
        if (authored !== kind && guess.conf >= 0.9)
          result.disagreements.push({
            ...bandAddress,
            kept: authored,
            suggested: kind,
            conf: guess.conf,
          })
        kind = authored
      }
      kinds.push(kind)
      if (band.el.role !== 'section' || band.el.section !== kind)
        result.edits.push({ page: pageIndex, path: band.path, role: 'section', section: kind })
      if (kind === 'footer') for (const node of lastTextRow(nodes)) footerRows.add(node)
    }
    if (!stage) {
      for (const node of walk(roots)) {
        if (isCopyright(node.el, footerRows.has(node)))
          result.edits.push({ page: pageIndex, path: node.path, role: 'legal' })
      }
    }
    if (page.role === 'other' || page.role === 'blog' || page.role === 'pricing') {
      const { role, guesses } = pageGuess(page, kinds)
      if (role !== page.role) {
        result.edits.push({ page: pageIndex, role })
        result.pageRolesChanged.push({ from: page.role, to: role })
      }
      if (guesses.length) result.ambiguousPages.push({ ...address, role: page.role, guesses })
    }
  }
  return result
}

/** Update role members in the order used by the JSON writing helpers. */
function updateExpected(object, fields, after) {
  for (const [key, value] of fields) {
    if (Object.hasOwn(object, key)) object[key] = value
    else {
      const entries = Object.entries(object)
      const index = entries.findIndex(([name]) => name === after)
      entries.splice(index + 1, 0, [key, value])
      // The guard also checks member order, so mirror the writers' insertion point.
      for (const key of Object.keys(object)) delete object[key]
      Object.assign(object, Object.fromEntries(entries))
    }
    after = key
  }
}

/** Write only the selected role and section fields, keeping the rest of the JSON text. */
export function writeSections(
  /** @type {string} */ text,
  /** @type {readonly SectionEdit[]} */ edits,
) {
  if (!edits.length) return text
  const before = JSON.parse(text)
  const insertions = new Map()
  const changes = edits.map(({ page, path, role, section }) => {
    const address = ['pages', page]
    for (const [index, step] of (path ?? []).entries())
      address.push(index === 0 ? 'elements' : 'children', step)
    const object = valueAt(before, address)
    const fields =
      section === undefined
        ? [['role', role]]
        : [
            ['role', role],
            ['section', section],
          ]
    const addRole = !Object.hasOwn(object, 'role')
    if (addRole) {
      if (!insertions.has(page)) insertions.set(page, { index: page, elements: [] })
      const row = insertions.get(page)
      if (path) row.elements.push({ path, role, section })
      else row.role = role
    }
    return { address, fields, object, addRole }
  })
  return guardedEdit(
    text,
    (input) => {
      let out = insertions.size ? writeRoles(input, { pages: [...insertions.values()] }) : input
      for (const { address, fields, object, addRole } of changes) {
        for (const [key, value] of fields) {
          if (object[key] === value) continue
          if (addRole && !Object.hasOwn(object, key)) continue
          out = setAt(out, [...address, key], value, ['role'])
        }
      }
      return out
    },
    (expected) => {
      for (const { address, fields } of changes)
        updateExpected(valueAt(expected, address), fields, 'id')
      return expected
    },
  )
}

/** Validate all reviewer labels and return changed JSON texts only after every label passes. */
export function applySectionLabels(
  /** @type {ReadonlyMap<string, string>} */ templates,
  /** @type {readonly unknown[]} */ rows,
) {
  /** @type {Map<string, LabelPlan>} */
  const planned = new Map()
  const errors = []
  for (const [index, row] of rows.entries()) {
    try {
      if (
        !row ||
        typeof row !== 'object' ||
        !('t' in row) ||
        !('p' in row) ||
        typeof row.t !== 'string' ||
        typeof row.p !== 'string'
      )
        throw new Error('expected string template (t) and page (p) ids')
      const { t, p } = row
      const source = templates.get(t)
      if (source === undefined) throw new Error(`unknown template "${t}"`)
      /** @type {LabelPlan} */
      const plan = planned.get(t) ?? {
        source,
        template: JSON.parse(source),
        edits: [],
        seen: new Set(),
      }
      planned.set(t, plan)
      const { template, edits, seen } = plan
      if (!isWebsite(template)) throw new Error(`"${t}" is not a website template`)
      const pages = template.pages ?? []
      const pageIndex = pages.findIndex((page) => page.id === p)
      if (pageIndex < 0) throw new Error(`unknown page "${p}" in "${t}"`)
      const page = pages[pageIndex]
      /** @type {SectionEdit} */
      let edit
      if ('b' in row || 'k' in row) {
        if ('role' in row || !('b' in row) || typeof row.b !== 'string')
          throw new Error('expected a band id (b) and kind (k)')
        if (!('k' in row) || typeof row.k !== 'string' || !SECTION_KINDS.includes(row.k))
          throw new Error(`unknown band kind "${'k' in row ? row.k : ''}"`)
        if (hasStage(page)) throw new Error(`"${t}/${p}" has a stage; its bands are skipped`)
        const band = pageBands(bandNodes(page.elements), template.height).bands.find(
          ({ el }) => el.id === row.b,
        )
        if (!band) throw new Error(`unknown band "${row.b}" on "${t}/${p}"`)
        edit = { page: pageIndex, path: band.path, role: 'section', section: row.k }
      } else {
        if (!('role' in row) || typeof row.role !== 'string' || !SITE_PAGE_ROLES.includes(row.role))
          throw new Error(`unknown page role "${'role' in row ? row.role : ''}"`)
        edit = { page: pageIndex, role: row.role }
      }
      const target = JSON.stringify([edit.page, edit.path])
      if (seen.has(target))
        throw new Error(`repeated label for "${t}/${p}${'b' in row ? `/${row.b}` : ''}"`)
      seen.add(target)
      edits.push(edit)
    } catch (error) {
      errors.push(`label ${index + 1}: ${error.message}`)
    }
  }
  if (errors.length) throw new Error(errors.join('\n'))
  const changed = new Map()
  for (const [id, { source, edits }] of planned) {
    const out = writeSections(source, edits)
    if (out !== source) changed.set(id, out)
  }
  return changed
}
