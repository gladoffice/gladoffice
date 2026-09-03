import { nanoid } from 'nanoid'
import {
  createEllipse,
  createGroup,
  createPath,
  createRect,
  createText,
} from '../model/factories'
import type {
  AnimatableProperty,
  AnimTrack,
  Easing,
  KeyframeValue,
  Project,
} from '../model/types'

export const INTRO_SAMPLE_PROJECT_ID = 'svg-motion-intro-sample'

type TrackPoint = [time: number, value: KeyframeValue, easing?: Easing]

function track(nodeId: string, property: AnimatableProperty, points: TrackPoint[]): AnimTrack {
  return {
    id: nanoid(),
    nodeId,
    property,
    keyframes: points.map(([time, value, easing]) => ({
      id: nanoid(),
      time,
      value,
      easing: easing ?? { kind: 'linear' },
    })),
  }
}

const ease = (name: Extract<Easing, { kind: 'preset' }>['name']): Easing => ({ kind: 'preset', name })

export function createIntroSample(): Project {
  const panel = createRect({
    name: 'Night panel',
    width: 640,
    height: 400,
    rx: 32,
    transform: { x: 80, y: 100 },
    fill: {
      kind: 'linear-gradient',
      from: { x: 80, y: 100 },
      to: { x: 720, y: 500 },
      stops: [
        { offset: 0, color: '#172746', opacity: 1 },
        { offset: 1, color: '#111827', opacity: 1 },
      ],
    },
  })
  const halo = createEllipse({
    name: 'Halo',
    rx: 128,
    ry: 128,
    opacity: 0.18,
    transform: { x: 400, y: 302 },
    fill: { kind: 'solid', color: '#3d7df5' },
  })
  const orbit = createPath({
    name: 'Orbit draw',
    d: 'M54 -35 C105 -35 143 7 143 60 C143 113 105 155 54 155 C3 155 -35 113 -35 60 C-35 7 3 -35 54 -35 Z',
    opacity: 0.55,
    transform: { x: 346, y: 242 },
    fill: { kind: 'none' },
    stroke: {
      paint: { kind: 'solid', color: '#8fb7ff' },
      width: 3,
      cap: 'round',
      join: 'round',
      dash: [600, 600],
      dashOffset: 600,
    },
  })
  const mark = createPath({
    name: 'Morphing spark',
    d: 'M0 60 C40 60 54 46 54 6 C54 46 68 60 108 60 C68 60 54 74 54 114 C54 74 40 60 0 60 Z',
    transform: { x: 346, y: 242, anchorX: 54, anchorY: 60 },
    fill: { kind: 'solid', color: '#3d7df5' },
  })
  const leftBar = createRect({
    name: 'Left beam',
    width: 90,
    height: 10,
    rx: 5,
    transform: { x: 226, y: 297, anchorX: 45, anchorY: 5 },
    fill: { kind: 'solid', color: '#c8d9ff' },
  })
  const rightBar = createRect({
    name: 'Right beam',
    width: 90,
    height: 10,
    rx: 5,
    transform: { x: 484, y: 297, anchorX: 45, anchorY: 5 },
    fill: { kind: 'solid', color: '#c8d9ff' },
  })
  const dotA = createEllipse({
    name: 'Signal dot A',
    rx: 8,
    ry: 8,
    transform: { x: 247, y: 218 },
    fill: { kind: 'solid', color: '#f5b740' },
  })
  const dotB = createEllipse({
    name: 'Signal dot B',
    rx: 5,
    ry: 5,
    transform: { x: 558, y: 384 },
    fill: { kind: 'solid', color: '#8fb7ff' },
  })
  const title = createText({
    name: 'Title',
    text: 'MAKE MOTION',
    fontFamily: 'IBM Plex Sans, sans-serif',
    fontSize: 28,
    fontWeight: 600,
    textAnchor: 'middle',
    transform: { x: 400, y: 450 },
    fill: { kind: 'solid', color: '#eef4ff' },
  })
  const caption = createText({
    name: 'Caption',
    text: 'Shape. Time. Ease.',
    fontFamily: 'IBM Plex Mono, monospace',
    fontSize: 12,
    fontWeight: 500,
    textAnchor: 'middle',
    transform: { x: 400, y: 474 },
    fill: { kind: 'solid', color: '#8fa0bd' },
  })
  const artwork = createGroup({
    name: 'Logo assembly',
    children: [halo.id, orbit.id, leftBar.id, rightBar.id, mark.id, dotA.id, dotB.id, title.id, caption.id],
  })

  const startPath = mark.d
  const finishPath = 'M0 60 C30 60 54 36 54 6 C54 36 78 60 108 60 C78 60 54 84 54 114 C54 84 30 60 0 60 Z'
  const tracks: AnimTrack[] = [
    track(halo.id, 'opacity', [[0, 0], [350, 0, ease('easeOutQuad')], [1250, 0.22, ease('easeOutCubic')], [3000, 0.12]]),
    track(halo.id, 'scaleX', [[0, 0.3, ease('easeOutCubic')], [1250, 1.08, ease('easeInOutCubic')], [3000, 1]]),
    track(halo.id, 'scaleY', [[0, 0.3, ease('easeOutCubic')], [1250, 1.08, ease('easeInOutCubic')], [3000, 1]]),
    track(orbit.id, 'dashOffset', [[0, 600], [300, 600, ease('easeInOutCubic')], [2100, 0, ease('easeOutQuad')], [3000, -90]]),
    track(orbit.id, 'rotation', [[0, -35, ease('easeOutCubic')], [2100, 0, ease('easeInOutQuad')], [3000, 8]]),
    track(mark.id, 'scaleX', [[0, 0.05, ease('easeOutBack')], [950, 1.12, ease('easeInOutQuad')], [1350, 1]]),
    track(mark.id, 'scaleY', [[0, 0.05, ease('easeOutBack')], [950, 1.12, ease('easeInOutQuad')], [1350, 1]]),
    track(mark.id, 'rotation', [[0, -45, ease('easeOutCubic')], [1250, 0]]),
    track(mark.id, 'fillColor', [[0, '#3d7df5', ease('easeInOutCubic')], [1800, '#75a4ff', ease('easeInOutQuad')], [3000, '#f5b740']]),
    track(mark.id, 'pathD', [[0, startPath], [900, startPath, ease('easeOutBack')], [1900, finishPath]]),
    track(leftBar.id, 'x', [[0, 136, ease('easeOutCubic')], [800, 226]]),
    track(leftBar.id, 'opacity', [[0, 0], [180, 0], [780, 1]]),
    track(rightBar.id, 'x', [[0, 574, ease('easeOutCubic')], [800, 484]]),
    track(rightBar.id, 'opacity', [[0, 0], [180, 0], [780, 1]]),
    track(dotA.id, 'y', [[0, 168, ease('easeOutBounce')], [1300, 218]]),
    track(dotA.id, 'opacity', [[0, 0], [450, 0], [1050, 1]]),
    track(dotB.id, 'x', [[0, 618, ease('easeOutBack')], [1550, 558]]),
    track(dotB.id, 'opacity', [[0, 0], [850, 0], [1450, 1]]),
    track(title.id, 'y', [[0, 470, ease('easeOutCubic')], [1700, 470, ease('easeOutCubic')], [2300, 450]]),
    track(title.id, 'opacity', [[0, 0], [1650, 0], [2250, 1]]),
    track(caption.id, 'opacity', [[0, 0], [2050, 0, ease('easeOutQuad')], [2700, 1]]),
  ]

  return {
    version: 1,
    id: INTRO_SAMPLE_PROJECT_ID,
    name: 'Intro: Make Motion',
    width: 800,
    height: 600,
    background: '#0b1020',
    fps: 30,
    duration: 3000,
    nodes: {
      [panel.id]: panel,
      [artwork.id]: artwork,
      [halo.id]: halo,
      [orbit.id]: orbit,
      [leftBar.id]: leftBar,
      [rightBar.id]: rightBar,
      [mark.id]: mark,
      [dotA.id]: dotA,
      [dotB.id]: dotB,
      [title.id]: title,
      [caption.id]: caption,
    },
    rootIds: [panel.id, artwork.id],
    tracks,
  }
}
