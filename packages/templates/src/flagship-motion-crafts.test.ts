// SPDX-License-Identifier: MIT
/**
 * Hand-made flagship motion (docs/spec/motion.md, 7.10 and 7.11): one template per motion
 * family of the print, paper, craft, ornament, building and Swiss groups, choreographed
 * page by page. They carry no `motion.version`, so auto-animate treats them as hand-made
 * and never replans them.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { choreograph } from '@gladoffice/artboard/animation/choreograph'
import { loadMotionContext, planTemplateV2 } from '../tools/auto-animate-core.mjs'
import { VIDEO_CATEGORIES } from '../scripts/validate-core.mjs'

/** family → its flagship deck (geometric-ornament has none: its website) */
const FLAGSHIPS: Record<string, string> = {
  cartographic: 'presentation-spice-route-exhibition-g8343',
  'natural-history': 'presentation-prairie-in-miniature-g12147',
  'relief-print': 'presentation-bakery-quarter-g6231',
  intaglio: 'presentation-loopline-night-dispatch-g9328',
  'screen-print': 'presentation-inkblot-specimen-g13297',
  'newsprint-xerox': 'presentation-local1000-optometry-practice-patient-deck-g20045',
  ephemera: 'presentation-river-watch-appeal-g6295',
  'paper-layers': 'presentation-small-stage-portfolio-g10194',
  'fold-cut': 'presentation-kogut-market-workshop-g13015',
  'collage-scrapbook': 'presentation-kenya-market-print-table-g6712',
  'stitch-textile': 'presentation-porchlight-commons-g8698',
  'weave-knit': 'presentation-singapore-prompt-weave-g4125',
  'dye-cloth': 'presentation-island-story-lesson-g6513',
  'tile-glass-ceramic': 'presentation-iznik-lale-woven-trade-g9176',
  'wood-metal-craft': 'presentation-vienna-arrival-dial-g6489',
  'toy-clay': 'presentation-pinemesh-query-district-g5261',
  'puppet-stage': 'presentation-community-screen-class-project-g6436',
  'geometric-ornament': 'website-marrakech-pattern-prompts-g4276',
  'folk-painting': 'presentation-wien-film-table-g8436',
  illuminated: 'presentation-naghsh-ceramic-wayfinding-g9321',
  architecture: 'presentation-sao-paulo-page-courtyard-support-appeal-g4571',
  swiss: 'presentation-brightwire-site-annual-g11204',
}

/**
 * websites choreographed beside their family's deck; the batch-1 web flagships (docs/spec/
 * motion.md, 9.23) tell their story with the scroll: pins, sticky stacks, counted values,
 * colour shifts and links to sections
 */
const WEBSITES: [family: string, id: string][] = [
  ['cartographic', 'website-india-river-field-atlas-g6644'],
  ['photo-editorial', 'website-local1000-casa-falesia-ocean-light-g20083'],
  ['photo-aerial', 'website-maker-departures-g6150'],
  ['photo-film', 'website-nonna-pina-gelato-tl010'],
  ['photo-process', 'website-pune-attention-room-g10229'],
  ['watercolour', 'website-weather-walk-club-g8096'],
  ['gouache', 'website-local1000-ecommerce-shop-hero-g20340'],
  ['oil-paint', 'website-after-hours-supper-g6518'],
  ['pastel-crayon', 'website-small-sky-club-g10628'],
  ['classical-painting', 'website-nigeria-small-shop-ledger-g8469'],
  ['quiet-minimal', 'website-pantry-notebook-table-g6570'],
  ['pencil', 'website-india-joinery-interiors-g8154'],
  ['pen-line', 'website-new-zealand-field-notes-g6351'],
  ['chalk', 'website-south-africa-after-school-table-g4061'],
  ['doodle-cartoon', 'website-mango-yard-family-weekend-g12680'],
  ['technical', 'website-woven-family-day-g10135'],
  ['natural-history', 'website-southern-field-trip-g8265'],
  ['relief-print', 'website-dog-field-club-g8165'],
  ['intaglio', 'website-steady-shop-controls-g6343'],
  ['screen-print', 'website-lantern-fold-weekend-g10059'],
  ['newsprint-xerox', 'website-south-africa-hand-to-hand-g4140'],
  ['ephemera', 'website-brno-ticket-walk-g8261'],
  ['paper-layers', 'website-workflow-stage-studio-g6498'],
  ['fold-cut', 'website-little-makers-yard-g6330'],
  ['collage-scrapbook', 'website-aotearoa-letter-fair-g8441'],
  ['stitch-textile', 'website-loose-thread-writing-g10705'],
  ['weave-knit', 'website-shetland-fair-isle-knitting-trust-g14731'],
]

const dir = join(import.meta.dirname, '..', 'templates')
const ctx = loadMotionContext()

describe('hand-made flagship motion: print, paper, craft, ornament, building and Swiss', () => {
  for (const [family, id] of [...Object.entries(FLAGSHIPS), ...WEBSITES]) {
    it(`${family}: ${id} is hand-made, so auto-animate skips it`, () => {
      const t = JSON.parse(readFileSync(join(dir, `${id}.json`), 'utf8'))
      expect(t.motion?.version).toBeUndefined()
      expect(t.motion?.family).toBe(family)
      expect(choreograph(t, ctx).family.family).toBe(family)
      expect(planTemplateV2(t, ctx).skip).toBe('hand-made')
    })
  }
})

// --- video, short-form and app flagships (feat/flagship-video-app) ---

/** videos, mobile videos and stories: hook, beat, kinetic type and an end card */
const VIDEO_FLAGSHIPS: [family: string, id: string][] = [
  ['swiss', 'mobile-video-afterimage-speedrun-relay-astra40'],
  ['photo-editorial', 'mobile-video-bristol-cat-soft-corner-g7100'],
  ['photo-cinematic', 'mobile-video-heavy-rotation-g2270'],
  ['digital-neon', 'mobile-video-valentine-vaporwave-synthwave-g214'],
  ['photo-studio', 'mobile-video-drift-audio-sleeve-g9270'],
  ['stitch-textile', 'mobile-video-maya-theo-coastal-chart-g11022'],
  ['vector-flat', 'mobile-video-root-renew-earth-dial-g3296'],
  ['photo-film', 'mobile-video-night-reading-tide-g13007'],
  ['art-deco', 'story-gilded-hour-stage-model-g3273'],
  ['natural-history', 'story-hollow-hour-moth-study-g3329'],
  ['constructivist', 'story-rolling-meeple-woven-game-g3081'],
  ['photo-editorial', 'story-neon-thread-hourglass-g13145'],
  ['dye-cloth', 'story-wildstem-open-wrapper-g7031'],
  ['quiet-minimal', 'story-clay-studio-night-sign-g13321'],
  ['folk-painting', 'story-local1000-quote-of-the-day-minimal-g20912'],
  ['pen-line', 'video-one-good-turn-motion-g10446'],
  ['paper-layers', 'video-our-family-day-nz-g10709'],
  ['watercolour', 'video-oat-and-ink-film-g12182'],
  ['toy-clay', 'video-prairie-paper-market-g4250'],
  ['collage-scrapbook', 'video-kit-repair-open-day-g8495'],
  ['pastel-crayon', 'video-india-harbour-sessions-video-titles-g4582'],
  ['relief-print', 'video-jamaica-open-pace-programme-storyboard-g6080'],
  ['doodle-cartoon', 'video-first-song-night-g12499'],
  ['gouache', 'video-handwoven-release-g6181'],
]

/** apps: screen arrivals by shared axis, container transform or fade through; presses */
const APP_FLAGSHIPS: [family: string, id: string][] = [
  ['gouache', 'mobile-app-local1000-music-player-ui-g20068'],
  ['photo-aerial', 'mobile-app-marigold-harbor-kitchen-g13102'],
  ['swiss', 'mobile-app-halfmile-dawn-training-board-g11071'],
  ['photo-studio', 'mobile-app-lumi-pocket-game-g7103'],
  ['photo-aerial', 'mobile-app-local1000-onboarding-screen-g20023'],
  ['photo-editorial', 'mobile-app-pawly-pet-journal-g7056'],
  ['doodle-cartoon', 'mobile-app-kiwi-words-path-tl004'],
  ['comics', 'mobile-app-garden-game-lobby-g10278'],
  ['pastel-crayon', 'mobile-app-draft-shed-g8720'],
  ['vector-flat', 'mobile-app-porchlight-festival-g12556'],
  ['pen-line', 'mobile-app-ribbon-year-g10432'],
  ['technical', 'mobile-app-uk-pocket-fieldbench-g10304'],
]

describe('hand-made flagship motion: video, short-form and apps', () => {
  for (const [family, id] of [...VIDEO_FLAGSHIPS, ...APP_FLAGSHIPS]) {
    it(`${family}: ${id} is hand-made, so auto-animate skips it`, () => {
      const t = JSON.parse(readFileSync(join(dir, `${id}.json`), 'utf8'))
      expect(t.motion?.version).toBeUndefined()
      expect(t.motion?.family).toBe(family)
      expect(choreograph(t, ctx).family.family).toBe(family)
      expect(planTemplateV2(t, ctx).skip).toBe('hand-made')
    })
  }
  for (const [, id] of VIDEO_FLAGSHIPS)
    it(`${id} times every page and opens with motion in its first second`, () => {
      const t = JSON.parse(readFileSync(join(dir, `${id}.json`), 'utf8'))
      // video templates may cut short montage shots, down to the motion checker's
      // shot-length floor (families-and-choreographies.md 4.18, item 8; checker.md)
      const video = VIDEO_CATEGORIES.includes(t.category)
      for (const p of t.pages) {
        if (video) expect(p.advanceAfter).toBeGreaterThanOrEqual(400)
        else expect(p.advanceAfter).toBeGreaterThan(2000)
        const auto = p.elements.flatMap(
          (e: { animation?: { trigger: string; delay: number; order: number } }) =>
            e.animation?.trigger === 'auto' ? [e.animation] : [],
        )
        const first = auto.sort(
          (a: { order: number }, b: { order: number }) => a.order - b.order,
        )[0]
        expect(first.delay).toBeLessThan(1000)
      }
    })
  for (const [, id] of APP_FLAGSHIPS)
    it(`${id}: every later screen arrives by an app transition and its buttons press`, () => {
      const t = JSON.parse(readFileSync(join(dir, `${id}.json`), 'utf8'))
      const ids = new Set(t.pages.map((p: { id: string }) => p.id))
      t.pages.forEach(
        (
          p: { transition?: { effect: string }; elements: Record<string, unknown>[] },
          i: number,
        ) => {
          expect(p.transition?.effect).toEqual(
            i ? expect.stringMatching(/^(shared-axis|container-transform|fade-through)$/) : 'fade',
          )
          const walk = (els: Record<string, unknown>[]): Record<string, unknown>[] =>
            els.flatMap((e) => [e, ...walk((e.children as Record<string, unknown>[]) ?? [])])
          const all = walk(p.elements)
          for (const e of all) {
            const link = e.link as { page?: string } | undefined
            if (link?.page) expect(ids.has(link.page)).toBe(true)
          }
          const pressed = all.filter((e) =>
            ((e.animations as { effect: string }[]) ?? [])
              .concat((e.animation as { effect: string }) ?? [])
              .some((a) => a.effect === 'tap-press'),
          )
          expect(pressed.length).toBeGreaterThan(2)
        },
      )
    })
})

/** batch web-2: one flagship website per family that had none (docs/spec/motion.md, 9.16) */
const WEBSITES_2: [family: string, id: string][] = [
  ['dye-cloth', 'website-kuala-lumpur-bingkai-senja-g10608'],
  ['tile-glass-ceramic', 'website-dakar-clay-common-g6157'],
  ['toy-clay', 'website-playful-modular-homes-g6142'],
  ['folk-painting', 'website-local1000-saas-landing-hero-g20270'],
  ['architecture', 'website-hoian-courtyard-notes-g8606'],
  ['swiss', 'website-small-shop-ledger-g8087'],
  ['constructivist', 'website-kiln-ledger-g10077'],
  ['art-nouveau', 'website-jamaica-clay-nature-lab-g8297'],
  ['pop-maximal', 'website-conti-col-fiato-g12455'],
  ['signage', 'website-night-atelier-cairo-g8374'],
  ['vector-flat', 'website-one-hour-out-g12592'],
  ['vector-3d', 'website-foldroom-home-studio-g12569'],
  ['comics', 'website-scotland-half-time-kitchen-g12547'],
  ['atmosphere', 'website-ireland-bread-workshop-g6358'],
  ['professional', 'website-restaurant-landing'],
]

describe('hand-made flagship motion: websites, batch 2', () => {
  for (const [family, id] of WEBSITES_2) {
    it(`${family}: ${id} is hand-made, so auto-animate skips it`, () => {
      const t = JSON.parse(readFileSync(join(dir, `${id}.json`), 'utf8'))
      expect(t.motion?.version).toBeUndefined()
      expect(t.motion?.family).toBe(family)
      expect(choreograph(t, ctx).family.family).toBe(family)
      expect(planTemplateV2(t, ctx).skip).toBe('hand-made')
    })
  }
})

// --- the built signatures in place of the designers' stand-ins (docs/spec/motion.md, 9.19) ---

/** template, page index, element id, the signature it now plays */
const SIGNATURE_SWAPS: [id: string, page: number, element: string, effect: string][] = [
  ['presentation-porchlight-commons-g8698', 0, 'art-0', 'stitch'],
  ['presentation-porchlight-commons-g8698', 3, 'art-1', 'stitch'],
  ['presentation-singapore-prompt-weave-g4125', 0, 'art-2', 'weave'],
  ['presentation-singapore-prompt-weave-g4125', 2, 'art-0', 'weave'],
  ['presentation-singapore-prompt-weave-g4125', 5, 'art-0', 'weave'],
  ['presentation-kogut-market-workshop-g13015', 1, 'e40', 'fold-unfold'],
  ['presentation-kogut-market-workshop-g13015', 5, 'e71', 'cut-unfold'],
  ['website-marrakech-pattern-prompts-g4276', 0, 'art-0', 'pattern-grow'],
  ['website-marrakech-pattern-prompts-g4276', 1, 'art-0', 'pattern-grow'],
  ['website-marrakech-pattern-prompts-g4276', 2, 'art-0', 'pattern-grow'],
  ['presentation-community-screen-class-project-g6436', 0, 'signature', 'backlight'],
  ['presentation-community-screen-class-project-g6436', 1, 'quote-art', 'backlight'],
  ['presentation-community-screen-class-project-g6436', 5, 'detail-art', 'backlight'],
  ['presentation-community-screen-class-project-g6436', 6, 'closing-art', 'backlight'],
  ['presentation-shanghai-cloud-route-g6346', 0, 'cloud-panorama', 'dab-in'],
  ['presentation-shanghai-cloud-route-g6346', 5, 'cloud-sky', 'dab-in'],
  [
    'presentation-local1000-optometry-practice-patient-deck-g20045',
    0,
    'spectacles',
    'halftone-develop',
  ],
  [
    'presentation-local1000-optometry-practice-patient-deck-g20045',
    2,
    'trial-frame',
    'halftone-develop',
  ],
  ['story-local1000-cybersecurity-tips-phishing-g20681', 0, 'screen-frame', 'crt-on'],
  ['presentation-iznik-lale-woven-trade-g9176', 0, 'e182', 'tile-flip'],
  ['presentation-dot-retro-futurism-space-tourism-g9394', 0, 'art-hero0', 'crt-on'],
  ['presentation-dot-retro-futurism-space-tourism-g9394', 3, 'p4-ph1', 'glitch-in'],
  ['presentation-wien-film-table-g8436', 1, 'context-art', 'dab-in'],
  ['presentation-wien-film-table-g8436', 3, 'section-material', 'dab-in'],
  ['presentation-wien-film-table-g8436', 5, 'inventory-art', 'dab-in'],
  ['presentation-naghsh-ceramic-wayfinding-g9321', 4, 'e323', 'paint-fill'],
  ['presentation-durban-tiny-game-g12618', 3, 'agenda-tool-oval', 'halftone-develop'],
  ['presentation-bakery-quarter-g6231', 2, 'e2', 'pull-print'],
  ['presentation-inkblot-specimen-g13297', 5, 'image-287', 'pull-print'],
]

describe('the flagships play the built signatures where their designers stood in', () => {
  type El = { id: string; animation?: { effect: string }; children?: El[] }
  const find = (els: El[], id: string): El | undefined => {
    for (const e of els) {
      if (e.id === id) return e
      const hit = e.children && find(e.children, id)
      if (hit) return hit
    }
  }
  for (const [id, page, element, effect] of SIGNATURE_SWAPS)
    it(`${id}: ${element} on page ${page + 1} plays ${effect}, and the deck stays hand-made`, () => {
      const t = JSON.parse(readFileSync(join(dir, `${id}.json`), 'utf8'))
      expect(t.motion?.version).toBeUndefined()
      expect(find(t.pages[page].elements, element)?.animation?.effect).toBe(effect)
    })
})

// --- hand-made flagships, round 2 (C): graphic design, digital, animation and moods, humour
// and professional (docs/spec/motion.md, section 9, round 2 (C)) ---

/**
 * family → template: a second presentation where the family has one, and a design piece that
 * plays as an animated post or exports to video (a YouTube thumbnail too, though auto-animate
 * treats that category as print-first). `borrowed`: a humour family played on a piece
 * whose own styles choose another family (no template chooses kitsch-web or meme).
 */
const ROUND2_C: [family: string, id: string, borrowed?: 'borrowed'][] = [
  ['pop-maximal', 'presentation-wroclaw-petla-g12470'],
  ['pop-maximal', 'invitation-local1000-y2k-sleepover-glam-g20953'],
  ['signage', 'presentation-park-route-case-g6556'],
  ['signage', 'announcement-nairobi-matatu-art-popup'],
  ['vector-flat', 'presentation-oaxaca-reading-tide-g12548'],
  ['vector-flat', 'social-post-local1000-renard-bleu-longues-nuits-g20906'],
  ['vector-3d', 'presentation-barcelona-fold-to-last-g12350'],
  ['vector-3d', 'social-post-tabloo-collaboration-parcel-g7246'],
  ['generative', 'presentation-local1000-case-study-nordic-noir-g20768'],
  ['generative', 'social-post-westbrook-year-ahead-g5307'],
  ['comics', 'presentation-tongxi-family-quarter-g12674'],
  ['comics', 'social-post-seguranet-defense-play-g13366'],
  ['anime-game', 'presentation-irkutsk-neighbour-lights-g12571'],
  ['anime-game', 'youtube-apex-last-corner-g5255'],
  ['professional', 'presentation-osaka-studio-quarter-g8451'],
  ['professional', 'youtube-local1000-marathon-training-sub3-plan-g20107'],
  ['art-deco', 'card-greek-observatory-star-party-g1215'],
  ['art-nouveau', 'card-local1000-50th-anniversary-art-nouveau-gold-g20610'],
  ['interface-ui', 'announcement-neural-models-keynote-g1723'],
  ['pixel-retro', 'invitation-local1000-gala-fundraiser-80s-neon-g20725'],
  ['dark-gothic', 'youtube-fog-radio-garden-night-g7093'],
  ['atmosphere', 'invitation-honeysuckle-tea-ticket-g3035'],
  ['kitsch-web', 'card-sweet-sixteen-y2k-glitter', 'borrowed'],
  ['meme', 'youtube-voltara-capital-scoreboard-g13104', 'borrowed'],
]

describe('hand-made flagship motion, round 2 (C)', () => {
  for (const [family, id, borrowed] of ROUND2_C)
    it(`${family}: ${id} is hand-made, so auto-animate skips it`, () => {
      const t = JSON.parse(readFileSync(join(dir, `${id}.json`), 'utf8'))
      expect(t.motion?.version).toBeUndefined()
      expect(t.motion?.family).toBe(family)
      if (!borrowed) expect(choreograph(t, ctx).family.family).toBe(family)
      // a YouTube thumbnail is an intro category since 7.13: hand-made, so skipped too
      expect(planTemplateV2(t, ctx).skip).toBe('hand-made')
    })
})

// --- hand-made flagships, round 2 (B): a second deck and a design piece per family ---

/**
 * The print, paper, craft, ornament, building and graphic families' second round: a deck
 * different from the family's first flagship, and a post, card, banner, invitation or
 * announcement that plays as an animated post (docs/spec/motion.md, section 9, round 2 (B)).
 */
const ROUND2_B: [family: string, id: string][] = [
  ['relief-print', 'presentation-produce-ticket-proposal-g8533'],
  ['relief-print', 'card-local1000-matcha-cafe-loyalty-g20156'],
  ['intaglio', 'presentation-crete-festival-specimens-g4068'],
  ['intaglio', 'social-post-local1000-tattoo-studio-flash-day-g20907'],
  ['screen-print', 'presentation-luanda-cooperative-play-g10040'],
  ['screen-print', 'announcement-local1000-family-storytime-festival-g20094'],
  ['newsprint-xerox', 'presentation-dakar-neighbourhood-walk-zine-g4131'],
  ['newsprint-xerox', 'social-post-seoul-savings-cutout-ridge-g3384'],
  ['ephemera', 'presentation-orchard-day-route-g6145'],
  ['ephemera', 'announcement-local1000-grand-opening-risograph-two-g20577'],
  ['paper-layers', 'presentation-seoul-night-listening-receipts-g4060'],
  ['paper-layers', 'social-post-moran-tidal-arrival-g13356'],
  ['fold-cut', 'presentation-jakarta-paper-window-lab-g4143'],
  ['fold-cut', 'social-post-casa-mezcal-festival-cut-g7401'],
  ['collage-scrapbook', 'presentation-napoli-listening-tickets-g8446'],
  ['collage-scrapbook', 'social-post-akiba-paper-reserve-g13345'],
  ['stitch-textile', 'presentation-bagh-learning-weave-g9014'],
  ['stitch-textile', 'social-post-pemberton-golden-rally-g5373'],
  ['weave-knit', 'presentation-awana-woven-record-g3048'],
  ['weave-knit', 'social-post-bongo-woven-rhythm-g13364'],
  ['dye-cloth', 'social-post-teranga-wax-departure-g5134'],
  ['tile-glass-ceramic', 'presentation-kanazawa-craft-weekend-g6341'],
  ['tile-glass-ceramic', 'social-post-gilded-age-glaze-g13054'],
  ['toy-clay', 'presentation-berlin-room-play-g12561'],
  ['toy-clay', 'card-frequency-focus-workbook-g5110'],
  ['puppet-stage', 'presentation-local1000-touch-science-museum-astra40-g20192'],
  ['puppet-stage', 'social-post-xinghe-magpie-sleeve-g5385'],
  ['geometric-ornament', 'invitation-local1000-meena-aravind-tamil-wedding-astra40-g20845'],
  ['folk-painting', 'presentation-crete-teaching-tile-portfolio-g6541'],
  ['folk-painting', 'banner-local1000-petrykivka-folk-art-fb-cover-g20267'],
  ['architecture', 'social-post-taipei-grille-parcel-g11290'],
  ['swiss', 'presentation-guangzhou-play-workshop-g8594'],
  ['swiss', 'announcement-berlin-cloud-native-specimens-g11095'],
  ['constructivist', 'invitation-primary-forms-gallery-map-g11107'],
]

describe('hand-made flagship motion: round 2 (B)', () => {
  for (const [family, id] of ROUND2_B) {
    it(`${family}: ${id} is hand-made, so auto-animate skips it`, () => {
      const t = JSON.parse(readFileSync(join(dir, `${id}.json`), 'utf8'))
      expect(t.motion?.version).toBeUndefined()
      expect(t.motion?.family).toBe(family)
      expect(choreograph(t, ctx).family.family).toBe(family)
      expect(planTemplateV2(t, ctx).skip).toBe('hand-made')
    })
  }
})

// --- hand-made flagships, round 2 (A): a second deck and a design piece per family ---

/** photography, painting and drawing: a second presentation and one design piece each */
const ROUND2_A: [family: string, id: string][] = [
  ['photo-editorial', 'presentation-aiguilles-stone-briefing-g9122'],
  ['photo-editorial', 'announcement-deepotsav-lamp-carton-g3222'],
  ['photo-aerial', 'presentation-bartoli-letterpress-year-g3117'],
  ['photo-aerial', 'card-graduate-woven-year-g5018'],
  ['photo-studio', 'presentation-yingchuan-qingbai-opening-g5347'],
  ['photo-studio', 'banner-orbit-marble-planetarium-g9008'],
  ['photo-cinematic', 'presentation-memory-pathways-g11007'],
  ['photo-cinematic', 'invitation-leman-waterline-gala-g7239'],
  ['photo-film', 'social-post-afterglow-way-home-g3375'],
  ['photo-process', 'presentation-harbin-snowline-fieldnotes-g12207'],
  ['photo-process', 'social-post-nagi-cyanotype-breath-g13350'],
  ['watercolour', 'presentation-shanghai-paper-harbor-learning-g4263'],
  ['watercolour', 'social-post-maryam-sky-seven-g3316'],
  ['gouache', 'presentation-crete-festival-field-guide-g8614'],
  ['gouache', 'social-post-como-scooter-ribbon-g3377'],
  ['oil-paint', 'presentation-prairie-shop-routines-g6405'],
  ['oil-paint', 'card-fire-horse-ink-gift-g7152'],
  ['pastel-crayon', 'presentation-soil-takes-the-stage-g10369'],
  ['pastel-crayon', 'social-post-local1000-teacher-appreciation-chalk-g20381'],
  ['ink-wash', 'presentation-ink-night-programme-g8094'],
  ['ink-wash', 'card-qixi-river-letter-g13166'],
  ['impressionist', 'social-post-huellitas-adoption-route-fair-g7327'],
  ['classical-painting', 'presentation-first-light-trail-g4019'],
  ['classical-painting', 'invitation-borgo-four-courses-g5254'],
  ['quiet-minimal', 'presentation-tsuchi-te-clay-atlas-g9231'],
  ['quiet-minimal', 'social-post-unglazed-matinee-object-g11084'],
  ['pencil', 'presentation-porto-cat-at-the-table-g10209'],
  ['pencil', 'social-post-kaiho-night-section-g13369'],
  ['pen-line', 'presentation-barro-barrio-g10065'],
  ['pen-line', 'social-post-altai-eagle-field-journal-g5383'],
  ['chalk', 'presentation-dot-casa-de-afeto-pet-adoption-g9373'],
  ['chalk', 'card-lupita-talavera-chalk-g9029'],
  ['doodle-cartoon', 'presentation-paris-minou-minute-g10324'],
  ['doodle-cartoon', 'banner-quebec-mains-en-fete-g10515'],
  ['technical', 'presentation-munich-kleiner-takt-g10615'],
  ['technical', 'social-post-mug-making-steps-tl027'],
  ['cartographic', 'presentation-barcelona-walking-letter-g8440'],
  ['cartographic', 'card-meridian-decade-map-g3008'],
  ['natural-history', 'presentation-mexico-city-listening-courtyard-g12348'],
  ['natural-history', 'invitation-naxos-olive-vow-g5266'],
]

describe('hand-made flagship motion: round 2 (A)', () => {
  for (const [family, id] of ROUND2_A) {
    it(`${family}: ${id} is hand-made, so auto-animate skips it`, () => {
      const t = JSON.parse(readFileSync(join(dir, `${id}.json`), 'utf8'))
      expect(t.motion?.version).toBeUndefined()
      expect(t.motion?.family).toBe(family)
      expect(planTemplateV2(t, ctx).skip).toBe('hand-made')
    })
  }
})
