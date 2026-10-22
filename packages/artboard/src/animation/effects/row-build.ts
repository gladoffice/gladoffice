// SPDX-License-Identifier: Apache-2.0
// Row build (docs/spec/motion.md, 9.13; jacquard's weave-in): the element is uncovered row
// by row at a constant rate from `from` (top), each row painted hard: a wipe in
// `steps(rows)`, a row `row` px high (scaled with the page).
import type { EffectContext, MotionEffect } from '../registry'
import { num, sideOf, wipeFrom } from './kit'
import { pageUnit } from './units'
import { HIDDEN_FROM } from './wipe'

const rows = ({ box, params, page }: EffectContext) => {
  const side = sideOf(params.from, 'top')
  const length = side === 'top' || side === 'bottom' ? box.height : box.width
  return Math.max(2, Math.min(120, Math.ceil(length / (num(params.row, 8) * pageUnit(page)))))
}

export const rowBuild: MotionEffect = {
  id: 'row-build',
  kind: 'entrance',
  duration: 700,
  easing: (ctx) => `steps(${rows(ctx)}, end)`,
  params: { row: 8, from: 'top' },
  keyframes: ({ params }) => [
    { o: 0, inset: HIDDEN_FROM[sideOf(params.from, 'top')]! },
    { o: 1, inset: [0, 0, 0, 0] },
  ],
  reduced: 'fade',
  pptx: wipeFrom('top'),
  video: 'exact',
}
