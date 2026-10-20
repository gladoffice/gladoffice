// SPDX-License-Identifier: Apache-2.0
/**
 * Ornament options: sets of corner pieces, dividers, stickers, edges and frames
 * (docs/spec/stylepick.md 4.2). A piece is a built-in artboard shape or an SVG whose colours
 * are role variables (`var(--role-primary)` …), filled in when a style is applied.
 */
import type { ColourRole, ItemOption } from './types'

export const ORNAMENT_KINDS = ['corner', 'divider', 'sticker', 'edge', 'frame'] as const
export type OrnamentKind = (typeof ORNAMENT_KINDS)[number]
export type OrnamentPiece = { shape: string; role: ColourRole } | { svg: string; aspect: number }
export interface OrnamentValues {
  pieces: Partial<Record<OrnamentKind, OrnamentPiece>>
}

const P = 'var(--role-primary)'
const A = 'var(--role-accent)'
const svg = (w: number, h: number, body: string): OrnamentPiece => ({
  svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">${body}</svg>`,
  aspect: Math.round((w / h) * 1000) / 1000,
})
const stroke = (d: string, c = P, w = 2) =>
  `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`
const fill = (d: string, c = P) => `<path d="${d}" fill="${c}"/>`
/** Coordinates to 0.01: trigonometry differs in the last digits between JavaScript engines. */
const r2 = (v: number) => Math.round(v * 100) / 100
const dot = (x: number, y: number, r: number, c = P) =>
  `<circle cx="${r2(x)}" cy="${r2(y)}" r="${r}" fill="${c}"/>`
const repeat = (n: number, f: (i: number) => string) =>
  Array.from({ length: n }, (_, i) => f(i)).join('')

const set = (
  id: string,
  en: string,
  pieces: OrnamentValues['pieces'],
  temperament: Partial<Record<string, number>>,
  categories?: string[],
): ItemOption<OrnamentValues> => ({
  id,
  name: { en },
  suits: { temperament, ...(categories ? { categories } : {}) },
  values: { pieces },
})

export const GEOMETRIC_SETS: ItemOption<OrnamentValues>[] = [
  set(
    'line-dot',
    'Line and dot',
    {
      divider: svg(120, 10, stroke('M4 5H52M68 5H116', P, 1.5) + dot(60, 5, 3)),
      corner: svg(40, 40, stroke('M4 36V4H36', P, 1.5) + dot(4, 4, 3)),
      edge: svg(
        120,
        10,
        repeat(12, (i) => dot(5 + i * 10, 5, 1.6)),
      ),
      sticker: svg(
        30,
        30,
        dot(15, 15, 5) +
          repeat(6, (i) =>
            dot(
              15 + 10 * Math.cos((i * Math.PI) / 3),
              15 + 10 * Math.sin((i * Math.PI) / 3),
              1.6,
              A,
            ),
          ),
      ),
    },
    { intensity: -1 },
  ),
  set(
    'fan',
    'Fan',
    {
      corner: svg(
        40,
        40,
        stroke('M38 2A36 36 0 0 1 2 38', P, 1.5) +
          repeat(6, (i) =>
            stroke(
              `M2 2L${(2 + 36 * Math.sin((i + 1) * 0.224)).toFixed(1)} ${(2 + 36 * Math.cos((i + 1) * 0.224)).toFixed(1)}`,
              P,
              1,
            ),
          ),
      ),
      divider: svg(
        120,
        20,
        stroke('M4 15H44M76 15H116', P, 1.5) +
          stroke('M48 18A12 12 0 0 1 72 18M52 18A8 8 0 0 1 68 18', P, 1.5),
      ),
      sticker: svg(
        40,
        24,
        stroke('M2 22A18 18 0 0 1 38 22M8 22A12 12 0 0 1 32 22M14 22A6 6 0 0 1 26 22', P, 1.5),
      ),
      edge: svg(
        120,
        14,
        repeat(6, (i) => stroke(`M${2 + i * 20} 12A8 8 0 0 1 ${18 + i * 20} 12`, P, 1.5)),
      ),
    },
    { era: -1, maturity: -1 },
    ['graphic-design/ornate-to-deco'],
  ),
  set(
    'fret',
    'Greek fret',
    {
      edge: svg(
        120,
        16,
        stroke(
          repeat(6, (i) => `M${i * 20} 14V2H${i * 20 + 16}V10H${i * 20 + 8}V6`).replace(/M/g, ' M'),
          P,
          1.5,
        ),
      ),
      corner: svg(40, 40, stroke('M2 38V2H38M8 38V8H38M14 38V14H26V26', P, 1.5)),
      divider: svg(
        120,
        12,
        stroke('M2 6H40M80 6H118', P, 1.5) + stroke('M44 10V2H60V8H52V5M68 10V2H76', P, 1.5),
      ),
    },
    { era: -2, maturity: -1 },
    ['art-movements/ancient-medieval'],
  ),
  set(
    'chevron',
    'Chevron',
    {
      edge: svg(
        120,
        12,
        stroke(`M0 10${repeat(12, (i) => `L${i * 10 + 5} 2L${i * 10 + 10} 10`)}`, P, 1.5),
      ),
      divider: svg(
        120,
        12,
        stroke('M48 2L56 10L64 2M56 2L64 10L72 2', P, 1.5) + stroke('M4 6H42M78 6H116', P, 1),
      ),
      sticker: svg(30, 30, fill('M3 6L15 18L27 6V14L15 26L3 14Z')),
    },
    { intensity: 1, era: 1 },
  ),
  set(
    'wave',
    'Wave',
    {
      edge: svg(
        120,
        12,
        stroke(
          `M0 6${repeat(6, (i) => `Q${i * 20 + 5} 0 ${i * 20 + 10} 6T${i * 20 + 20} 6`)}`,
          P,
          1.5,
        ),
      ),
      divider: svg(120, 12, stroke('M30 6Q37 0 45 6T60 6T75 6T90 6', P, 1.5)),
      sticker: svg(
        30,
        30,
        `<circle cx="15" cy="15" r="13" fill="none" stroke="${P}" stroke-width="1.5"/>` +
          stroke('M5 15Q10 10 15 15T25 15M7 20Q11 16 15 20T23 20', A, 1.5),
      ),
    },
    { nature: -1, boldness: -1 },
  ),
  set(
    'scallop',
    'Scallop',
    {
      edge: svg(120, 10, fill(`M0 0H120V2${repeat(12, (i) => `A5 5 0 0 1 ${110 - i * 10} 2`)}Z`)),
      divider: svg(
        120,
        10,
        stroke(`M20 4${repeat(8, (i) => `A5 5 0 0 0 ${30 + i * 10} 4`)}`, P, 1.5),
      ),
      frame: svg(
        100,
        70,
        stroke(
          `M5 5${repeat(9, (i) => `A5 5 0 0 1 ${15 + i * 10} 5`)}V65${repeat(9, (i) => `A5 5 0 0 1 ${85 - i * 10} 65`)}Z`,
          P,
          1.5,
        ),
      ),
    },
    { sweetness: -1, era: -1 },
  ),
  set(
    'starburst',
    'Starburst',
    {
      sticker: svg(
        40,
        40,
        fill(
          `M20 0${repeat(16, (i) => {
            const a = ((i + 0.5) * Math.PI) / 8
            const r = i % 2 ? 20 : 12
            return `L${(20 + r * Math.sin(a)).toFixed(1)} ${(20 - r * Math.cos(a)).toFixed(1)}`
          })}Z`,
        ),
      ),
      corner: svg(
        40,
        40,
        repeat(5, (i) =>
          stroke(
            `M2 2L${(2 + 34 * Math.cos(i * 0.39)).toFixed(1)} ${(2 + 34 * Math.sin(i * 0.39)).toFixed(1)}`,
            P,
            1.5,
          ),
        ),
      ),
      divider: svg(
        120,
        16,
        stroke('M4 8H48M72 8H116', P, 1.5) +
          fill('M60 0L62 6L68 8L62 10L60 16L58 10L52 8L58 6Z', A),
      ),
    },
    { intensity: 2, maturity: 1 },
  ),
  set(
    'bracket',
    'Brackets',
    {
      corner: svg(40, 40, stroke('M14 4H4V14M4 26V36H14', P, 2)),
      frame: svg(100, 70, stroke('M16 4H4V16M84 4H96V16M96 54V66H84M16 66H4V54', P, 2)),
      divider: svg(
        120,
        16,
        stroke(
          'M50 2Q44 2 44 8T38 8Q44 8 44 14T50 14M70 2Q76 2 76 8T82 8Q76 8 76 14T70 14',
          P,
          1.5,
        ),
      ),
    },
    { nature: 1, maturity: -1 },
  ),
  set(
    'ribbon',
    'Ribbon',
    {
      sticker: svg(
        60,
        24,
        fill('M8 4H52L46 12L52 20H8L14 12Z') +
          fill('M0 8H8V20H4L0 16Z', A) +
          fill('M60 8H52V20H56L60 16Z', A),
      ),
      divider: svg(120, 16, fill('M30 4H90L84 8L90 12H30L36 8Z')),
    },
    { era: -1, sweetness: -1 },
  ),
  set(
    'dotted-rule',
    'Dotted rule',
    {
      divider: svg(
        120,
        6,
        repeat(20, (i) => dot(3 + i * 6, 3, 1.2)),
      ),
      edge: svg(
        120,
        6,
        repeat(30, (i) => dot(2 + i * 4, 3, 0.9)),
      ),
      corner: svg(
        40,
        40,
        repeat(7, (i) => dot(3, 3 + i * 5, 1.2)) + repeat(6, (i) => dot(8 + i * 5, 3, 1.2)),
      ),
    },
    { intensity: -2 },
  ),
  set(
    'diamond-rule',
    'Diamond rule',
    {
      divider: svg(120, 12, stroke('M4 6H50M70 6H116', P, 1) + fill('M60 0L66 6L60 12L54 6Z', A)),
      corner: svg(40, 40, stroke('M4 36V12M4 4H28', P, 1) + fill('M4 0L8 4L4 8L0 4Z', A)),
      sticker: svg(30, 30, fill('M15 1L29 15L15 29L1 15Z') + fill('M15 8L22 15L15 22L8 15Z', A)),
    },
    { maturity: -1, intensity: 1 },
  ),
  set(
    'arrow',
    'Arrows',
    {
      divider: svg(120, 12, stroke('M4 6H112M104 1L112 6L104 11', P, 1.5)),
      sticker: svg(30, 30, fill('M4 12H18V5L28 15L18 25V18H4Z')),
      corner: svg(40, 40, stroke('M34 34L6 6M20 6H6V20', P, 1.5)),
    },
    { nature: 1, era: 1 },
  ),
  set(
    'flourish',
    'Simple flourish',
    {
      divider: svg(
        120,
        20,
        stroke('M10 10C30 0 40 20 60 10C80 0 90 20 110 10', P, 1.5) + dot(60, 10, 2, A),
      ),
      corner: svg(
        40,
        40,
        stroke('M4 36C4 16 16 4 36 4M10 36C10 22 22 10 36 10M20 20C24 16 28 18 26 22', P, 1.2),
      ),
    },
    { era: -2, maturity: -1 },
    ['graphic-design/ornate-to-deco'],
  ),
  set(
    'sun-rays',
    'Sun rays',
    {
      sticker: svg(
        40,
        40,
        dot(20, 20, 7) +
          repeat(12, (i) =>
            stroke(
              `M${(20 + 10 * Math.cos((i * Math.PI) / 6)).toFixed(1)} ${(20 + 10 * Math.sin((i * Math.PI) / 6)).toFixed(1)}L${(20 + 18 * Math.cos((i * Math.PI) / 6)).toFixed(1)} ${(20 + 18 * Math.sin((i * Math.PI) / 6)).toFixed(1)}`,
              P,
              1.5,
            ),
          ),
      ),
      corner: svg(
        40,
        40,
        repeat(6, (i) =>
          stroke(
            `M0 0L${(38 * Math.cos(i * 0.31)).toFixed(1)} ${(38 * Math.sin(i * 0.31)).toFixed(1)}`,
            A,
            1.2,
          ),
        ),
      ),
    },
    { luminance: 1, maturity: 1 },
  ),
  set(
    'grid-corner',
    'Grid corner',
    {
      corner: svg(
        40,
        40,
        stroke('M2 2H38M2 10H30M2 18H22M2 26H14M2 2V38M10 2V30M18 2V22M26 2V14', P, 0.8),
      ),
      sticker: svg(30, 30, stroke('M3 3H27V27H3ZM3 11H27M3 19H27M11 3V27M19 3V27', P, 1)),
    },
    { nature: 2, intensity: -1 },
    ['drawing/technical-drawing'],
  ),
  set(
    'ticket',
    'Ticket',
    {
      frame: svg(
        100,
        50,
        stroke('M4 4H96V18A7 7 0 0 0 96 32V46H4V32A7 7 0 0 0 4 18Z', P, 1.5) +
          stroke('M70 6V44', P, 1),
      ),
      divider: svg(
        120,
        8,
        repeat(15, (i) => `<rect x="${2 + i * 8}" y="3" width="4" height="2" fill="${P}"/>`),
      ),
    },
    { era: -1, maturity: 1 },
    ['printmaking/print-ephemera'],
  ),
  set(
    'stamp-edge',
    'Stamp edge',
    {
      frame: svg(
        80,
        100,
        fill(`M0 0H80V100H0Z${repeat(9, (i) => `M${4 + i * 9} 0A3 3 0 0 0 ${10 + i * 9} 0Z`)}`) +
          `<rect x="8" y="8" width="64" height="84" fill="var(--role-ground)"/>`,
      ),
      sticker: svg(
        40,
        40,
        `<circle cx="20" cy="20" r="17" fill="none" stroke="${P}" stroke-width="2" stroke-dasharray="3 2"/>` +
          `<circle cx="20" cy="20" r="11" fill="none" stroke="${P}" stroke-width="1"/>`,
      ),
    },
    { era: -1 },
    ['printmaking/print-ephemera'],
  ),
  set(
    'tape',
    'Tape',
    {
      sticker: svg(
        60,
        20,
        `<rect x="2" y="3" width="56" height="14" fill="${A}" fill-opacity="0.75" transform="rotate(-4 30 10)"/>`,
      ),
      corner: svg(
        40,
        40,
        `<rect x="-6" y="10" width="40" height="12" fill="${A}" fill-opacity="0.75" transform="rotate(-45 14 16)"/>`,
      ),
    },
    { maturity: 1, fidelity: 1 },
    ['crafts-folk/paper-craft'],
  ),
  set(
    'confetti',
    'Confetti',
    {
      sticker: svg(
        40,
        40,
        repeat(
          10,
          (i) =>
            `<rect x="${(4 + ((i * 13) % 32)).toFixed(0)}" y="${(4 + ((i * 7) % 30)).toFixed(0)}" width="5" height="2" fill="${i % 2 ? P : A}" transform="rotate(${(i * 37) % 180} 20 20)"/>`,
        ),
      ),
      edge: svg(
        120,
        12,
        repeat(16, (i) =>
          i % 3
            ? dot(4 + i * 7.5, 6, 1.5, i % 2 ? P : A)
            : `<rect x="${2 + i * 7.5}" y="5" width="5" height="2" fill="${A}"/>`,
        ),
      ),
    },
    { maturity: 2, intensity: 1 },
    [
      'professions/leisure-travel-events',
      'aesthetics-subcultures/pop-youth',
      'animation-comics-games/picture-books',
    ],
  ),
  set(
    'deco-steps',
    'Deco steps',
    {
      corner: svg(
        40,
        40,
        stroke('M2 38V26H14V14H26V2H38', P, 1.5) + stroke('M8 38V32H20V20H32V8H38', A, 1),
      ),
      frame: svg(
        100,
        70,
        stroke('M2 14H8V8H14V2H86V8H92V14H98V56H92V62H86V68H14V62H8V56H2Z', P, 1.5),
      ),
      divider: svg(120, 12, stroke('M4 6H40L46 2H74L80 6H116M46 10H74', P, 1.2)),
    },
    { era: -1, maturity: -1, intensity: 1 },
    ['graphic-design/ornate-to-deco'],
  ),
]
