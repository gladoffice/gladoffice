// SPDX-License-Identifier: Apache-2.0
// The platformer's terrain themes (docs/spec/slides-stage.md, 3.1): matched sets, the hero and
// the world in one style family of the SVG asset library. Data only.
import type { StripRole } from '../../types-stage'

/** a library style family; a theme's hero and every piece it draws are of it */
export type StripStyle = 'pixel' | 'flat-cut' | 'rounded-cartoon'

/** a strip repeated across a parallax layer, its bottom on (or near) the ground line */
export interface StripBand {
  asset: string
  /** its height, a share of the frame's height (pixel bands: drawn at the stage's scale) */
  height?: number
  /** where its bottom sits, a share of the frame's height from the ground line (up positive) */
  lift?: number
  /** every other copy mirrored, so the copies meet without a seam (vector bands) */
  mirror?: boolean
  opacity?: number
}

/** pieces scattered over a layer from the stage's seed */
export interface StripScatter {
  layer: 'far' | 'mid' | 'front'
  assets: string[]
  /** about one piece per this many px of the layer */
  every: number
  /** a piece's height, a share of the frame's height (pixel pieces: at the stage's scale) */
  height?: number
  /** where a piece's bottom sits: shares of the frame's height above the ground line, [low, high] */
  lift: [number, number]
}

/** the ground: pixel tiles, or a vector theme's flat band and edge colours */
export type StripGround =
  | {
      kind: 'tiles'
      /** the top row, cycled across the columns */
      top: string[]
      fill: string
      /** the top row's ends where the ground drops (a gap, a step's edge) */
      left: string
      right: string
    }
  | {
      kind: 'band'
      fill: string
      /** the top edge: its colour and thickness, a share of the frame's height */
      edge: string
      edgeWidth: number
      /** an outline above the edge (a style drawn with outlines) */
      line?: string
      /** a darker band deeper down */
      deep?: string
    }

export interface StripTheme {
  id: string
  style: StripStyle
  /** the sky, top to bottom; document colours, the same in both UI themes */
  sky: [string, string]
  /** what shows in a gap, below the ground line */
  pit: string
  /** a picture over the sky gradient, covering the frame, fixed */
  backdrop?: string
  far?: StripBand
  mid?: StripBand
  /** the background layers' scattered pieces (its preset, 12.4) */
  scatter: StripScatter[]
  /** the lane's pieces on the ground, kept off steps and gaps (the strip's own, 3.1) */
  lane: Omit<StripScatter, 'layer'>[]
  ground: StripGround
  /** the pieces each role draws; the first is the role's default */
  pieces: Record<Exclude<StripRole, 'step' | 'gap'>, string[]>
  /** vector themes: a role's piece height, a share of the frame's height */
  sizes?: Partial<Record<StripRole, number>>
  /** the hero it starts with, and every hero it allows (the hero picker offers only these) */
  hero: string
  heroes: string[]
  /** a pixel theme's scale when chosen (page px per art pixel) */
  scale?: number
}

const PIXEL_HEROES = [
  'people-pf-ranger-scarf-pixel',
  'people-pf-courier-pixel',
  'people-pf-knight-teal-pixel',
  'people-pf-mage-apprentice-pixel',
  'people-pf-farmer-pixel',
  'people-pf-kid-raincoat-pixel',
  'people-pf-mechanic-pixel',
  'people-pf-baker-pixel',
  'people-pf-fisher-elder-pixel',
  'people-pf-shopkeeper-pixel',
  'people-pf-inventor-wheelchair-pixel',
]

const named = (style: string, names: string[], category = 'people') =>
  names.map((n) => `${category}-${n}-${style}`)

export const STRIP_THEMES: StripTheme[] = [
  {
    id: 'meadow',
    style: 'pixel',
    sky: ['#8fd0f5', '#e4f4fb'],
    pit: '#255aa6',
    backdrop: 'buildings-pf-backdrop-sky-day-pixel',
    far: { asset: 'buildings-pf-backdrop-hills-far-pixel', lift: 0.02 },
    mid: { asset: 'buildings-pf-backdrop-hills-near-pixel', lift: -0.01 },
    scatter: [],
    lane: [
      {
        assets: ['tiles-pf-fence-wood-pixel', 'objects-pf-sign-arrow-right-pixel'],
        every: 2600,
        lift: [0, 0],
      },
    ],
    ground: {
      kind: 'tiles',
      top: ['tiles-pf-grass-top-pixel'],
      fill: 'tiles-pf-grass-fill-pixel',
      left: 'tiles-pf-grass-top-left-pixel',
      right: 'tiles-pf-grass-top-right-pixel',
    },
    pieces: {
      coin: ['objects-pf-coin-pixel', 'objects-pf-star-token-pixel', 'objects-pf-gem-red-pixel'],
      block: [
        'tiles-pf-block-crate-pixel',
        'tiles-pf-brick-red-pixel',
        'tiles-pf-block-bonus-gem-pixel',
        'tiles-pf-block-metal-pixel',
      ],
      hazard: ['tiles-pf-spikes-pixel', 'objects-pf-saw-blade-pixel', 'tiles-pf-thorn-bush-pixel'],
      prop: [
        'objects-pf-flag-checkpoint-pixel',
        'objects-pf-sign-arrow-right-pixel',
        'objects-pf-barrel-pixel',
        'objects-pf-chest-wood-pixel',
        'objects-pf-flag-goal-pixel',
      ],
    },
    hero: 'people-pf-ranger-scarf-pixel',
    heroes: PIXEL_HEROES,
    scale: 6,
  },
  {
    id: 'cave',
    style: 'pixel',
    sky: ['#121019', '#2b2638'],
    pit: '#0b0a10',
    far: { asset: 'buildings-pf-backdrop-cave-wall-layer-pixel', opacity: 0.45 },
    scatter: [
      {
        layer: 'mid',
        assets: ['objects-pf-torch-wall-pixel', 'objects-pf-lantern-pixel'],
        every: 900,
        lift: [0.12, 0.3],
      },
    ],
    lane: [{ assets: ['objects-pf-gem-blue-pixel'], every: 3000, lift: [0, 0] }],
    ground: {
      kind: 'tiles',
      top: ['tiles-pf-stone-top-left-pixel', 'tiles-pf-stone-top-right-pixel'],
      fill: 'tiles-pf-stone-fill-pixel',
      left: 'tiles-pf-stone-top-left-pixel',
      right: 'tiles-pf-stone-top-right-pixel',
    },
    pieces: {
      coin: ['objects-pf-gem-blue-pixel', 'objects-pf-coin-pixel', 'objects-pf-gem-red-pixel'],
      block: [
        'tiles-pf-brick-dark-pixel',
        'tiles-pf-block-metal-pixel',
        'tiles-pf-block-cracked-pixel',
      ],
      hazard: ['tiles-pf-lava-surface-pixel', 'tiles-pf-spikes-pixel', 'objects-pf-fireball-pixel'],
      prop: [
        'objects-pf-torch-wall-pixel',
        'objects-pf-chest-gold-pixel',
        'objects-pf-lantern-pixel',
        'objects-pf-door-locked-pixel',
      ],
    },
    hero: 'people-pf-mage-apprentice-pixel',
    heroes: PIXEL_HEROES,
    scale: 6,
  },
  {
    id: 'park',
    style: 'flat-cut',
    sky: ['#9cc5d2', '#e3ede6'],
    pit: '#24493c',
    far: { asset: 'nature-countryside-layer-mid-flat-cut', height: 0.3, lift: 0.04, mirror: true },
    // sunk so the ground covers its path, where mirrored copies would meet at an angle
    mid: { asset: 'buildings-park-layer-mid-flat-cut', height: 0.34, lift: -0.1, mirror: true },
    scatter: [
      // a few low clouds over the hills' line, never up where slide titles sit
      {
        layer: 'far',
        assets: ['nature-cloud-flat-cut'],
        every: 3400,
        height: 0.06,
        lift: [0.33, 0.38],
      },
      {
        layer: 'front',
        assets: ['nature-grass-tuft-flat-cut'],
        every: 1400,
        height: 0.07,
        lift: [-0.13, -0.11],
      },
    ],
    lane: [
      {
        assets: ['nature-grass-tuft-flat-cut', 'nature-mushroom-flat-cut', 'nature-bush-flat-cut'],
        every: 900,
        height: 0.06,
        lift: [-0.005, -0.005],
      },
    ],
    ground: { kind: 'band', fill: '#3d725f', edge: '#8fb873', edgeWidth: 0.022, deep: '#2f5d4d' },
    pieces: {
      coin: ['symbols-star-flat-cut', 'symbols-heart-flat-cut', 'symbols-sun-flat-cut'],
      block: ['objects-kraft-parcel-flat-cut', 'objects-toolbox-flat-cut', 'nature-log-flat-cut'],
      hazard: ['objects-traffic-cone-flat-cut', 'nature-thorn-flat-cut', 'nature-boulder-flat-cut'],
      prop: [
        'objects-park-bench-flat-cut',
        'objects-street-lamp-flat-cut',
        'nature-tree-stump-flat-cut',
        'nature-pine-tree-flat-cut',
        'objects-trophy-flat-cut',
      ],
    },
    sizes: { coin: 0.06, block: 0.1, hazard: 0.09, prop: 0.16 },
    hero: 'people-backpacker-flat-cut',
    heroes: named('flat-cut', [
      'backpacker',
      'hiker',
      'astronaut',
      'delivery-courier',
      'farmer',
      'firefighter',
      'superhero',
      'kid-with-lunchbox',
      'woman-in-sundress',
      'man-with-locs',
      'person-with-prosthetic-leg',
      'soccer-player',
    ]),
  },
  {
    id: 'toytown',
    style: 'rounded-cartoon',
    sky: ['#86cbe6', '#e2f3f2'],
    pit: '#30414b',
    far: {
      asset: 'nature-sky-day-layer-mid-rounded-cartoon',
      height: 0.36,
      // down to the ground, so no sky shows between its hills and the grass
      lift: -0.01,
      mirror: true,
    },
    mid: {
      asset: 'buildings-park-layer-mid-rounded-cartoon',
      height: 0.32,
      lift: -0.105,
      mirror: true,
    },
    lane: [
      {
        assets: [
          'nature-mushroom-rounded-cartoon',
          'nature-flower-bed-rounded-cartoon',
          'nature-stones-pile-rounded-cartoon',
        ],
        every: 1000,
        height: 0.06,
        lift: [-0.005, -0.005],
      },
    ],
    scatter: [
      {
        layer: 'front',
        assets: ['nature-hedge-rounded-cartoon'],
        every: 1800,
        height: 0.08,
        lift: [-0.13, -0.11],
      },
    ],
    ground: {
      kind: 'band',
      fill: '#c9a46c',
      edge: '#8bc477',
      edgeWidth: 0.03,
      line: '#30414b',
      deep: '#b38d57',
    },
    pieces: {
      coin: [
        'symbols-heart-badge-rounded-cartoon',
        'symbols-star-rounded-cartoon',
        'objects-medal-rounded-cartoon',
      ],
      block: [
        'objects-building-blocks-rounded-cartoon',
        'objects-gift-box-rounded-cartoon',
        'objects-package-box-rounded-cartoon',
        'objects-treasure-chest-rounded-cartoon',
      ],
      hazard: [
        'objects-traffic-cone-rounded-cartoon',
        'nature-cactus-rounded-cartoon',
        'objects-spinning-top-rounded-cartoon',
      ],
      prop: [
        'nature-apple-tree-rounded-cartoon',
        'nature-tree-stump-rounded-cartoon',
        'buildings-cottage-rounded-cartoon',
        'objects-mailbox-rounded-cartoon',
      ],
    },
    sizes: { coin: 0.065, block: 0.11, hazard: 0.09, prop: 0.18 },
    hero: 'people-traveller-rounded-cartoon',
    heroes: named('rounded-cartoon', [
      'traveller',
      'runner',
      'pirate',
      'superhero',
      'food-courier',
      'girl-with-balloon',
      'schoolkid-backpack',
      'skateboarder',
      'friendly-witch',
      'king',
      'alien-visitor',
      'woman-with-braids',
    ]),
  },
]

/** the theme by id; an unknown id is the first theme */
export function stripTheme(id: string | undefined): StripTheme {
  return STRIP_THEMES.find((theme) => theme.id === id) ?? STRIP_THEMES[0]!
}

/** every library asset the theme draws (its hero left out: the stage's hero is the stage's) */
export function themeAssetIds(theme: StripTheme): string[] {
  const ids = [
    theme.backdrop,
    theme.far?.asset,
    theme.mid?.asset,
    ...[...theme.scatter, ...theme.lane].flatMap((s) => s.assets),
    ...(theme.ground.kind === 'tiles'
      ? [...theme.ground.top, theme.ground.fill, theme.ground.left, theme.ground.right]
      : []),
    ...Object.values(theme.pieces).flat(),
  ]
  return [...new Set(ids.filter((id): id is string => !!id))]
}

/** an asset of this style family: pixel assets end `-pixel`, the others in their style's name */
export const ofStyle = (id: string, style: StripStyle) => id.endsWith(`-${style}`)
