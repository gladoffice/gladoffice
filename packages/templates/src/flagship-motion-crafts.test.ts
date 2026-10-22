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

/** websites choreographed beside their family's deck */
const WEBSITES: [family: string, id: string][] = [
  ['cartographic', 'website-india-river-field-atlas-g6644'],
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
