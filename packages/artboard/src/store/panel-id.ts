// SPDX-License-Identifier: Apache-2.0
/** the side panels: the rail's tabs, and Living Photo's in the Animate panel's place */
export type PanelId =
  | 'templates'
  | 'design'
  | 'elements'
  | 'text'
  | 'uploads'
  | 'draw'
  | 'animate'
  | 'layers'
  | 'comments'
  /** the Living Photo panel, in the Animate panel's place (docs/spec/living-photo.md, 4.2) */
  | 'living'
