// SPDX-License-Identifier: Apache-2.0
/**
 * The explainer recipe for a video (docs/spec/video.md, 6, Explainer recipe): the CLI and MCP
 * server give it as `guide design video-explainer`, the in-app agent of a video document as
 * its guide topic `video-explainer`. Written from GladOffice's own rules and the rainbow
 * rebuild (video-gaps item 19, 2026-11-18). No imports: the CLI bundles this file as it is.
 */

/** the light hits the water at `P`, 45° from the normal; water bends it (n = 1.33) */
const P = [960, 540] as const
const IN = 45
const OUT = Math.round((Math.asin(Math.sin((IN * Math.PI) / 180) / 1.33) * 180 * 10) / Math.PI) / 10

/** a beam from `a` at `deg` below the horizontal, `length` px long, as a thin turned rect */
function beam(id: string, a: readonly number[], deg: number, length: number, fill: string) {
  const r = (deg * Math.PI) / 180
  const cx = a[0]! + (Math.cos(r) * length) / 2
  const cy = a[1]! + (Math.sin(r) * length) / 2
  const round = (n: number) => Math.round(n * 10) / 10
  return {
    op: 'addElement',
    page: 0,
    element: {
      type: 'shape',
      id,
      shapeId: 'rect',
      x: round(cx - length / 2),
      y: round(cy - 4),
      width: length,
      height: 8,
      rotation: round(deg),
      fill,
    },
  }
}

/** draw-on: the clip opens from the beam's start to its end */
const drawOn = (id: string, at: number, duration: number) => ({
  op: 'addAnimation',
  id,
  effect: 'keyframes',
  at,
  duration,
  params: {
    kf: JSON.stringify([
      { offset: 0, inset: [0, 100, 0, 0], ease: 'glide' },
      { offset: 1, inset: [0, 0, 0, 0] },
    ]),
  },
})

/** the worked example: one beam bent at the water, its angle computed, its label on the spoken word */
export const EXPLAINER_EXAMPLE_OPS: Record<string, unknown>[] = [
  { op: 'setSceneLength', page: 0, length: 6000 },
  { op: 'setNotes', page: 0, text: 'explainer\nkey 4500' },
  {
    op: 'addElement',
    page: 0,
    element: {
      type: 'shape',
      id: 'water',
      shapeId: 'rect',
      x: 0,
      y: 540,
      width: 1920,
      height: 540,
      fill: '#1d3b66',
    },
  },
  // incoming: 45° below the horizontal, ending at P
  beam('in', [P[0] - 400, P[1] - 400], IN, 566, '#f4f1e8'),
  // refracted: 90° - OUT below the horizontal, from P
  beam('out', P, 90 - OUT, 400, '#ffb547'),
  drawOn('in', 600, 900),
  drawOn('out', 2050, 900),
  {
    op: 'addElement',
    page: 0,
    element: {
      type: 'text',
      id: 'lab',
      text: `bends to ${OUT}°`,
      x: 1080,
      y: 600,
      width: 340,
      height: 60,
      fontSize: 44,
      color: '#ffffff',
    },
  },
  // "bends" is spoken at 2140 ms (the narration's word timings): the label lands 80 ms before
  { op: 'addAnimation', id: 'lab', effect: 'fade', at: 2060, duration: 300 },
  {
    op: 'addElement',
    page: 0,
    element: {
      type: 'text',
      id: 'note',
      text: 'Illustrative, not to scale',
      x: 1400,
      y: 980,
      width: 420,
      height: 40,
      fontSize: 28,
      color: '#c9d4e6',
    },
  },
]

export const VIDEO_EXPLAINER_GUIDE = `Explainer and diagram videos: read this with guide video-motion when a video explains how something works (light through a drop, a pump, a tax rule). An explainer is one argument made visible; it reads as a film when the viewer watches the point being proven, not a list of facts appearing.

### 1. One point, one example, one proof

- One point: write it as one sentence before any op ("water bends light more for violet than for red, so white light splits"). Anything that does not serve it goes.
- One running example: a single drop, a single pump, a single household. Every shot or step builds on it; never switch examples halfway.
- One visible change proves the point: the thing the viewer sees change (the beam splitting into colours, the level rising, the bill shrinking). Plan it first; it is the signature shot and lands on the key spoken phrase.

### 2. Draw from the numbers, not by eye

- Compute every position from a formula or the data: a ray's angle from the law it shows (refraction: sin θ2 = sin θ1 / n), a bar's height from its value on one shared zero, a point on a circle from its angle. Write the computation in your script and pass the results as x, y, width, height and rotation; never nudge a diagram into place by eye.
- A thin straight element (a beam, a leader, an axis) is a rect of the line's length, centred on the line's midpoint and turned by its angle; it draws on with a keyframes clip from inset [0, 100, 0, 0] to [0, 0, 0, 0].
- Keep one scale for the whole film. Where the picture must exaggerate (angles widened so they can be seen, a drop the size of the frame), say so on screen with a small label "Illustrative, not to scale".

### 3. Colour and words

- One colour per quantity, the same in every shot (each wavelength its own colour, input and output in two). A page whose colours each stand for a quantity says so with a notes line palette spectrum or palette data (setNotes), so design check does not count them as too many colours.
- Labels appear on the word that names them: take the time each word is spoken from the narration's word timings and land the label 40-120 ms before it (its at). A label sits beside what it names, never on it, with a short leader if needed.
- Captions carry the narration (setCaptions); on-screen words are only labels and the one key phrase. A chart highlights the one series that proves the point in its colour and greys the rest; its labels sit on the data, never in a legend.

### 4. A single-shot explainer

One diagram built up over the whole film, under one camera, is a single-shot explainer. Shot length, camera variety and transition rules relax for it: put the line explainer in the scene's notes (setNotes) and design check does not ask you to split it. The rest still holds: nothing still for more than 1.5 s (the diagram keeps building), the end holds a tenth of the film (1-2 s) after the last arrival, and the camera may push once to the detail that proves the point (name that moment with key <ms> in the notes). It is the hero form of guide video-motion for an argument: after every change, look at frames at each key moment (its frame-check loop).

### 5. Worked example

A 6 s explainer of light bending at a water surface. The beam meets the water at P (960, 540), 45° from the normal; with n = 1.33 it bends to ${OUT}° (asin(sin 45° / 1.33)). Each beam is a rect turned by its angle, its centre half its length along it from its start; it draws on when the narration reaches it, and the label lands on the word "bends" (2140 ms):
${EXPLAINER_EXAMPLE_OPS.map((op) => JSON.stringify(op)).join('\n')}
Then design check, and look at the frames at the key moment: the bend reads at a glance, the label names it, nothing is placed by eye.`
