// SPDX-License-Identifier: Apache-2.0
/**
 * The depth road's scenery themes (docs/spec/fly-through.md, 3.3): light field recipes
 * (docs/spec/video.md, 14) of the `grid` and `tunnel` forms, dust and glows, each readable
 * behind slide text: the light stays faint where a title sits, and a darker band lies over
 * the middle of the frame.
 *
 * A recipe's layers are placed relative to the camera (their `x` and `z` from it; `y` as
 * written): `fly-through/road/scene.ts` moves them with the camera and keeps the rings, the waves
 * and the dust still in the world as it flies.
 */
import type { LightField } from '../../types-lightfield'
import type { Landscape } from './landscape'
import { roadThemes } from '../theme-registry'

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

// Shared ice textures and atmosphere; the four courses have different silhouettes and landmarks.
const channel = {
  color: '#cfe3f2',
  half: 620,
  walls: { height: 160, color: '#93adc4', inner: '#e6f2fb', lip: '#ffffff', bank: 0.6 },
}
const iceNight = {
  sky: [
    { at: 0, color: '#060b1f' },
    { at: 0.32, color: '#1b2a52' },
    { at: 0.5, color: '#3a4c7a' },
  ],
  stars: { count: 96, alpha: 0.78 },
  night: { glow: '#fff2c8' },
}
const iceTheme = (id: string, seed: number, landscape: Landscape): RoadTheme => ({
  id,
  field: { seed, layers: [] },
  band: { color: '#ffffff', alpha: 0 },
  landscape,
})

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
      // lifted from #02040c (owner, 2026-11-29): boards over the default space stay readable
      background: '#08122a',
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
        { kind: 'glow', colors: ['#3a5cff'], size: 2400, z: -16000, alpha: 0.35 },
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
      posts: { color: '#4a4f57' },
      start: true,
      finish: true,
    },
  },
  iceTheme('ice-forest', 29, {
    sky: [
      { at: 0, color: '#3d7fd1' },
      { at: 0.32, color: '#89b9df' },
      { at: 0.5, color: '#dcebf7' },
    ],
    sun: { x: 0.25, y: 0.13, size: 32, color: '#fff6dd' },
    clouds: { count: 5, color: '#ffffff', alpha: 0.64, speed: 9 },
    mountains: [
      { color: '#a7bacb', snow: '#f4f8fc', height: 0.53, snowline: 0.17, peaks: 3 },
      { color: '#829cae', snow: '#ebf3f8', height: 0.31, snowline: 0.13, peaks: 5 },
    ],
    ground: { far: '#e3edf6', near: '#ffffff' },
    course: channel,
    props: [
      {
        kind: 'pine',
        spacing: 520,
        offset: 280,
        rows: 2,
        colors: ['#254e57', '#f8fcff'],
        skip: 0.12,
      },
      { kind: 'fence', spacing: 300, offset: 90, skip: 0 },
      { kind: 'floodlight', spacing: 2400, offset: 180, skip: 0.12 },
      {
        kind: 'flags',
        spacing: 560,
        offset: 165,
        stops: 'all',
        colors: ['#a44d36', '#f4bc57'],
        skip: 0,
      },
    ],
    snow: { count: 58, size: 2.2, speed: 57 },
  }),
  iceTheme('ice-alpine', 43, {
    sky: [
      { at: 0, color: '#2f73c8' },
      { at: 0.35, color: '#9bc8ed' },
      { at: 0.5, color: '#e6f1fa' },
    ],
    sun: { x: 0.75, y: 0.13, size: 43, color: '#fff9dc' },
    mountains: [
      { color: '#b3c6d7', snow: '#f4f9fc', height: 0.93, snowline: 0.08, peaks: 2 },
      { color: '#8da8bf', snow: '#ffffff', height: 0.77, snowline: 0.12, peaks: 3 },
      { color: '#738ba3', snow: '#e8f3fb', height: 0.47, snowline: 0.1, peaks: 5 },
    ],
    ground: { far: '#e0eaf4', near: '#ffffff' },
    course: channel,
    props: [
      { kind: 'rock', spacing: 680, offset: 320, skip: 0.25, colors: ['#748397', '#f4f8ff'] },
      { kind: 'fence', spacing: 390, offset: 130, side: 'right', skip: 0 },
      {
        kind: 'flags',
        spacing: 650,
        offset: 145,
        stops: 'all',
        side: 'left',
        colors: ['#bd6a32', '#ffcb78'],
        skip: 0,
      },
    ],
  }),
  iceTheme('ice-night', 53, {
    ...iceNight,
    mountains: [
      { color: '#293659', snow: '#8493b0', height: 0.57, snowline: 0.25, peaks: 3 },
      { color: '#202d48', snow: '#657e9d', height: 0.34, snowline: 0.21, peaks: 5 },
    ],
    ground: { far: '#26324d', near: '#7d8fb0' },
    groundY: -720,
    course: {
      ...channel,
      color: '#9fb7d6',
      walls: { ...channel.walls, color: '#657fa1', inner: '#adbedb', lip: '#dce7f1' },
    },
    props: [
      { kind: 'floodlight', spacing: 900, offset: 130, skip: 0, colors: ['#46526d', '#d9e2ed'] },
      {
        kind: 'pine',
        spacing: 760,
        offset: 540,
        rows: 2,
        colors: ['#1b3340', '#8198b3'],
        skip: 0.31,
      },
      {
        kind: 'hut',
        spacing: 1000,
        offset: 380,
        side: 'left',
        stops: 'first',
        skip: 0,
        colors: ['#785446', '#aabdd1'],
      },
    ],
    posts: { color: '#657791' },
  }),
  iceTheme('ice-oval', 61, {
    ...iceNight,
    ground: { far: '#556c89', near: '#c4d5e4' },
    course: {
      color: '#b9cde4',
      half: 900,
      lanes: { color: '#f9fcff', count: 2, markers: '#ae5848' },
    },
    props: [
      { kind: 'floodlight', spacing: 1100, offset: 190, skip: 0 },
      {
        kind: 'fence',
        spacing: 360,
        offset: 90,
        height: [102, 102],
        colors: ['#396b9d', '#edf6fb'],
        padded: true,
        skip: 0,
      },
      {
        kind: 'grandstand',
        spacing: 3700,
        offset: 360,
        side: 'right',
        colors: ['#92a6bc', '#547394', '#b67a52', '#9fc1dd', '#d6caa5'],
        skip: 0.16,
      },
      {
        kind: 'hut',
        spacing: 1200,
        offset: 280,
        side: 'left',
        stops: 'first',
        skip: 0,
        colors: ['#3f6787', '#dce8f2'],
      },
    ],
  }),
]

// the drawing code reads the themes from the registry (an exported runtime carries one)
roadThemes.add(ROAD_THEMES)

/** a theme by id; an unknown id: the first */
export const roadTheme = (id: string | undefined): RoadTheme =>
  ROAD_THEMES.find((t) => t.id === id) ?? ROAD_THEMES[0]!
