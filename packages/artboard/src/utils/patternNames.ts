// SPDX-License-Identifier: Apache-2.0
import { t } from '../i18n'

/**
 * PowerPoint's Pattern fill gallery (docs/spec/parity/slides-replacement.md, row 245): its
 * 48 patterns in its order. `horz`, `vert`, `cross`, `dnDiag`, `upDiag` and `diagCross`
 * open, draw and save too; PowerPoint does not offer them.
 */
export const PATTERNS = [
  'pct5',
  'pct10',
  'pct20',
  'pct25',
  'pct30',
  'pct40',
  'pct50',
  'pct60',
  'pct70',
  'pct75',
  'pct80',
  'pct90',
  'ltDnDiag',
  'ltUpDiag',
  'dkDnDiag',
  'dkUpDiag',
  'wdDnDiag',
  'wdUpDiag',
  'ltVert',
  'ltHorz',
  'narVert',
  'narHorz',
  'dkVert',
  'dkHorz',
  'dashDnDiag',
  'dashUpDiag',
  'dashHorz',
  'dashVert',
  'smConfetti',
  'lgConfetti',
  'zigZag',
  'wave',
  'diagBrick',
  'horzBrick',
  'weave',
  'plaid',
  'divot',
  'dotGrid',
  'dotDmnd',
  'shingle',
  'trellis',
  'sphere',
  'smGrid',
  'lgGrid',
  'smCheck',
  'lgCheck',
  'openDmnd',
  'solidDmnd',
] as const

/** every preset `a:pattFill` names (ST_PresetPatternVal) */
export const PATTERN_PRESETS = new Set<string>([
  ...PATTERNS,
  'horz',
  'vert',
  'cross',
  'dnDiag',
  'upDiag',
  'diagCross',
])

const NAMES: Record<string, string> = {
  ltDnDiag: 'Light downward diagonal',
  ltUpDiag: 'Light upward diagonal',
  dkDnDiag: 'Dark downward diagonal',
  dkUpDiag: 'Dark upward diagonal',
  wdDnDiag: 'Wide downward diagonal',
  wdUpDiag: 'Wide upward diagonal',
  ltVert: 'Light vertical',
  ltHorz: 'Light horizontal',
  narVert: 'Narrow vertical',
  narHorz: 'Narrow horizontal',
  dkVert: 'Dark vertical',
  dkHorz: 'Dark horizontal',
  dashDnDiag: 'Dashed downward diagonal',
  dashUpDiag: 'Dashed upward diagonal',
  dashHorz: 'Dashed horizontal',
  dashVert: 'Dashed vertical',
  smConfetti: 'Small confetti',
  lgConfetti: 'Large confetti',
  zigZag: 'Zig zag',
  wave: 'Wave',
  diagBrick: 'Diagonal brick',
  horzBrick: 'Horizontal brick',
  weave: 'Weave',
  plaid: 'Plaid',
  divot: 'Divot',
  dotGrid: 'Dotted grid',
  dotDmnd: 'Dotted diamond',
  shingle: 'Shingle',
  trellis: 'Trellis',
  sphere: 'Sphere',
  smGrid: 'Small grid',
  lgGrid: 'Large grid',
  smCheck: 'Small checker board',
  lgCheck: 'Large checker board',
  openDmnd: 'Outlined diamond',
  solidDmnd: 'Solid diamond',
}

/** a pattern's name as PowerPoint shows it */
export function patternName(preset: string): string {
  const pct = /^pct(\d+)$/.exec(preset)
  if (pct) return t('{n}%', { n: pct[1]! })
  return NAMES[preset] ? t(NAMES[preset]) : preset
}
