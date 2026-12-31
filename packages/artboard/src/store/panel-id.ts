// SPDX-License-Identifier: Apache-2.0
/**
 * the side panels: the rail's tabs (but Templates, which opens the template library), and
 * Living Photo's in the Animate panel's place
 */
export type PanelId =
  | 'design'
  | 'elements'
  | 'text'
  | 'uploads'
  | 'draw'
  | 'animate'
  | 'layers'
  | 'comments'
  /** the design check, opened from the File menu (docs/spec/editors/design-editing.md, Check design) */
  | 'check'
  /** the accessibility check, below it in the menu (docs/spec/document-accessibility.md, Part D) */
  | 'accessibility'
  /** the Living Photo panel, in the Animate panel's place (docs/spec/living-photo.md, 4.2) */
  | 'living'
