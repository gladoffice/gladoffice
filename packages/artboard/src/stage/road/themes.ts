// SPDX-License-Identifier: Apache-2.0
/**
 * The depth road's scenery themes (docs/spec/slides-stage.md, 3.3): light field recipes
 * (docs/spec/video.md, 14) of the `grid` and `tunnel` forms, dust and glows, each readable
 * behind slide text: the light stays faint where a title sits, and a darker band lies over
 * the middle of the frame.
 *
 * A recipe's layers are placed relative to the camera (their `x` and `z` from it; `y` as
 * written): `stage/road/scene.ts` moves them with the camera and keeps the rings, the waves
 * and the dust still in the world as it flies.
 */
import type { LightField } from '../../types-lightfield'
import type { Landscape } from './landscape'

/** a colour stop of the sky under the light, `at` 0 the frame's top, 1 its bottom */
export interface SkyStop {
  at: number
  color: string
}

export interface RoadTheme {
  id: string
  /** the scenery, its layers relative to the camera */
  field: LightField
  /** a gradient under the light (where the field has no background) */
  sky?: SkyStop[]
  /** the darker centre band behind the slide's text: its colour and its darkness, 0–1 */
  band: { color: string; alpha: number }
  /** an outdoor scene painted under the light (./landscape.ts) */
  landscape?: Landscape
}

/** the near ends of the tubes lie this far behind the camera, out of view */
const BEHIND = 900

export const ROAD_THEMES: RoadTheme[] = [
  {
    // a grid tunnel in magenta and cyan
    id: 'neon',
    field: {
      seed: 7,
      background: '#06020e',
      bloom: 0.9,
      layers: [
        {
          kind: 'strands',
          form: 'grid',
          colors: ['#ff2bd6', '#8a3cff', '#19e6ff'],
          count: 60,
          points: 48,
          spread: 2700,
          radius: 1250,
          length: 7200,
          z: -7200 + BEHIND,
          freq: 1.6,
          flow: 0,
          width: 2,
          alpha: 0.75,
        },
        {
          kind: 'dust',
          shape: 'sphere',
          colors: ['#ff7ae6', '#8ff3ff'],
          count: 420,
          radius: 2400,
          size: 2.2,
          alpha: 0.9,
          twinkle: 0.6,
        },
        { kind: 'glow', colors: ['#6a2cff'], size: 2600, z: -15000, alpha: 0.22 },
      ],
    },
    band: { color: '#06020e', alpha: 0.5 },
  },
  {
    // a grid floor running to a low sun
    id: 'sunset',
    field: {
      seed: 11,
      bloom: 1,
      layers: [
        {
          kind: 'strands',
          form: 'grid',
          colors: ['#ff4f9a', '#ffb347'],
          count: 72,
          points: 40,
          spread: 4200,
          // no height: both walls lie on one floor
          radius: 0,
          y: -520,
          length: 9000,
          z: -9000 + BEHIND,
          freq: 1.2,
          flow: 0,
          width: 1.6,
          alpha: 0.6,
        },
        { kind: 'glow', colors: ['#ff8a50'], size: 3400, y: 260, z: -17000, alpha: 0.38 },
        {
          kind: 'dust',
          shape: 'sphere',
          colors: ['#ffd2a8', '#ff8fb4'],
          count: 180,
          radius: 2400,
          size: 2,
          alpha: 0.7,
          twinkle: 0.5,
        },
      ],
    },
    sky: [
      { at: 0, color: '#120726' },
      { at: 0.32, color: '#3a1450' },
      { at: 0.47, color: '#b8406e' },
      { at: 0.5, color: '#f08a5d' },
      { at: 0.505, color: '#24092f' },
      { at: 1, color: '#0b0414' },
    ],
    band: { color: '#120726', alpha: 0.35 },
  },
  {
    // a tunnel of strands with dust, deep blue
    id: 'night',
    field: {
      seed: 5,
      background: '#02040c',
      bloom: 0.8,
      layers: [
        {
          kind: 'strands',
          form: 'tunnel',
          colors: ['#2f5fff', '#9fd4ff', '#ffffff'],
          count: 54,
          points: 110,
          radius: 2300,
          length: 8000,
          z: -8000 + BEHIND,
          amp: 160,
          freq: 0.5,
          twist: 0.1,
          phaseSpread: 4,
          flow: 0.3,
          width: 1.5,
          alpha: 0.6,
        },
        {
          kind: 'dust',
          shape: 'sphere',
          colors: ['#d6e6ff', '#7fa8ff'],
          count: 1300,
          radius: 2600,
          size: 2.4,
          alpha: 1,
          twinkle: 0.7,
        },
        { kind: 'glow', colors: ['#3a5cff'], size: 2400, z: -16000, alpha: 0.2 },
      ],
    },
    band: { color: '#02040c', alpha: 0.45 },
  },
  {
    // a ski course between snowy pines, under a blue sky with white mountains
    id: 'snow',
    field: { seed: 3, layers: [] },
    band: { color: '#ffffff', alpha: 0 },
    landscape: {
      sky: [
        { at: 0, color: '#3d7fd1' },
        { at: 0.32, color: '#7fb2e6' },
        { at: 0.5, color: '#dcebf7' },
      ],
      sun: { x: 0.78, y: 0.14, size: 34, color: '#fff8e1' },
      clouds: { count: 7, color: '#ffffff', alpha: 0.85, speed: 14 },
      mountains: [
        { color: '#9fb3c8', snow: '#f4f8fc', height: 0.62, snowline: 0.3, peaks: 3 },
        { color: '#7f97b0', snow: '#ffffff', height: 0.42, snowline: 0.26, peaks: 5 },
      ],
      ground: { far: '#e3edf6', near: '#ffffff' },
      course: { lines: 'rgba(80,130,190,0.35)' },
      props: [
        {
          kind: 'pine',
          spacing: 700,
          offset: 260,
          rows: 2,
          height: [650, 1150],
          colors: ['#1f4d3a', '#f7fbff'],
        },
      ],
      snow: { count: 140, size: 2.6, speed: 70 },
    },
  },
  {
    // a race track with kerbs, tyre walls, armco and grandstands; every slide on a gantry
    id: 'circuit',
    field: { seed: 9, layers: [] },
    band: { color: '#ffffff', alpha: 0 },
    landscape: {
      sky: [
        { at: 0, color: '#2f7bd6' },
        { at: 0.36, color: '#86bdf0' },
        { at: 0.5, color: '#e2eefa' },
      ],
      sun: { x: 0.2, y: 0.12, size: 30, color: '#fffbe8' },
      clouds: { count: 6, color: '#ffffff', alpha: 0.8, speed: 10 },
      mountains: [
        { color: '#8fb389', snow: '#8fb389', height: 0.32, snowline: 1, peaks: 2 },
        { color: '#5f9455', snow: '#5f9455', height: 0.2, snowline: 1, peaks: 3 },
      ],
      ground: { far: '#a9c99a', near: '#4f9a45' },
      groundY: -820,
      course: { color: '#3a3d42', half: 720, kerbs: ['#d8322e', '#f4f4f4'] },
      props: [
        { kind: 'tyres', spacing: 420, offset: 180, colors: ['#1c1d20', '#e8e8e8'], skip: 0.15 },
        { kind: 'armco', spacing: 420, offset: 420, skip: 0 },
        {
          kind: 'grandstand',
          spacing: 3600,
          offset: 760,
          side: 'right',
          skip: 0.35,
          colors: ['#e6e8ec', '#2a64c4'],
        },
        { kind: 'cone', spacing: 900, offset: 60, skip: 0.6 },
      ],
      posts: { color: '#4a4f57', face: '#23262c' },
      start: true,
      finish: true,
    },
  },
]

/** a theme by id; an unknown id: the first */
export const roadTheme = (id: string | undefined): RoadTheme =>
  ROAD_THEMES.find((t) => t.id === id) ?? ROAD_THEMES[0]!
