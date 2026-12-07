// SPDX-License-Identifier: Apache-2.0
import type { DesignItem, SchemeRole } from '../../types'

/**
 * The Design panel's names for its design items and colour roles, drawn by DesignPanel.svelte
 * and listed by command search while the panel is closed (panels/commands.ts).
 */
export const ITEM_LABELS: Record<DesignItem, string> = {
  colour: 'Color',
  fonts: 'Font pairing',
  lines: 'Lines and borders',
  shapes: 'Shapes and frames',
  icons: 'Icon style',
  charts: 'Chart style',
  photos: 'Photo treatment',
  motion: 'Motion',
}

export const ROLE_LABELS = {
  ground: 'Background',
  surface: 'Cards and panels',
  text: 'Text',
  muted: 'Muted text',
  primary: 'Main color',
  accent: 'Accent color',
  accent2: 'Second accent color',
  line: 'Lines',
} as const satisfies Record<SchemeRole, string>
