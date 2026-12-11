// SPDX-License-Identifier: Apache-2.0
/** Iowa-derived sustained low brass (docs/spec/music-low-brass.md). */
import { modelOf } from '../spectral/models'
import { renderBrassSpectral } from './brass-spectral'
import { fadeIn, type Voice } from './voice'

/** Stretch articulation without changing the shared brass renderer or its cached model. */
function lowBrass(model: string, source: string, range: [number, number]): Voice {
  return {
    group: 'winds',
    author: 'GPT 6 Astra xhigh',
    source: `University of Iowa MIS, ${source}`,
    data: [`${model}.bin`],
    range,
    params: {
      brightness: { default: 0.5, min: 0, max: 1, step: 0.01 },
      attack: { default: 0.1, min: 0.01, max: 0.4, step: 0.005, unit: 's' },
      release: { default: 0.3, min: 0.05, max: 0.8, step: 0.01, unit: 's' },
      vibratoDepth: { default: 0, min: 0, max: 30, step: 1, unit: 'cents' },
      vibratoRate: { default: 5, min: 3, max: 8, step: 0.1, unit: 'Hz' },
    },
    seconds: (p, hold) => Math.min(hold, 30) + p.release! / 0.3 + 0.01,
    render(v) {
      const original = modelOf(model)
      const attackMs = v.p.attack! * 1000
      const out = renderBrassSpectral(
        {
          ...original,
          grid: original.grid.map((ms) =>
            ms <= 100 ? (ms * attackMs) / 100 : ms + attackMs - 100,
          ),
          releaseGrid: original.releaseGrid.map((ms) => (ms * v.p.release!) / 0.3),
        },
        v,
      )
      if (v.p.attack! > 0.1) fadeIn(out, v.sr, v.p.attack! - 0.1)
      return out
    },
  }
}

export const LOW_BRASS = {
  // the tenor and bass trombone's standard range, B♭1 to F5 (classical imports, 2026-12-11)
  trombone: lowBrass('trombone', 'tenor trombone (1997)', [34, 77]),
  tuba: lowBrass('tuba', 'Mirafone 1865U CC tuba, David Spies (2003)', [24, 60]),
} satisfies Record<string, Voice>
