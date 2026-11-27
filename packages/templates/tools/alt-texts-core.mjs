// SPDX-License-Identifier: MIT
import { detectTemplateLanguage } from '../scripts/detect-lang.mjs'
import { assetName } from '../scripts/picture-sources.mjs'
import { flatElements, guardedEdit } from './delivery/jobs-core.mjs'
import { flattenPage } from './images/cutout-fix-core.mjs'
import { setAt, valueAt } from './lib/json-text-edit.mjs'

/** @import { AltElement, AltInput, AltTemplate } from './alt-texts-core.mjs' */
/** @typedef {(string | number)[]} Address */
/** @typedef {{ x: number, y: number, width: number, height: number }} Box */
/** @typedef {Box & { el: AltElement, path: Address }} Positioned */
/** @typedef {Box & { text: string }} NearbyText */
/** @typedef {{ headings: NearbyText[], captions: NearbyText[] }} Band */
/** @typedef {{ band: Band, link: string | null }} Context */
/** @typedef {{ path: Address, alt: string }} AltEdit */
/** @typedef {{ source: string, template: AltTemplate, seen: Set<string>, edits: AltEdit[] }} ApplyPlan */

const isWebsite = (/** @type {AltTemplate} */ t) => t.category.startsWith('website')
const isPicture = (/** @type {AltElement} */ el) =>
  el.type === 'image' && el.role === 'picture' && !el.deco
const emptyBand = () => ({ headings: [], captions: [] })
const axisGap = (a, aSize, b, bSize) => Math.max(0, a - (b + bSize), b - (a + aSize))

/**
 * Look above the picture for the closest heading in the band. Captions may sit beside,
 * beneath or over the picture, within a short gap and aligned along at least one axis.
 * @param {Box} pic
 * @param {NearbyText[]} texts
 */
function nearestText(pic, texts, caption = false) {
  let nearest = null
  let best = Infinity
  for (const candidate of texts) {
    const xGap = axisGap(pic.x, pic.width, candidate.x, candidate.width)
    const yGap = axisGap(pic.y, pic.height, candidate.y, candidate.height)
    if (caption ? (xGap > 0 && yGap > 0) || xGap + yGap > 36 : candidate.y >= pic.y) continue
    const distance = caption ? xGap + yGap : Math.hypot(xGap, pic.y - candidate.y)
    if (distance < best) {
      best = distance
      nearest = candidate.text
    }
  }
  return nearest
}

/**
 * Collect band text before building picture rows, since the text can come later in layer
 * order. A top-level frame supplies the band for templates whose frames have no role.
 * @param {AltTemplate['pages'][number]} page
 * @param {number} pageIndex
 * @param {ReadonlyMap<string, string | undefined>} pageNames
 */
function pagePictures(page, pageIndex, pageNames) {
  /** @type {Positioned[]} */
  const nodes = flattenPage(page, pageIndex)
  /** @type {Map<AltElement, Context>} */
  const groups = new Map()
  /** @type {Context} */
  const pageContext = { band: emptyBand(), link: null }
  /** @type {{ picture: Positioned, context: Context }[]} */
  const pictures = []
  for (const node of nodes) {
    const { el, path } = node
    // Drop the page prefix and the element's own collection key and index.
    const parent = groups.get(valueAt(page, path.slice(2, -2)))
    const context = parent ?? pageContext
    let link = el.link ? (pageNames.get(el.link.page ?? '') ?? null) : context.link
    if (el.type === 'group') {
      const band = !parent || el.role === 'section' ? emptyBand() : context.band
      if (
        el.link &&
        link &&
        flatElements(el.children).some(
          ({ el }) =>
            el.type === 'text' && !el.hidden && typeof el.text === 'string' && el.text.trim(),
        )
      )
        link = null
      groups.set(el, { band, link })
    } else if (el.type === 'text' && !el.hidden) {
      const text = el.text?.replace(/\s+/g, ' ').trim()
      if (!text) continue
      if (el.role === 'title' || el.role === 'heading')
        context.band.headings.push({ ...node, text })
      if (el.role === 'caption') context.band.captions.push({ ...node, text })
    } else if (isPicture(el) && !el.alt?.trim()) {
      pictures.push({ picture: node, context: { band: context.band, link } })
    }
  }
  return pictures
}

/** @type {typeof import('./alt-texts-core.mjs').prepareAltTexts} */
export function prepareAltTexts(templates, { manifest, families = {}, size = 600 }) {
  if (!Number.isSafeInteger(size) || size < 1) throw new Error('--size needs a positive integer')
  /** @type {AltInput[]} */
  const withPrompt = []
  /** @type {AltInput[]} */
  const noPrompt = []
  const languages = new Set()
  for (const template of templates) {
    if (!isWebsite(template)) continue
    const pageNames = new Map(template.pages.map(({ id, name }) => [id, name]))
    let lang
    for (const [index, page] of template.pages.entries()) {
      for (const {
        picture,
        context: { band, link },
      } of pagePictures(page, index, pageNames)) {
        if (!lang) {
          const detected = detectTemplateLanguage(template, families)
          lang = detected === 'und' ? 'en' : detected
          languages.add(lang)
        }
        const filename = assetName(picture.el.src)
        const prompt = filename === undefined ? undefined : manifest[filename]?.prompt
        /** @type {AltInput} */
        const row = {
          t: template.id,
          p: page.id,
          e: picture.el.id,
          lang,
          prompt: prompt?.trim() ? prompt : null,
          heading: nearestText(picture, band.headings)?.slice(0, 80) ?? null,
          caption: nearestText(picture, band.captions, true),
          link,
        }
        if (row.prompt === null) noPrompt.push(row)
        else withPrompt.push(row)
      }
    }
  }
  const shards = []
  for (let start = 0; start < withPrompt.length; start += size)
    shards.push(withPrompt.slice(start, start + size))
  return {
    shards,
    noPrompt,
    languages: [...languages].sort(),
    total: withPrompt.length + noPrompt.length,
    withPrompt: withPrompt.length,
  }
}

/** Validate the whole batch before returning any edited template text. */
/** @type {typeof import('./alt-texts-core.mjs').applyAltTexts} */
export function applyAltTexts(sources, rows) {
  /** @type {Map<string, ApplyPlan>} */
  const plans = new Map()
  for (const [index, row] of rows.entries()) {
    if (
      !row ||
      typeof row !== 'object' ||
      !('t' in row) ||
      typeof row.t !== 'string' ||
      !('p' in row) ||
      typeof row.p !== 'string' ||
      !('e' in row) ||
      typeof row.e !== 'string'
    )
      throw new Error(
        `Row ${index + 1}: expected string template (t), page (p) and element (e) ids`,
      )
    const { t, p, e } = row
    const target = `${t}/${p}/${e}`
    if (!('alt' in row) || typeof row.alt !== 'string' || !row.alt.trim() || row.alt.length > 125)
      throw new Error(`${target}: expected non-empty alt text of at most 125 characters`)
    const source = sources.get(t)
    if (source === undefined) throw new Error(`unknown template "${t}"`)
    /** @type {ApplyPlan} */
    const plan = plans.get(t) ?? {
      source,
      template: JSON.parse(source),
      seen: new Set(),
      edits: [],
    }
    plans.set(t, plan)
    if (!isWebsite(plan.template)) throw new Error(`"${t}" is not a website template`)
    const pageIndex = plan.template.pages.findIndex((page) => page.id === p)
    if (pageIndex < 0) throw new Error(`unknown page "${p}" in "${t}"`)
    const element = flattenPage(plan.template.pages[pageIndex], pageIndex).find(
      ({ el }) => el.id === e,
    )
    if (!element) throw new Error(`unknown element "${e}" on "${t}/${p}"`)
    if (!isPicture(element.el)) throw new Error(`${target}: expected an image with role "picture"`)
    const key = JSON.stringify([p, e])
    if (plan.seen.has(key)) throw new Error(`repeated alt text for "${target}"`)
    plan.seen.add(key)
    if (element.el.alt !== row.alt) plan.edits.push({ path: element.path, alt: row.alt })
  }

  const changes = new Map()
  for (const [id, { source, edits }] of plans) {
    if (!edits.length) continue
    const next = guardedEdit(
      source,
      (text) => edits.reduce((out, { path, alt }) => setAt(out, [...path, 'alt'], alt), text),
      (parsed) => {
        for (const { path, alt } of edits) valueAt(parsed, path).alt = alt
        return parsed
      },
    )
    changes.set(id, next)
  }
  return changes
}
