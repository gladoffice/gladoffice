// SPDX-License-Identifier: Apache-2.0
import { t } from '../i18n'

export { PATTERNS } from './pattern-presets'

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
