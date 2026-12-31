// SPDX-License-Identifier: Apache-2.0
// The Animate panel's camera moves (docs/spec/motion.md, 5.1; docs/spec/editors.md, Animate
// panel): the catalogue's rows of the page camera, re-exported by catalogue.ts.
import type { CatalogueRow } from './catalogue'
import { CAMERA_WAYS, choice, percent } from './catalogue-params'

const cam = (
  id: string,
  label: string,
  description: string,
  more: Partial<CatalogueRow> = {},
): CatalogueRow => ({ id, group: 'camera', label, description, ...more })

export const CAMERA_ROWS: readonly CatalogueRow[] = [
  cam('drift', 'Drift', 'The camera slides slowly; near and far layers part.', {
    params: [
      percent('amount', 'Amount', 0.002, 0.03, 0.001),
      choice('direction', 'Direction', CAMERA_WAYS),
    ],
  }),
  cam('push-in', 'Push in', 'The camera moves slowly towards the page.', {
    params: [percent('amount', 'Amount', 0.01, 0.06, 0.005)],
  }),
  cam('pull-out', 'Pull out', 'The camera starts close and pulls back.', {
    params: [percent('amount', 'Amount', 0.01, 0.06, 0.005)],
  }),
  cam(
    'depth-parallax',
    '2.5D parallax',
    'Only the images move, cut-outs apart from their ground.',
    {
      params: [
        percent('amount', 'Amount', 0.002, 0.03, 0.001),
        choice('direction', 'Direction', CAMERA_WAYS),
      ],
    },
  ),
  cam('rack-focus', 'Rack focus', 'The focus pulls from the far layer to the page.', {
    params: [percent('amount', 'Amount', 0.001, 0.02, 0.001)],
  }),
]
