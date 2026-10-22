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
import { choreograph } from '../../artboard/src/animation/choreograph'
import { loadMotionContext, planTemplateV2 } from '../tools/auto-animate-core.mjs'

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
 * motion.md, 9.17) tell their story with the scroll: pins, sticky stacks, counted values,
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
