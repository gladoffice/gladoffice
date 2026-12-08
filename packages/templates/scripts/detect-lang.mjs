// SPDX-License-Identifier: MIT
// From the design editor (MIT, same author as GladOffice); see NOTICE.
/**
 * Language detection for templates: their text, their authored or detected language, their
 * photo frames, artwork and page kinds. The detection itself (`detectLanguage`,
 * `documentLanguage`) is the design editor's model's
 * (packages/artboard/src/template-rules/detect-lang.mjs), re-exported here.
 */
import { detectLanguage, documentLanguage } from '../../artboard/src/template-rules/detect-lang.mjs'
import { isFooterCredit } from './footer-credit-core.mjs'

export { detectLanguage, documentLanguage }

const HAN = /\p{Script=Han}/u

/** All text strings in a template, placeholders and numbers stripped. */
export function templateText(template) {
  const out = []
  const visit = (els) => {
    for (const el of els) {
      if (el.type === 'text') {
        if (!isFooterCredit(el)) out.push(el.text)
      } else if (el.type === 'group') visit(el.children)
    }
  }
  for (const p of template.pages) visit(p.elements)
  return out.join('\n').replace(/\{\{[^}]*\}\}/g, ' ')
}

/**
 * A family made for Japanese: it has kana and no Chinese subset. A pan-CJK family (LXGW
 * WenKai GB, Resource Han Rounded) draws Chinese text too, so it says nothing.
 */
const isJapaneseFont = (subsets) =>
  subsets.includes('japanese') && !subsets.some((s) => s.startsWith('chinese-'))

/** The authored language, or detection using visible copy and its hosted fonts. */
export function detectTemplateLanguage(template, families) {
  if (template.lang) return template.lang.toLowerCase().split('-')[0]
  const japaneseFont = (els) =>
    els.some((el) =>
      el.type === 'group'
        ? japaneseFont(el.children)
        : el.type === 'text' &&
          HAN.test(el.text.replace(/\{\{[^}]*\}\}/g, ' ')) &&
          isJapaneseFont(families[el.fontFamily]?.subsets ?? []),
    )
  return detectLanguage(
    templateText(template),
    template.pages.some((p) => japaneseFont(p.elements)),
  )
}

/** Empty image frames the user is expected to fill */
export function photoCount(template) {
  let n = 0
  const visit = (els) => {
    for (const el of els) {
      if (el.type === 'image' && !el.src) n++
      else if (el.type === 'group') visit(el.children)
    }
  }
  for (const p of template.pages) visit(p.elements)
  return n
}

/** image elements that already carry artwork (asset:/data:) */
export function imageCount(template) {
  let n = 0
  const visit = (els) => {
    for (const el of els) {
      if (el.type === 'image' && el.src) n++
      else if (el.type === 'group') visit(el.children)
    }
  }
  for (const p of template.pages) visit(p.elements)
  return n
}

/**
 * Kinds of the artwork a template carries (photo, illustration, graphic…), read from
 * the asset manifest through `kindOf(name)`; pictures that are not assets have none.
 */
export function artworkKinds(template, kindOf) {
  const kinds = new Set()
  const visit = (els) => {
    for (const el of els) {
      if (el.type === 'image' && el.src?.startsWith('asset:')) {
        const kind = kindOf(el.src.slice('asset:'.length))
        if (kind) kinds.add(kind)
      } else if (el.type === 'group') visit(el.children)
    }
  }
  for (const p of template.pages) visit(p.elements)
  return kinds
}

/**
 * The page kinds that tell what a template holds (docs/spec/template-semantics.md, Page
 * roles › Search): deck pages, site pages and sections, app screens by their `role` and
 * `section`; the ones most templates have or that say nothing alone are left out.
 */
const TELLING_KINDS = new Set(
  (
    'agenda timeline stats quote comparison team about services pricing blog contact ' +
    'features gallery testimonial faq onboarding profile settings'
  ).split(' '),
)

/** A template's telling page kinds, in first-seen order. */
export function pageKinds(template) {
  const kinds = new Set()
  const take = (kind) => kind && TELLING_KINDS.has(kind) && kinds.add(kind)
  const visit = (els) => {
    for (const el of els ?? []) {
      if (el.role === 'section') take(el.section)
      if (el.type === 'group') visit(el.children)
    }
  }
  for (const p of template.pages) {
    take(p.role)
    visit(p.elements)
  }
  return [...kinds]
}
