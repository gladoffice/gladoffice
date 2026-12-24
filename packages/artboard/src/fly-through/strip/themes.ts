// SPDX-License-Identifier: Apache-2.0
// The platformer's terrain themes (docs/spec/fly-through.md, 3.1): matched sets, the hero and
// the world in one style family of the SVG asset library. Data only.
import type { StripRole } from '../../types-fly-through'
import { stripThemes } from '../theme-registry'

/** a library style family; a theme's hero and every piece it draws are of it */
export type StripStyle = 'pixel' | 'flat-cut' | 'rounded-cartoon'

/** a strip repeated across a parallax layer, its bottom on (or near) the ground line */
export interface StripBand {
  asset: string
  /** its height, a share of the frame's height (pixel bands: drawn at the fly-through's scale) */
  height?: number
  /** where its bottom sits, a share of the frame's height from the ground line (up positive) */
  lift?: number
  /** every other copy mirrored, so the copies meet without a seam (vector bands) */
  mirror?: boolean
  opacity?: number
}

/** pieces scattered over a layer from the fly-through's seed */
export interface StripScatter {
  layer: 'far' | 'mid' | 'front'
  assets: string[]
  /** about one piece per this many px of the layer */
  every: number
  /** a piece's height, a share of the frame's height (pixel pieces: at the fly-through's scale) */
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
      /** lane lines and ski tracks: offset below each run's top, thickness and dash lengths in frame heights */
      marks?: { at: number; width: number; color: string; dash?: [number, number] }[]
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
  /** the mirrored band in front of the lane and hero */
  foreground?: StripBand
  /** the hero swims: it never jumps, so it passes blocks, hazards and gaps on the surface */
  swim?: true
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

/** Sport themes share the strip's scale and mirror rules, not its scenery or its palette. */
function sportTheme(data: {
  id: string
  style: 'flat-cut' | 'rounded-cartoon'
  sky: [string, string]
  pit: string
  far: string
  farLift?: number
  mid: string
  front?: string
  foreground?: { asset: string; height: number; lift: number; opacity?: number }
  swim?: true
  lane: string[]
  farPiece?: StripScatter
  ground: Omit<Extract<StripGround, { kind: 'band' }>, 'kind'>
  pieces: StripTheme['pieces']
  heroes: string[]
}): StripTheme {
  const { style, sky, pit, pieces } = data
  const rounded = style === 'rounded-cartoon'
  const asset = (name: string) => `${name}-${style}`
  const heroes = named(style, data.heroes)
  return {
    id: data.id,
    style,
    sky,
    pit,
    far: { asset: asset(data.far), height: 0.3, lift: data.farLift ?? 0.04, mirror: true },
    mid: { asset: asset(data.mid), height: 0.34, lift: -0.1, mirror: true },
    ...(data.foreground
      ? { foreground: { ...data.foreground, asset: asset(data.foreground.asset), mirror: true } }
      : {}),
    ...(data.swim ? { swim: true as const } : {}),
    scatter: [
      ...(data.farPiece ? [data.farPiece] : []),
      ...(data.front
        ? [
            {
              layer: 'front' as const,
              assets: [asset(data.front)],
              every: rounded ? 1800 : 1400,
              height: rounded ? 0.08 : 0.07,
              lift: [-0.13, -0.11] as [number, number],
            },
          ]
        : []),
    ],
    lane: [{ assets: data.lane.map(asset), every: 1000, height: 0.06, lift: [-0.005, -0.005] }],
    ground: { kind: 'band', ...data.ground },
    pieces: {
      coin: pieces.coin.map(asset),
      block: pieces.block.map(asset),
      hazard: pieces.hazard.map(asset),
      prop: pieces.prop.map(asset),
    },
    sizes: {
      coin: rounded ? 0.065 : 0.06,
      block: rounded ? 0.11 : 0.1,
      hazard: 0.09,
      prop: rounded ? 0.18 : 0.16,
    },
    hero: heroes[0]!,
    heroes,
  }
}

// The default leads the picker, followed by its sport's other costumes, then that style's cast.
const flatAthletes = ['track-athlete', 'bmx-rider', 'soccer-player']
const flatWinter = ['nordic-skier', 'ski-jumper', 'ski-mountaineer', 'person-in-winter-coat']
const flatCast = [
  'backpacker',
  'hiker',
  'delivery-courier',
  'farmer',
  'firefighter',
  'superhero',
  'man-with-locs',
  'person-with-prosthetic-leg',
  'astronaut',
]
const roundedWinter = ['skier', 'snowboarder', 'kid-in-snowsuit', 'person-in-winter-coat']
const roundedCast = [
  'traveller',
  'schoolkid-backpack',
  'food-courier',
  'runner',
  'skateboarder',
  'woman-with-braids',
  'superhero',
  'friendly-witch',
  'king',
]
const choices = (...groups: string[][]) => [...new Set(groups.flat())].slice(0, 12)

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
  sportTheme({
    id: 'track',
    style: 'flat-cut',
    sky: ['#a9d0ea', '#eef5f9'],
    pit: '#3a2b26',
    far: 'buildings-stadium-layer-back',
    mid: 'buildings-stadium-layer-mid',
    front: 'nature-grass-tuft',
    lane: ['objects-starting-block', 'objects-water-bottle'],
    ground: {
      fill: '#b4523b',
      edge: '#e9e4da',
      edgeWidth: 0.012,
      deep: '#97412e',
      marks: [
        { at: 0.035, width: 0.004, color: '#f2efe8' },
        { at: 0.075, width: 0.004, color: '#f2efe8' },
      ],
    },
    pieces: {
      coin: ['symbols-star', 'objects-medal', 'objects-stopwatch'],
      block: ['objects-hurdle', 'objects-vaulting-box', 'objects-crash-mat'],
      hazard: ['objects-steeplechase-barrier', 'objects-traffic-cone'],
      prop: ['objects-finish-post', 'objects-podium', 'objects-lap-board', 'objects-trophy'],
    },
    heroes: choices(flatAthletes, flatCast),
  }),
  sportTheme({
    id: 'street',
    style: 'rounded-cartoon',
    sky: ['#8fd0ee', '#e6f4f6'],
    pit: '#30414b',
    far: 'buildings-street-rooftops-layer-back',
    mid: 'buildings-city-street-layer-mid',
    front: 'objects-bollard',
    lane: ['objects-manhole-cover', 'objects-fire-hydrant'],
    ground: {
      fill: '#4b5058',
      edge: '#c3c6cc',
      edgeWidth: 0.03,
      line: '#30414b',
      deep: '#3d4148',
      marks: [
        { at: 0.06, width: 0.006, color: '#f4f4f0', dash: [0.05, 0.04] },
        { at: 0.02, width: 0.004, color: '#f4f4f0' },
      ],
    },
    pieces: {
      coin: ['symbols-star', 'symbols-heart-badge', 'objects-medal'],
      block: ['objects-skate-ledge', 'objects-skate-ramp', 'objects-package-box'],
      hazard: ['objects-traffic-cone', 'objects-road-barrier'],
      prop: ['objects-traffic-light', 'objects-bus-stop', 'objects-street-lamp', 'objects-mailbox'],
    },
    heroes: choices(['skateboarder', 'food-courier', 'runner'], roundedCast, [
      'pirate',
      'girl-with-balloon',
      'alien-visitor',
    ]),
  }),
  sportTheme({
    id: 'snow-town',
    style: 'rounded-cartoon',
    sky: ['#9ccbe9', '#eef5fa'],
    pit: '#5a7894',
    far: 'buildings-snowy-town-layer-back',
    mid: 'buildings-snowy-village-layer-mid',
    front: 'nature-snow-drift',
    farPiece: {
      layer: 'far',
      assets: ['buildings-ski-jump-hill-rounded-cartoon'],
      every: 5200,
      height: 0.2,
      lift: [0.02, 0.04],
    },
    lane: ['people-snowman', 'nature-snowy-shrub', 'objects-sled'],
    ground: { fill: '#d3e1ee', edge: '#ffffff', edgeWidth: 0.03, line: '#30414b', deep: '#c6d6e5' },
    pieces: {
      coin: ['symbols-snowflake', 'symbols-star', 'objects-mitten'],
      block: ['objects-firewood-stack', 'objects-snow-block', 'objects-gift-box'],
      hazard: ['nature-ice-patch', 'nature-snowball-pile'],
      prop: [
        'objects-snowy-street-lamp',
        'nature-snowy-fir',
        'objects-ski-rack',
        'buildings-log-cabin',
      ],
    },
    heroes: choices(roundedWinter, roundedCast),
  }),
  sportTheme({
    id: 'ski-slope',
    style: 'rounded-cartoon',
    sky: ['#6fb1e6', '#e8f3fb'],
    pit: '#4f6e8c',
    far: 'nature-ski-slope-layer-back',
    mid: 'nature-ski-slope-layer-mid',
    front: 'nature-snow-drift',
    lane: ['objects-piste-marker', 'nature-snowy-shrub'],
    ground: {
      fill: '#d3e1ee',
      edge: '#ffffff',
      edgeWidth: 0.03,
      line: '#30414b',
      deep: '#cbdaea',
      marks: [0.03, 0.05, 0.07].map((at) => ({ at, width: 0.003, color: '#dce7f1' })),
    },
    pieces: {
      coin: ['symbols-snowflake', 'symbols-star', 'objects-medal'],
      block: ['objects-snow-kicker', 'objects-fun-box', 'objects-snow-block'],
      hazard: ['nature-mogul', 'nature-ice-patch'],
      prop: [
        'objects-chairlift-tower',
        'objects-slalom-gate',
        'nature-snowy-fir',
        'objects-ski-rack',
      ],
    },
    heroes: choices(roundedWinter, roundedCast),
  }),
  sportTheme({
    id: 'ski-jump',
    style: 'flat-cut',
    sky: ['#8cc0e8', '#edf4fa'],
    pit: '#4d6a88',
    far: 'nature-ski-jump-layer-back',
    mid: 'nature-ski-jump-layer-mid',
    front: 'nature-snow-drift',
    lane: ['objects-distance-board', 'nature-snowy-shrub'],
    ground: { fill: '#d3e1ee', edge: '#ffffff', edgeWidth: 0.022, deep: '#c4d4e4' },
    pieces: {
      coin: ['symbols-snowflake', 'symbols-star', 'objects-medal'],
      block: ['objects-snow-block', 'objects-padded-barrier'],
      hazard: ['nature-ice-patch', 'objects-traffic-cone'],
      prop: [
        'buildings-judges-tower',
        'objects-floodlight-mast',
        'objects-windsock',
        'nature-snowy-fir',
      ],
    },
    heroes: choices(['ski-jumper'], flatWinter, flatCast),
  }),
  sportTheme({
    id: 'snow-forest',
    style: 'flat-cut',
    sky: ['#a3c7e6', '#eef4f9'],
    pit: '#3f5a72',
    far: 'nature-winter-forest-layer-back',
    mid: 'nature-winter-forest-layer-mid',
    front: 'nature-snow-drift',
    lane: ['objects-trail-marker-pole', 'nature-snowy-shrub'],
    ground: {
      fill: '#d3e1ee',
      edge: '#ffffff',
      edgeWidth: 0.022,
      deep: '#c2d3e3',
      marks: [0.03, 0.036, 0.06, 0.066].map((at) => ({ at, width: 0.0025, color: '#b3c6d9' })),
    },
    pieces: {
      coin: ['symbols-snowflake', 'symbols-star', 'objects-medal'],
      block: ['nature-snowy-log', 'objects-snow-block'],
      hazard: ['nature-ice-patch', 'nature-snowy-rock'],
      prop: ['nature-snowy-fir', 'objects-target-board', 'objects-ski-rack', 'buildings-wax-hut'],
    },
    heroes: choices(flatWinter, flatCast),
  }),
  sportTheme({
    id: 'alpine',
    style: 'flat-cut',
    sky: ['#4f93d8', '#e4f0fa'],
    pit: '#33475e',
    far: 'nature-alpine-ridge-layer-back',
    mid: 'nature-alpine-ridge-layer-mid',
    front: 'nature-snow-drift',
    lane: ['objects-route-wand', 'nature-snowy-rock'],
    ground: {
      fill: '#cbdbe9',
      edge: '#ffffff',
      edgeWidth: 0.022,
      deep: '#b9cbdc',
      marks: [{ at: 0.04, width: 0.004, color: '#c9d7e5' }],
    },
    pieces: {
      coin: ['symbols-snowflake', 'symbols-star', 'objects-pennant'],
      block: ['nature-snowy-rock', 'nature-serac'],
      hazard: ['nature-ice-patch', 'nature-snowy-sharp-rocks'],
      prop: [
        'buildings-mountain-hut',
        'objects-summit-cairn',
        'objects-blank-signpost-snowy',
        'objects-route-wand',
      ],
    },
    heroes: choices(['ski-mountaineer'], flatWinter, flatCast),
  }),
  sportTheme({
    id: 'dirt-track',
    style: 'flat-cut',
    sky: ['#9fcbe6', '#eef5f1'],
    pit: '#3b2a1e',
    far: 'nature-bmx-countryside-layer-back',
    farLift: -0.04,
    mid: 'buildings-bmx-track-layer-mid',
    front: 'nature-grass-tuft',
    lane: ['objects-track-tape-post', 'nature-dirt-clod'],
    ground: { fill: '#9a6a43', edge: '#c48a55', edgeWidth: 0.02, deep: '#7c5333' },
    pieces: {
      coin: ['symbols-star', 'objects-medal', 'objects-stopwatch'],
      block: ['nature-dirt-roller', 'objects-hay-bale', 'nature-log'],
      hazard: ['nature-mud-puddle', 'nature-boulder'],
      prop: [
        'objects-bmx-start-gate',
        'objects-finish-post',
        'objects-marshal-flag',
        'objects-trophy',
      ],
    },
    heroes: choices(['bmx-rider'], flatAthletes, flatCast),
  }),
  sportTheme({
    id: 'pool',
    style: 'rounded-cartoon',
    sky: ['#a9dcee', '#eef8f6'],
    pit: '#12527f',
    far: 'buildings-aquatic-hall-layer-back',
    mid: 'buildings-lane-ropes-layer-mid',
    foreground: {
      asset: 'nature-pool-surface-layer-front',
      height: 0.2,
      lift: -0.14,
      opacity: 0.5,
    },
    swim: true,
    lane: ['objects-kickboard', 'objects-pull-buoy', 'objects-swim-cap'],
    ground: {
      fill: '#34a6d8',
      edge: '#d9f3fb',
      edgeWidth: 0.012,
      line: '#1d6e9c',
      deep: '#2183b8',
      marks: [
        { at: 0.075, width: 0.01, color: '#1b5f86' },
        { at: 0.03, width: 0.004, color: '#8fdcf5', dash: [0.07, 0.05] },
      ],
    },
    pieces: {
      coin: ['symbols-water-drop', 'objects-medal', 'symbols-star'],
      block: ['objects-float-crate', 'objects-inflatable-ring'],
      hazard: ['objects-inflatable-duck', 'objects-inflatable-crocodile'],
      prop: ['objects-pool-ladder', 'objects-lane-end-wall', 'objects-backstroke-flags'],
    },
    heroes: ['swimmer-crawl'],
  }),
  sportTheme({
    id: 'gym',
    style: 'flat-cut',
    sky: ['#e6ecf0', '#f6f1e6'],
    pit: '#2b5d93',
    far: 'buildings-gymnasium-layer-back',
    mid: 'buildings-gymnasium-layer-mid',
    front: 'objects-sneakers',
    lane: ['objects-basketball', 'objects-water-bottle', 'objects-chalk-bowl'],
    ground: {
      fill: '#c98f4e',
      edge: '#e6bd7a',
      edgeWidth: 0.02,
      deep: '#a97239',
      marks: [
        { at: 0.03, width: 0.004, color: '#f4efe4' },
        { at: 0.075, width: 0.004, color: '#c8412f' },
      ],
    },
    pieces: {
      coin: ['symbols-star', 'objects-medal', 'objects-stopwatch'],
      block: [
        'objects-vaulting-box',
        'objects-crash-mat',
        'objects-balance-beam',
        'objects-gym-bench',
      ],
      hazard: ['objects-traffic-cone', 'objects-exercise-ball', 'objects-springboard'],
      prop: [
        'objects-basketball-hoop',
        'objects-gymnastic-rings',
        'objects-parallel-bars',
        'objects-scoreboard',
      ],
    },
    heroes: choices(['gymnast', 'basketball-player'], flatAthletes, flatCast),
  }),
  sportTheme({
    id: 'beach',
    style: 'rounded-cartoon',
    sky: ['#7fcff0', '#f5f2dc'],
    pit: '#27a9c6',
    far: 'nature-beach-horizon-layer-back',
    farLift: -0.01,
    mid: 'nature-beach-shoreline-layer-mid',
    front: 'nature-dune-grass',
    lane: ['nature-seashell', 'nature-starfish', 'nature-driftwood'],
    ground: {
      fill: '#f1d89c',
      edge: '#fbeac2',
      edgeWidth: 0.03,
      line: '#30414b',
      deep: '#e0c07f',
      marks: [
        { at: 0.045, width: 0.003, color: '#e6c98a' },
        { at: 0.075, width: 0.003, color: '#e6c98a' },
        { at: 0.105, width: 0.003, color: '#e6c98a' },
      ],
    },
    pieces: {
      coin: ['objects-volleyball', 'symbols-star', 'objects-medal'],
      block: ['objects-sandcastle', 'objects-cooler-box'],
      hazard: ['animals-shore-crab', 'nature-seaweed-heap', 'nature-stones-pile'],
      prop: [
        'objects-volleyball-net',
        'buildings-lifeguard-tower',
        'objects-surfboard-rack',
        'nature-palm-tree',
        'objects-beach-umbrella',
        'buildings-beach-hut',
      ],
    },
    heroes: choices(['beach-volleyball-player', 'surfer', 'beachgoer', 'lifeguard'], roundedCast),
  }),
  sportTheme({
    id: 'surf-sea',
    style: 'rounded-cartoon',
    sky: ['#6fc8ef', '#eaf6f2'],
    pit: '#0d5a86',
    far: 'nature-open-water-horizon-layer-back',
    farLift: -0.01,
    mid: 'nature-open-water-swells-layer-mid',
    foreground: { asset: 'nature-breaking-wave-layer-front', height: 0.17, lift: -0.14 },
    lane: ['nature-foam-patch', 'nature-kelp-raft', 'objects-bodyboard'],
    ground: {
      fill: '#1f9bbf',
      edge: '#eefcff',
      edgeWidth: 0.02,
      line: '#1b5372',
      deep: '#157fa3',
      marks: [
        { at: 0.05, width: 0.004, color: '#7fdcf0', dash: [0.07, 0.05] },
        { at: 0.09, width: 0.004, color: '#5bc6e3', dash: [0.07, 0.05] },
      ],
    },
    pieces: {
      coin: ['symbols-star', 'symbols-water-drop', 'objects-medal'],
      block: ['objects-marker-buoy', 'nature-sea-rock'],
      hazard: ['animals-shark-fin', 'animals-jellyfish', 'nature-whitecap-crest'],
      prop: [
        'objects-board-pontoon',
        'objects-flag-buoy',
        'objects-warning-buoy',
        'vehicles-rescue-boat',
        'nature-peeling-wave',
        'vehicles-sailboat',
        'buildings-lighthouse',
      ],
    },
    heroes: choices(['surf-rider', 'surfer', 'beachgoer', 'lifeguard'], roundedCast),
  }),
]

// the drawing code reads the themes from the registry (an exported runtime carries one)
stripThemes.add(STRIP_THEMES)

/** the theme by id; an unknown id is the first theme */
export function stripTheme(id: string | undefined): StripTheme {
  return STRIP_THEMES.find((theme) => theme.id === id) ?? STRIP_THEMES[0]!
}

/** every library asset the theme draws (its hero left out: the fly-through's hero is the fly-through's) */
export function themeAssetIds(theme: StripTheme): string[] {
  const ids = [
    theme.backdrop,
    theme.far?.asset,
    theme.mid?.asset,
    theme.foreground?.asset,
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
