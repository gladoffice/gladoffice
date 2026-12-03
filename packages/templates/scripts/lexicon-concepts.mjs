#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// From the design editor (MIT, same author as GladOffice); see NOTICE.
/**
 * Concepts for the multilingual search lexicon: the English tags that catalog
 * templates share (minus category ids and language names, which have their own
 * handling) plus a fixed list of common search intents, so a template's subject can
 * be found from any UI language, the hubs of the synonym groups (SYNONYM_HUBS) and the tags of
 * the typical pictures that every lexicon language has terms for (pictureTags, IMAGES.md §11a) and the tags
 * of the libraries listed in lexicon/sources/library-concepts.json (libraryTags). A concept
 * already in lexicon/concepts.json stays while at least two templates share its tag; a new
 * concept needs at least three, so one-off pairs of tags do not grow every language's lexicon
 * shard.
 * Writes lexicon/concepts.json. Translations live in lexicon/<lang>.json.
 */
import { readCatalog } from './catalog-files.mjs'
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')
const index = readCatalog(root)
const categoriesSource = readFileSync(join(root, 'src', 'categories.ts'), 'utf8')
const categoryIds = new Set(
  [...categoriesSource.matchAll(/id: '([a-z-]+)'/g)].flatMap((m) => [
    m[1],
    m[1].replace(/-/g, ' '),
  ]),
)
const languageNames = new Set()
const dn = new Intl.DisplayNames(['en'], { type: 'language' })
for (const code of 'af am ar az be bg bn bs ca cs cy da de el en es et eu fa fi fil fr ga gl gu ha he hi hr hu hy id ig is it ja jv ka kk km kn ko ky lo lt lv mk ml mn mr ms mt my ne nl no pa pl ps pt ro ru si sk sl so sq sr sv sw ta te tg th tk tl tr uk ur uz vi xh yo zh zu'.split(
  ' ',
))
  languageNames.add(/** @type {string} */ (dn.of(code)).toLowerCase())

const INTENTS =
  `birthday, wedding, anniversary, baby shower, graduation, funeral, memorial, christmas, new year, lunar new year,
ramadan, eid, diwali, easter, halloween, valentine, mother's day, father's day, thanksgiving, black friday, sale,
discount, coupon, promotion, grand opening, hiring, job, recruitment, event, conference, workshop, webinar, meetup,
concert, festival, exhibition, menu, restaurant, cafe, coffee, bakery, bar, food, recipe, real estate, travel,
hotel, tourism, fitness, gym, yoga, sports, football, american football, golf, tennis, cricket, baseball, boxing, gymnastics, volleyball, beach volleyball, diving, artistic swimming, water polo, mountain biking, bmx, trampoline, canoeing, equestrian, fencing, field hockey, judo, rugby, sport shooting, skateboarding, sport climbing, taekwondo, triathlon, modern pentathlon, breakdancing, softball, flag football, lacrosse, alpine skiing, biathlon, bobsleigh, cross-country skiing, curling, figure skating, freestyle skiing, ice hockey, luge, nordic combined, speed skating, skeleton, ski jumping, ski mountaineering, snowboarding, australian rules football, gaelic games, motorsport, cheerleading, darts, billiards, bowling, ultimate frisbee, pickleball, padel, netball, kabaddi, sepak takraw, karate, kung fu, kickboxing, mma, jiu-jitsu, aikido, kendo, horse racing, fishing, powerlifting, crossfit, bodybuilding, strongman, roller derby, disc golf, lawn bowls, boules, orienteering, paddleboarding, scuba diving, water skiing, wakeboarding, obstacle course racing, goalball, boccia, professional wrestling, dancesport, running, beauty, salon, spa, fashion, wellness, health,
medical, dental, pharmacy, education, school, university, kids, course, class, lesson, worksheet, certificate,
award, thank you, invitation, announcement, newsletter, report, annual report, proposal, pitch, portfolio,
business, startup, marketing, branding, logo, product launch, e-commerce, shop, store, online store, landing page,
dashboard, onboarding, login, profile, settings, checkout, app, music, podcast, video, gaming, photography, art,
nature, flowers, floral, animals, pets, dog, cat, ocean, beach, summer, winter, spring, autumn, minimal, modern,
vintage, retro, elegant, luxury, cute, playful, bold, dark, colorful, pastel, hand-drawn, watercolor, geometric,
red, orange, yellow, green, blue, purple, pink, black, white, gold, portrait, landscape, square, multi-page,
illustrated, photo, no photos`
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)

/**
 * The hubs of the synonym groups no tag concept stands for (owner decision, 2026-11-10;
 * docs/spec/template-semantics.md, Search in every language): the word that carries the
 * group's words in every language, chosen among the group's words for occurring in the
 * catalogue's text, which the search data keeps a concept for. They stay whatever the tags say.
 */
const SYNONYM_HUBS =
  'silly, chic, edgy, exaggerated, eye-catching, healing, sad, sombre, horror, angelic, mature, feminine, kitsch, matte, cool tones, realistic, photorealistic, chinese style, japanese style'
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)

/**
 * The search tags of the typical pictures (assets/manifest.json, IMAGES.md §11a) that every
 * language of the lexicon has terms for: such a tag is a concept, so a search in any language
 * finds its pictures. A tag still waiting for its translations (the import lists it for the next
 * lexicon job) joins once the job's terms are in, and keeps out of the coverage gate until then.
 */
function pictureTags() {
  const manifest = JSON.parse(readFileSync(join(root, 'assets', 'manifest.json'), 'utf8')).assets
  const tables = readdirSync(join(root, 'lexicon'))
    .filter((f) => f.endsWith('.json') && f !== 'concepts.json' && f !== 'en.json')
    .map((f) => JSON.parse(readFileSync(join(root, 'lexicon', f), 'utf8')))
  const tags = new Set(
    Object.values(manifest)
      .filter((asset) => asset.origin === 'typical')
      .flatMap((asset) => asset.tags ?? [])
      .map((t) => String(t).toLowerCase().trim()),
  )
  return [...tags]
    .filter((t) => t && tables.every((table) => table[t]?.length))
    .sort((a, b) => a.localeCompare(b))
}

/**
 * The English tags of the libraries (SVG assets, sound effects, 3D models and scenes, music) that every lexicon language has terms
 * for (lexicon/sources/library-concepts.json, written by the import of Dot's lexicon job LX1; docs/spec/libraries.md, 9): such a tag is a
 * concept, so a search in any language finds the items of those libraries. The file is in a folder of its own because every .json
 * file of lexicon/ itself is a language's table.
 */
function libraryTags() {
  const file = join(root, 'lexicon', 'sources', 'library-concepts.json')
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : []
}

// the current concepts: kept at two templates, new ones need three (see above)
const conceptsFile = join(root, 'lexicon', 'concepts.json')
const previous = new Set(
  existsSync(conceptsFile) ? JSON.parse(readFileSync(conceptsFile, 'utf8')) : [],
)
const freq = new Map()
for (const m of index)
  for (const t of m.tags) {
    const k = t.toLowerCase().trim()
    if (!k || categoryIds.has(k) || languageNames.has(k)) continue
    freq.set(k, (freq.get(k) ?? 0) + 1)
  }
const top = [...freq.entries()]
  .filter(([k, n]) => n >= (previous.has(k) ? 2 : 3))
  .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  .map(([k]) => k)
const concepts = [
  ...new Set([...top, ...INTENTS, ...SYNONYM_HUBS, ...pictureTags(), ...libraryTags()]),
]
writeFileSync(conceptsFile, `${JSON.stringify(concepts, null, 0).replace(/","/g, '",\n"')}\n`)
const added = concepts.filter((c) => !previous.has(c)).length
const dropped = [...previous].filter((c) => !concepts.includes(c)).length
console.log(
  `✓ ${concepts.length} concepts (${top.length} from tags, ${concepts.length - top.length} extra intents, hubs, picture tags and library tags; ${added} new, ${dropped} dropped)`,
)
