// SPDX-License-Identifier: Apache-2.0
// The drawn subjects' people (docs/spec/svg-asset-library.md, 6): two figures, one seen from
// the front and one from the side, on the humanoid rig, so the rig's shared motions play on
// them; each character gives its measures, its colours and what it wears.
import { blob, circle, limb, line, oval, path, rect, subject } from './lib.mjs'

const GROUND = 940
const SKIN = {
  deep: ['#8A5438', { shade: '#74432B' }],
  brown: ['#B9784F', { shade: '#A2653F' }],
  tan: ['#DDA077', { shade: '#C78A62' }],
  light: ['#F1BE9C', { shade: '#DDA683' }],
}

/** the front figure's joints for a height `tall`, `head` its head's share */
function frontJoints(tall) {
  const y = (share) => GROUND - share * tall
  const w = tall / 860
  const side = (s) => ({
    shoulder: [500 + s * 84 * w, y(0.785)],
    elbow: [500 + s * 97 * w, y(0.63)],
    wrist: [500 + s * 101 * w, y(0.488)],
    fingers: [500 + s * 99 * w, y(0.4)],
    hip: [500 + s * 41 * w, y(0.51)],
    knee: [500 + s * 45 * w, y(0.27)],
    ankle: [500 + s * 47 * w, y(0.052)],
    toe: [500 + s * 58 * w, y(0.01)],
  })
  return {
    w,
    y,
    l: side(1),
    r: side(-1),
    hips: [500, y(0.51)],
    spine: [500, y(0.57)],
    chest: [500, y(0.67)],
    neck: [500, y(0.8)],
  }
}

const bonesOf = (j, head, crown, extra) => {
  const limbs = (s) => ({
    [`upper-arm-${s}`]: { pivot: j[s].shoulder },
    [`forearm-${s}`]: { pivot: j[s].elbow },
    [`hand-${s}`]: { pivot: j[s].wrist, tip: j[s].fingers },
    [`thigh-${s}`]: { pivot: j[s].hip },
    [`shin-${s}`]: { pivot: j[s].knee },
    [`foot-${s}`]: { pivot: j[s].ankle, tip: j[s].toe },
  })
  const all = {
    root: { pivot: [500, GROUND] },
    hips: { pivot: j.hips },
    spine: { pivot: j.spine },
    chest: { pivot: j.chest },
    neck: { pivot: j.neck },
    head: { pivot: head, tip: crown },
    ...limbs('l'),
    ...limbs('r'),
    ...extra,
  }
  const r = (p) => p.map((v) => Math.round(v * 10) / 10)
  return Object.fromEntries(
    Object.entries(all).map(([id, b]) => [
      id,
      { ...b, pivot: r(b.pivot), ...(b.tip ? { tip: r(b.tip) } : {}) },
    ]),
  )
}

/** a hand hanging from the wrist: palm, fingers together, a thumb towards the body */
function hand(paint, [wx, wy], [fx, fy], w, thumb, size = 1) {
  const u = w * size
  const len = Math.hypot(fx - wx, fy - wy)
  const [dx, dy] = [(fx - wx) / len, (fy - wy) / len]
  const at = (a, b) => [wx + dx * a + -dy * b * thumb, wy + dy * a + dx * b * thumb]
  return [
    blob(
      paint,
      at(-10 * u, -13 * u),
      at(-10 * u, 13 * u),
      at(len * 0.36, 19 * u),
      at(len * 0.7, 17 * u),
      at(len * 0.98, 8 * u),
      at(len * 0.98, -6 * u),
      at(len * 0.62, -17 * u),
      at(len * 0.3, -18 * u),
    ),
    limb(paint, ...at(len * 0.26, -11 * u), 8 * u, ...at(len * 0.66, -21 * u), 6 * u),
  ]
}

/**
 * The figure seen from the front. `wear`: `top`, `legs`, `shoes`, `sole` paints, `sleeve`
 * (`long`, `short`), `gloves`; `face`, `hair`, `behind` (drawn behind the body), `torso` and
 * `onHead` add the character's own shapes, each given the joints.
 */
function front({
  tall = 860,
  headShare = 0.142,
  headWidth = 0.78,
  wear,
  own = {},
  extra,
  size,
  ...meta
}) {
  const j = frontJoints(tall)
  const { w } = j
  const crown = GROUND - tall
  const hh = tall * headShare
  const hw = (hh * headWidth) / 2
  const chin = crown + hh
  const headPivot = [500, chin - hh * 0.04]
  const f = { j, w, crown, hh, hw, chin, x: 500, eye: crown + hh * 0.56 }
  const { top, legs, shoes, sole = 'light', sleeve = 'long' } = wear
  const arm = (s) => {
    const { shoulder, elbow, wrist, fingers } = j[s]
    const lower = sleeve === 'long' ? top : 'skin'
    const cuff = [
      elbow[0] + (shoulder[0] - elbow[0]) * 0.36,
      elbow[1] + (shoulder[1] - elbow[1]) * 0.36,
    ]
    return [
      [`hand-${s}`, hand(wear.gloves ?? 'skin', wrist, fingers, w, s === 'l' ? -1 : 1)],
      [
        `forearm-${s}`,
        limb(lower, ...elbow, 23 * w, ...wrist, 15.5 * w),
        sleeve === 'long' ? (own.cuff?.(f, wrist, elbow) ?? []) : [],
      ],
      [
        `upper-arm-${s}`,
        sleeve === 'long' ? [] : limb('skin', ...shoulder, 22 * w, ...elbow, 22 * w),
        sleeve === 'long'
          ? limb(top, ...shoulder, 28 * w, ...elbow, 23.5 * w)
          : limb(top, ...shoulder, 28 * w, ...cuff, 28 * w),
      ],
    ]
  }
  const leg = (s) => {
    const { hip, knee, ankle } = j[s]
    const m = s === 'l' ? 1 : -1
    const [ax] = ankle
    const o = (v) => ax + m * v * w
    return [
      [
        `foot-${s}`,
        path(
          shoes,
          `M${o(-21)} ${GROUND - 74 * w}L${o(21)} ${GROUND - 74 * w}Q${o(24)} ${GROUND - 40 * w} ${o(40)} ${GROUND - 26 * w}Q${o(48)} ${GROUND - 14 * w} ${o(46)} ${GROUND - 6 * w}L${o(-24)} ${GROUND - 6 * w}Q${o(-28)} ${GROUND - 40 * w} ${o(-21)} ${GROUND - 74 * w}Z`,
        ),
        path(
          sole,
          `M${o(-26)} ${GROUND - 11 * w}L${o(47)} ${GROUND - 11 * w}L${o(47)} ${GROUND}L${o(-26)} ${GROUND}Z`,
        ),
      ],
      [
        `shin-${s}`,
        limb(legs, ...knee, 32 * w, ax, GROUND - 50 * w, 24 * w),
        own.hem?.(f, s) ?? [],
      ],
      [`thigh-${s}`, limb(legs, ...hip, 43 * w, ...knee, 32.5 * w)],
    ]
  }
  const X = (v) => 500 + v * w
  const ys = j.r.shoulder[1]
  const hipY = j.hips[1]
  const body = (paint, low) =>
    path(
      paint,
      `M${X(-30)} ${ys - 28 * w}L${X(30)} ${ys - 28 * w}Q${X(88)} ${ys - 26 * w} ${X(101)} ${ys + 4 * w}Q${X(106)} ${ys + 40 * w} ${X(80)} ${ys + 74 * w}Q${X(72)} ${ys + 130 * w} ${X(84)} ${low}L${X(-84)} ${low}Q${X(-72)} ${ys + 130 * w} ${X(-80)} ${ys + 74 * w}Q${X(-106)} ${ys + 40 * w} ${X(-101)} ${ys + 4 * w}Q${X(-88)} ${ys - 26 * w} ${X(-30)} ${ys - 28 * w}Z`,
    )
  const parts = [
    ...(own.behind?.(f) ?? []),
    ...leg('l'),
    ...leg('r'),
    [
      'hips',
      path(
        legs,
        `M${X(-80)} ${hipY - 60 * w}L${X(80)} ${hipY - 60 * w}L${X(85)} ${hipY + 6 * w}Q${X(60)} ${hipY + 40 * w} ${X(3)} ${hipY + 44 * w}L${X(-3)} ${hipY + 44 * w}Q${X(-60)} ${hipY + 40 * w} ${X(-85)} ${hipY + 6 * w}Z`,
      ),
    ],
    ...arm('l'),
    ...arm('r'),
    ['neck', rect('skin.shade', X(-19), chin - 24 * w, 38 * w, ys - chin + 10 * w)],
    [
      'chest',
      body(top, hipY + 4 * w),
      path(
        'skin.shade',
        `M${X(-19)} ${ys - 30 * w}L${X(19)} ${ys - 30 * w}Q${X(16)} ${ys - 6 * w} ${X(0)} ${ys - 2 * w}Q${X(-16)} ${ys - 6 * w} ${X(-19)} ${ys - 30 * w}Z`,
      ),
      own.torso?.(f) ?? [],
    ],
    [
      'head',
      own.hairBack?.(f) ?? [],
      own.ears === false
        ? []
        : [
            oval('skin.shade', 500 - hw, f.eye + hh * 0.05, hh * 0.06, hh * 0.09),
            oval('skin.shade', 500 + hw, f.eye + hh * 0.05, hh * 0.06, hh * 0.09),
          ],
      path(
        'skin',
        `M${500 - hw} ${crown + hh * 0.42}Q${500 - hw} ${crown + hh * 0.06} 500 ${crown + hh * 0.05}Q${500 + hw} ${crown + hh * 0.06} ${500 + hw} ${crown + hh * 0.42}Q${500 + hw} ${crown + hh * 0.72} ${500 + hw * 0.72} ${crown + hh * 0.88}Q${500 + hw * 0.4} ${chin} 500 ${chin}Q${500 - hw * 0.4} ${chin} ${500 - hw * 0.72} ${crown + hh * 0.88}Q${500 - hw} ${crown + hh * 0.72} ${500 - hw} ${crown + hh * 0.42}Z`,
      ),
      [-1, 1].map((s) => circle('ink', 500 + s * hw * 0.42, f.eye, hh * 0.032)),
      [-1, 1].map((s) =>
        line(
          own.brow ?? 'hair',
          3,
          `M${500 + s * hw * 0.22} ${f.eye - hh * 0.105}Q${500 + s * hw * 0.44} ${f.eye - hh * 0.15} ${500 + s * hw * 0.64} ${f.eye - hh * 0.09}`,
        ),
      ),
      line(
        'skin.shade',
        4,
        `M500 ${f.eye + hh * 0.03}L${500 + hw * 0.09} ${f.eye + hh * 0.13}L${500 - hw * 0.04} ${f.eye + hh * 0.14}`,
      ),
      path(
        own.mouth ?? 'light',
        `M${500 - hw * 0.32} ${f.eye + hh * 0.215}Q500 ${f.eye + hh * 0.24} ${500 + hw * 0.32} ${f.eye + hh * 0.215}Q${500 + hw * 0.22} ${f.eye + hh * 0.32} 500 ${f.eye + hh * 0.325}Q${500 - hw * 0.22} ${f.eye + hh * 0.32} ${500 - hw * 0.32} ${f.eye + hh * 0.215}Z`,
      ),
      own.hair?.(f) ?? [],
    ],
    ...(own.over?.(f) ?? []),
  ]
  return subject({
    category: 'people',
    view: 'front',
    rig: 'humanoid-v1',
    ground: GROUND,
    size: size ?? { class: 'person-adult', height: tall * 2 },
    W: 1000,
    H: 1000,
    bones: bonesOf(j, headPivot, [500, crown], extra?.(f)),
    poses: { wave: {} },
    parts,
    ...meta,
  })
}

/** an apron: bib, straps, skirt and a pocket */
const apron =
  (paint) =>
  ({ w, j }) => {
    const X = (v) => 500 + v * w
    const [top, waist, low] = [j.r.shoulder[1] + 34 * w, j.spine[1] - 8 * w, j.hips[1] + 6 * w]
    return [
      line(
        paint,
        8,
        `M${X(-44)} ${top + 4 * w}L${X(-32)} ${j.neck[1] - 10 * w}M${X(44)} ${top + 4 * w}L${X(32)} ${j.neck[1] - 10 * w}`,
      ),
      path(
        paint,
        `M${X(-50)} ${top}L${X(50)} ${top}L${X(56)} ${waist - 30 * w}L${X(75)} ${waist}L${X(84)} ${low}L${X(-84)} ${low}L${X(-75)} ${waist}L${X(-56)} ${waist - 30 * w}Z`,
      ),
      path(
        `${paint}.shade`,
        `M${X(-76)} ${waist - 6 * w}L${X(76)} ${waist - 6 * w}L${X(78)} ${waist + 8 * w}L${X(-78)} ${waist + 8 * w}Z`,
      ),
      rect(`${paint}.shade`, X(-24), top + 26 * w, 48 * w, 34 * w, 6 * w),
    ]
  }
/** the apron's skirt, over the thighs, hanging from the hips */
const apronSkirt =
  (paint) =>
  ({ w, j }) => {
    const X = (v) => 500 + v * w
    const y = j.hips[1]
    return [
      'hips',
      path(
        paint,
        `M${X(-84)} ${y - 2 * w}L${X(84)} ${y - 2 * w}L${X(90)} ${y + 120 * w}Q500 ${y + 134 * w} ${X(-90)} ${y + 120 * w}Z`,
      ),
      path(
        `${paint}.shade`,
        `M${X(-4)} ${y + 40 * w}L${X(4)} ${y + 40 * w}L${X(5)} ${y + 127 * w}L${X(-5)} ${y + 127 * w}Z`,
      ),
    ]
  }

export const barista = () =>
  front({
    id: 'people-barista-in-a-teal-apron-flat-cut',
    name: 'Barista in a teal apron',
    tags: ['barista', 'cafe', 'waitress', 'apron', 'service', 'woman'],
    roles: {
      skin: SKIN.brown,
      hair: 'ink',
      ink: 'ink',
      light: 'cream',
      primary: 'teal',
      legs: 'slate',
    },
    wear: { top: 'light', legs: 'ink', shoes: 'legs', sleeve: 'short' },
    own: {
      torso: apron('primary'),
      over: (f) => [apronSkirt('primary')(f)],
      hairBack: ({ crown, hh, hw }) => [
        circle('ink', 500, crown - hh * 0.04, hh * 0.2),
        blob(
          'ink',
          [500 - hw * 1.08, crown + hh * 0.5],
          [500 - hw * 1.02, crown + hh * 0.16],
          [500, crown],
          [500 + hw * 1.02, crown + hh * 0.16],
          [500 + hw * 1.08, crown + hh * 0.5],
          [500, crown + hh * 0.7],
        ),
      ],
      hair: ({ crown, hh, hw }) => [
        path(
          'ink',
          `M${500 - hw * 1.06} ${crown + hh * 0.52}Q${500 - hw * 1.12} ${crown + hh * 0.02} 500 ${crown}Q${500 + hw * 1.12} ${crown + hh * 0.02} ${500 + hw * 1.06} ${crown + hh * 0.52}Q${500 + hw * 0.8} ${crown + hh * 0.4} ${500 + hw * 0.72} ${crown + hh * 0.26}Q${500 + hw * 0.1} ${crown + hh * 0.36} ${500 - hw * 0.3} ${crown + hh * 0.2}Q${500 - hw * 0.8} ${crown + hh * 0.34} ${500 - hw * 1.06} ${crown + hh * 0.52}Z`,
        ),
      ],
      brow: 'ink',
    },
  })

export const gardener = () =>
  front({
    id: 'people-gardener-with-a-bucket-flat-cut',
    name: 'Gardener with a bucket',
    tags: ['gardener', 'farmer', 'garden', 'straw hat', 'bucket', 'man'],
    roles: {
      skin: SKIN.light,
      ink: 'ink',
      light: 'cream',
      primary: 'blue',
      top: 'coral',
      straw: 'gold',
    },
    wear: { top: 'top', legs: 'primary', shoes: 'ink', sole: 'ink', sleeve: 'short' },
    extra: ({ j, w }) => ({
      'x-hat': { parent: 'head', pivot: [500, 108], tip: [500, 40] },
      'x-bucket': {
        parent: 'hand-l',
        pivot: [j.l.fingers[0] - 1, j.l.fingers[1] - 16 * w],
        tip: [j.l.fingers[0] - 1, j.l.fingers[1] + 150 * w],
      },
    }),
    own: {
      brow: 'straw.shade',
      behind: ({ j, w }) => {
        const [x, y] = [j.l.fingers[0] - 1, j.l.fingers[1] - 16 * w]
        return [
          [
            'x-bucket',
            line('ink', 8, `M${x - 48} ${y + 72}L${x} ${y}L${x + 48} ${y + 72}`, 'bucket-handle'),
            path(
              'straw',
              `M${x - 54} ${y + 66}L${x + 54} ${y + 66}L${x + 42} ${y + 164}L${x - 42} ${y + 164}Z`,
            ),
            path(
              'straw.shade',
              `M${x + 20} ${y + 66}L${x + 54} ${y + 66}L${x + 42} ${y + 164}L${x + 16} ${y + 164}Z`,
            ),
            rect('straw.light', x - 60, y + 60, 120, 14, 6),
          ],
        ]
      },
      torso: ({ w, j }) => {
        const X = (v) => 500 + v * w
        const [top, low] = [j.r.shoulder[1] + 40 * w, j.hips[1] + 6 * w]
        return [
          line(
            'primary.shade',
            14,
            `M${X(-40)} ${top + 6 * w}L${X(-56)} ${j.r.shoulder[1] - 18 * w}M${X(40)} ${top + 6 * w}L${X(56)} ${j.r.shoulder[1] - 18 * w}`,
            'braces',
          ),
          path(
            'primary',
            `M${X(-52)} ${top}L${X(52)} ${top}L${X(56)} ${top + 80 * w}L${X(78)} ${top + 100 * w}L${X(85)} ${low}L${X(-85)} ${low}L${X(-78)} ${top + 100 * w}L${X(-56)} ${top + 80 * w}Z`,
          ),
          rect('primary.shade', X(-28), top + 28 * w, 56 * w, 44 * w, 8 * w),
          circle('straw', X(-40), top + 12 * w, 7 * w),
          circle('straw', X(40), top + 12 * w, 7 * w),
        ]
      },
      hem: ({ j, w }, s) => {
        const [x] = j[s].ankle
        return path(
          'primary.light',
          `M${x - 27 * w} 852L${x + 27 * w} 852L${x + 26 * w} 880L${x - 26 * w} 880Z`,
        )
      },
      hair: ({ crown, hh, hw, eye }) => [
        path(
          'straw.shade',
          `M${500 - hw * 1.02} ${eye - hh * 0.02}L${500 - hw * 0.84} ${eye + hh * 0.04}Q${500 - hw * 0.7} ${eye + hh * 0.2} ${500 - hw * 0.36} ${eye + hh * 0.17}Q500 ${eye + hh * 0.13} ${500 + hw * 0.36} ${eye + hh * 0.17}Q${500 + hw * 0.7} ${eye + hh * 0.2} ${500 + hw * 0.84} ${eye + hh * 0.04}L${500 + hw * 1.02} ${eye - hh * 0.02}Q${500 + hw * 1.06} ${crown + hh * 0.94} 500 ${crown + hh * 1.08}Q${500 - hw * 1.06} ${crown + hh * 0.94} ${500 - hw * 1.02} ${eye - hh * 0.02}Z`,
        ),
        path(
          'light',
          `M${500 - hw * 0.28} ${eye + hh * 0.23}Q500 ${eye + hh * 0.25} ${500 + hw * 0.28} ${eye + hh * 0.23}Q${500 + hw * 0.16} ${eye + hh * 0.32} 500 ${eye + hh * 0.325}Q${500 - hw * 0.16} ${eye + hh * 0.32} ${500 - hw * 0.28} ${eye + hh * 0.23}Z`,
        ),
      ],
      over: ({ crown, hh, hw }) => {
        const y = crown + hh * 0.34
        return [
          [
            'x-hat',
            path(
              'straw',
              `M${500 - hw * 1.06} ${y}Q${500 - hw * 1.02} ${crown - hh * 0.2} 500 ${crown - hh * 0.22}Q${500 + hw * 1.02} ${crown - hh * 0.2} ${500 + hw * 1.06} ${y}Z`,
            ),
            path(
              'top',
              `M${500 - hw * 1.06} ${y}L${500 - hw * 1.05} ${y - hh * 0.14}Q500 ${y - hh * 0.06} ${500 + hw * 1.05} ${y - hh * 0.14}L${500 + hw * 1.06} ${y}Z`,
            ),
            path(
              'straw.shade',
              `M${500 - hw * 2.1} ${y + hh * 0.06}Q500 ${y - hh * 0.16} ${500 + hw * 2.1} ${y + hh * 0.06}Q${500 + hw * 1.1} ${y + hh * 0.13} 500 ${y + hh * 0.1}Q${500 - hw * 1.1} ${y + hh * 0.13} ${500 - hw * 2.1} ${y + hh * 0.06}Z`,
            ),
          ],
        ]
      },
    },
  })

export const doctor = () =>
  front({
    id: 'people-doctor-in-a-headscarf-flat-cut',
    name: 'Doctor in a headscarf',
    tags: ['doctor', 'hospital', 'health', 'hijab', 'stethoscope', 'woman'],
    roles: {
      skin: SKIN.tan,
      scarf: 'plum',
      ink: 'ink',
      light: 'cream',
      scrubs: 'sky',
      metal: 'steel',
    },
    wear: { top: 'light', legs: 'scrubs.shade', shoes: 'ink' },
    own: {
      ears: false,
      brow: 'ink',
      cuff: ({ w }, wrist, elbow) => {
        const at = (k) => [
          wrist[0] + (elbow[0] - wrist[0]) * k,
          wrist[1] + (elbow[1] - wrist[1]) * k,
        ]
        return line(
          'light.shade',
          6,
          `M${at(0.24)[0] - 15 * w} ${at(0.24)[1]}L${at(0.24)[0] + 15 * w} ${at(0.24)[1]}`,
        )
      },
      torso: ({ w, j, chin }) => {
        const X = (v) => 500 + v * w
        const s = j.r.shoulder[1]
        const low = j.hips[1] + 4 * w
        return [
          path(
            'scrubs',
            `M${X(-34)} ${s - 28 * w}L${X(34)} ${s - 28 * w}L${X(18)} ${low}L${X(-18)} ${low}Z`,
          ),
          path(
            'light.shade',
            `M${X(-34)} ${s - 28 * w}L${X(-60)} ${s + 40 * w}L${X(-40)} ${s + 54 * w}L${X(-18)} ${low}L${X(-8)} ${low}L${X(-22)} ${s + 60 * w}Z`,
          ),
          path(
            'light.shade',
            `M${X(34)} ${s - 28 * w}L${X(60)} ${s + 40 * w}L${X(40)} ${s + 54 * w}L${X(18)} ${low}L${X(8)} ${low}L${X(22)} ${s + 60 * w}Z`,
          ),
          path(
            'scarf.shade',
            `M${X(-46)} ${chin - 6 * w}Q500 ${chin + 20 * w} ${X(46)} ${chin - 6 * w}L${X(60)} ${s - 12 * w}Q${X(30)} ${s + 26 * w} 500 ${s + 30 * w}Q${X(-30)} ${s + 26 * w} ${X(-60)} ${s - 12 * w}Z`,
          ),
          line(
            'ink',
            6,
            `M${X(-40)} ${s - 4 * w}Q${X(-46)} ${s + 60 * w} ${X(-26)} ${s + 84 * w}M${X(40)} ${s - 4 * w}Q${X(48)} ${s + 70 * w} ${X(38)} ${s + 104 * w}`,
            'stethoscope',
          ),
          circle('metal', X(-24), s + 94 * w, 13 * w),
          circle('metal.light', X(-24), s + 94 * w, 7 * w),
          rect('light.shade', X(38), s + 130 * w, 36 * w, 38 * w, 4 * w),
          line('scarf', 6, `M${X(48)} ${s + 134 * w}L${X(48)} ${s + 116 * w}`),
        ]
      },
      over: ({ w, j }) => {
        const X = (v) => 500 + v * w
        const y = j.hips[1]
        return [
          [
            'hips',
            path(
              'light',
              `M${X(-84)} ${y - 4 * w}L${X(-17)} ${y - 4 * w}L${X(-10)} ${y + 150 * w}L${X(-92)} ${y + 146 * w}Z`,
            ),
            path(
              'light',
              `M${X(84)} ${y - 4 * w}L${X(17)} ${y - 4 * w}L${X(10)} ${y + 150 * w}L${X(92)} ${y + 146 * w}Z`,
            ),
            path(
              'light.shade',
              `M${X(84)} ${y - 4 * w}L${X(66)} ${y - 4 * w}L${X(72)} ${y + 147 * w}L${X(92)} ${y + 146 * w}Z`,
            ),
          ],
        ]
      },
      hair: ({ crown, hh, hw, chin }) => [
        {
          ...path(
            'scarf',
            `M500 ${crown - hh * 0.06}Q${500 + hw * 1.26} ${crown - hh * 0.04} ${500 + hw * 1.24} ${crown + hh * 0.5}Q${500 + hw * 1.22} ${crown + hh * 0.92} ${500 + hw * 0.9} ${chin + hh * 0.12}Q500 ${chin + hh * 0.26} ${500 - hw * 0.9} ${chin + hh * 0.12}Q${500 - hw * 1.22} ${crown + hh * 0.92} ${500 - hw * 1.24} ${crown + hh * 0.5}Q${500 - hw * 1.26} ${crown - hh * 0.04} 500 ${crown - hh * 0.06}Z` +
              `M500 ${crown + hh * 0.2}Q${500 - hw * 0.8} ${crown + hh * 0.22} ${500 - hw * 0.84} ${crown + hh * 0.52}Q${500 - hw * 0.8} ${crown + hh * 0.84} ${500 - hw * 0.4} ${chin - hh * 0.05}Q500 ${chin + hh * 0.01} ${500 + hw * 0.4} ${chin - hh * 0.05}Q${500 + hw * 0.8} ${crown + hh * 0.84} ${500 + hw * 0.84} ${crown + hh * 0.52}Q${500 + hw * 0.8} ${crown + hh * 0.22} 500 ${crown + hh * 0.2}Z`,
          ),
        },
        path(
          'scarf.shade',
          `M${500 - hw * 0.9} ${chin + hh * 0.12}Q${500 + hw * 0.4} ${chin + hh * 0.02} ${500 + hw * 1.1} ${crown + hh * 0.78}Q${500 + hw * 1.06} ${chin} ${500 + hw * 0.9} ${chin + hh * 0.12}Q500 ${chin + hh * 0.26} ${500 - hw * 0.9} ${chin + hh * 0.12}Z`,
        ),
      ],
    },
  })

export const girl = () =>
  front({
    id: 'people-girl-with-a-teddy-bear-flat-cut',
    name: 'Girl with a teddy bear',
    tags: ['girl', 'child', 'teddy bear', 'toy', 'kindergarten', 'happy'],
    tall: 620,
    headShare: 0.2,
    headWidth: 0.86,
    size: { class: 'person-child', height: 1240 },
    roles: {
      skin: SKIN.deep,
      hair: 'ink',
      ink: 'ink',
      light: 'cream',
      primary: 'gold',
      bear: 'coral',
    },
    wear: { top: 'primary', legs: 'skin', shoes: 'bear', sleeve: 'short' },
    extra: ({ j, w }) => ({
      'x-teddy': {
        parent: 'hand-l',
        pivot: [j.l.fingers[0], j.l.fingers[1] - 22 * w],
        tip: [j.l.fingers[0] + 30, j.l.fingers[1] + 130],
      },
    }),
    own: {
      behind: ({ j, w }) => {
        const [x, y] = [j.l.fingers[0], j.l.fingers[1] - 22 * w]
        const at = (dx, dy) => [x + dx, y + dy]
        return [
          [
            'x-teddy',
            limb('bear.shade', ...at(0, 4), 11, ...at(28, 58), 13),
            limb('bear', ...at(12, 128), 15, ...at(4, 168), 17),
            limb('bear', ...at(50, 128), 15, ...at(62, 166), 17),
            limb('bear', ...at(50, 80), 12, ...at(80, 108), 13),
            oval('bear', ...at(32, 106), 32, 38),
            oval('bear.light', ...at(32, 110), 19, 24),
            circle('bear', ...at(12, 16), 14),
            circle('bear', ...at(56, 16), 14),
            circle('bear.light', ...at(56, 16), 7),
            circle('bear', ...at(34, 42), 34),
            oval('bear.light', ...at(35, 53), 16, 12),
            oval('ink', ...at(35, 47), 6, 4),
            circle('ink', ...at(22, 36), 4),
            circle('ink', ...at(47, 36), 4),
          ],
        ]
      },
      over: ({ j, w }) => {
        const X = (v) => 500 + v * w
        const y = j.hips[1]
        return [
          [
            'hips',
            path(
              'primary',
              `M${X(-78)} ${y - 40 * w}L${X(78)} ${y - 40 * w}Q${X(116)} ${y + 60 * w} ${X(134)} ${y + 128 * w}Q500 ${y + 160 * w} ${X(-134)} ${y + 128 * w}Q${X(-116)} ${y + 60 * w} ${X(-78)} ${y - 40 * w}Z`,
            ),
            path(
              'primary.shade',
              `M${X(-134)} ${y + 128 * w}L${X(-129)} ${y + 108 * w}Q500 ${y + 138 * w} ${X(129)} ${y + 108 * w}L${X(134)} ${y + 128 * w}Q500 ${y + 160 * w} ${X(-134)} ${y + 128 * w}Z`,
            ),
          ],
        ]
      },
      hem: ({ j, w }, s) => {
        const [x] = j[s].ankle
        return path(
          'light',
          `M${x - 27 * w} ${GROUND - 118 * w}L${x + 27 * w} ${GROUND - 118 * w}L${x + 25 * w} ${GROUND - 62 * w}L${x - 25 * w} ${GROUND - 62 * w}Z`,
        )
      },
      torso: ({ w, j }) => {
        const X = (v) => 500 + v * w
        const s = j.r.shoulder[1]
        return [
          path(
            'light',
            `M${X(-32)} ${s - 28 * w}Q500 ${s + 10 * w} ${X(32)} ${s - 28 * w}L${X(52)} ${s - 12 * w}Q${X(34)} ${s + 28 * w} 500 ${s + 12 * w}Q${X(-34)} ${s + 28 * w} ${X(-52)} ${s - 12 * w}Z`,
          ),
          path(
            'bear',
            `M${X(-76)} ${s + 116 * w}L${X(76)} ${s + 116 * w}L${X(78)} ${s + 142 * w}L${X(-78)} ${s + 142 * w}Z`,
          ),
        ]
      },
      hairBack: ({ crown, hh, hw }) =>
        [-1, 1].map((s) => [
          circle('ink', 500 + s * hw * 1.3, crown + hh * 0.26, hh * 0.3),
          circle('bear', 500 + s * hw * 0.92, crown + hh * 0.3, hh * 0.07),
        ]),
      hair: ({ crown, hh, hw }) => [
        path(
          'ink',
          `M${500 - hw * 1.05} ${crown + hh * 0.46}Q${500 - hw * 1.1} ${crown} 500 ${crown}Q${500 + hw * 1.1} ${crown} ${500 + hw * 1.05} ${crown + hh * 0.46}Q${500 + hw * 0.84} ${crown + hh * 0.22} 500 ${crown + hh * 0.17}Q${500 - hw * 0.84} ${crown + hh * 0.22} ${500 - hw * 1.05} ${crown + hh * 0.46}Z`,
        ),
        line('skin', 3, `M500 ${crown + hh * 0.02}L500 ${crown + hh * 0.17}`),
      ],
      brow: 'ink',
    },
  })

/** the side figure, facing right: its joints, straight limbs, the far ones a shade darker */
const SIDE = (() => {
  const y = (share) => GROUND - share * 860
  const side = (dx, arm) => ({
    shoulder: [496 + dx, y(0.785)],
    elbow: [490 + dx + arm, y(0.63)],
    wrist: [500 + dx + arm * 1.4, y(0.488)],
    fingers: [508 + dx + arm * 1.4, y(0.4)],
    hip: [498 + dx, y(0.51)],
    knee: [502 + dx, y(0.27)],
    ankle: [494 + dx, y(0.05)],
    toe: [560 + dx, y(0.012)],
  })
  return {
    l: side(10, 6),
    r: side(-4, 0),
    hips: [498, y(0.51)],
    spine: [497, y(0.57)],
    chest: [498, y(0.67)],
    neck: [500, y(0.8)],
  }
})()

/** hangs from the far hand: the near one waves and talks */
const briefcase = ([fx, fy]) => {
  const [x, y] = [fx - 2, fy - 14]
  return [
    [
      'x-case',
      line(
        'hair.shade',
        8,
        `M${x - 26} ${y + 42}L${x - 22} ${y + 4}L${x + 22} ${y + 4}L${x + 26} ${y + 42}`,
        'case-handle',
      ),
      rect('hair', x - 84, y + 38, 168, 112, 14),
      path(
        'hair.shade',
        `M${x - 84} ${y + 80}L${x + 84} ${y + 80}L${x + 84} ${y + 92}L${x - 84} ${y + 92}Z`,
      ),
      rect('light', x - 12, y + 74, 24, 24, 5),
    ],
  ]
}

function sideFigure({ wear, own = {}, extra, ...meta }) {
  const j = SIDE
  const crown = 80
  const { top, legs, shoes, sole = 'light', gloves } = wear
  const shade = (paint) => `${paint.split('.')[0]}.shade`
  const arm = (s) => {
    const { shoulder, elbow, wrist, fingers } = j[s]
    const tone = s === 'l' ? shade : (p) => p
    // the near sleeve's shadow on the body, so the arm reads against its own colour
    const back = ([ax, ay], ra, [bx, by], rb) =>
      s === 'r' ? [limb(shade(top), ax - 7, ay + 2, ra, bx - 7, by + 2, rb)] : []
    return [
      [`hand-${s}`, hand(tone(gloves ?? 'skin'), wrist, fingers, 1, 1)],
      [`forearm-${s}`, back(elbow, 24, wrist, 16.5), limb(tone(top), ...elbow, 24, ...wrist, 16.5)],
      [
        `upper-arm-${s}`,
        back(shoulder, 30, elbow, 24.5),
        limb(tone(top), ...shoulder, 30, ...elbow, 24.5),
      ],
    ]
  }
  const leg = (s) => {
    const { hip, knee, ankle } = j[s]
    const tone = s === 'l' ? shade : (p) => p
    const x = ankle[0]
    return [
      [
        `foot-${s}`,
        path(
          tone(shoes),
          `M${x - 22} 868L${x + 22} 868Q${x + 26} 896 ${x + 52} 908Q${x + 82} 914 ${x + 82} 934L${x - 30} 934Q${x - 34} 900 ${x - 22} 868Z`,
        ),
        path(
          s === 'l' ? shade(sole) : sole,
          `M${x - 32} 926L${x + 83} 926Q${x + 86} 940 ${x + 76} 940L${x - 26} 940Q${x - 34} 940 ${x - 32} 926Z`,
        ),
      ],
      [
        `shin-${s}`,
        blob(
          tone(legs),
          [knee[0] - 33, knee[1] - 8],
          [knee[0], knee[1] - 34],
          [knee[0] + 32, knee[1] - 6],
          [knee[0] + 26, knee[1] + 80],
          [x + 23, 892],
          [x, 918],
          [x - 24, 892],
          [x - 38, knee[1] + 86],
        ),
      ],
      [`thigh-${s}`, limb(tone(legs), ...hip, 50, ...knee, 33.5)],
    ]
  }
  const parts = [
    ...(own.case ? briefcase(j.l.fingers) : []),
    ...arm('l'),
    ...leg('l'),
    ...(own.behind ?? []),
    ...leg('r'),
    [
      'hips',
      blob(
        legs,
        [456, 446],
        [500, 440],
        [544, 446],
        [547, 500],
        [540, 552],
        [498, 566],
        [454, 548],
        [449, 500],
      ),
    ],
    ['neck', path('skin.shade', 'M474 176L524 186L524 250L474 250Z')],
    [
      'chest',
      path(
        top,
        'M470 232Q500 220 526 232Q566 262 562 330Q558 380 552 420L556 510Q500 524 444 510L446 420Q446 380 438 340Q432 258 470 232Z',
      ),
      own.torso ?? [],
    ],
    [
      'head',
      path(
        'skin',
        'M456 132Q458 84 508 84Q548 86 552 126L552 140L566 162Q568 170 554 171L554 184Q554 206 530 206L506 204L500 214L470 196Q456 176 456 132Z',
      ),
      path('skin.shade', 'M500 150Q486 142 480 152Q480 170 496 172Q504 164 500 150Z'),
      circle('ink', 535, 144, 4),
      line(own.brow ?? 'ink', 3, 'M526 130Q536 125 546 130'),
      line('ink', 3, 'M536 187Q546 188 552 184'),
      own.hair ?? [],
    ],
    ...(own.over ?? []),
    ...arm('r'),
  ]
  return subject({
    category: 'people',
    view: 'side',
    rig: 'humanoid-v1',
    ground: GROUND,
    size: { class: 'person-adult', height: 1720 },
    W: 1000,
    H: 1000,
    bones: bonesOf(j, [500, 206], [506, crown], extra?.(j)),
    poses: { 'walk-contact': {}, 'walk-passing': {} },
    parts,
    ...meta,
  })
}

export const courier = () =>
  sideFigure({
    id: 'people-bike-courier-with-a-backpack-flat-cut',
    name: 'Bike courier with a backpack',
    tags: ['courier', 'delivery', 'backpack', 'walk', 'city', 'man'],
    roles: {
      skin: SKIN.deep,
      primary: 'gold',
      legs: 'slate',
      bag: 'coral',
      light: 'cream',
      ink: 'ink',
    },
    wear: { top: 'primary', legs: 'legs', shoes: 'bag' },
    extra: () => ({ 'x-bag': { parent: 'chest', pivot: [450, 300], tip: [360, 430] } }),
    own: {
      hair: [
        path(
          'ink',
          'M456 150Q450 96 480 88L500 140Q486 138 480 150Q478 168 484 180Q466 180 456 150Z',
        ),
        path(
          'bag',
          'M452 124Q452 72 506 70Q554 72 556 122Q580 122 596 134Q600 142 588 142L540 136Q496 128 452 136Z',
        ),
        path('bag.shade', 'M540 136Q548 122 556 122Q580 122 596 134Q600 142 588 142Z'),
      ],
      torso: [
        path('primary.shade', 'M470 232Q500 220 526 232L520 250Q498 240 476 250Z'),
        line('light', 8, 'M546 400L446 400'),
      ],
      over: [
        [
          'x-bag',
          rect('bag', 326, 246, 136, 190, 22),
          path('bag.shade', 'M326 380L462 380L462 414Q462 436 440 436L348 436Q326 436 326 414Z'),
          rect('light', 344, 286, 84, 56, 8),
          line('bag.shade', 8, 'M368 246Q394 220 420 246'),
          line('bag.shade', 14, 'M456 262Q512 236 528 282Q532 340 458 398', 'strap'),
        ],
      ],
    },
  })

export const officeWorker = () =>
  sideFigure({
    id: 'people-manager-with-a-briefcase-flat-cut',
    name: 'Manager with a briefcase',
    tags: ['manager', 'office', 'business', 'briefcase', 'walk', 'woman'],
    roles: {
      skin: SKIN.light,
      hair: 'rust',
      primary: 'plum',
      legs: 'slate',
      light: 'cream',
      ink: 'ink',
    },
    wear: { top: 'primary', legs: 'legs', shoes: 'primary', sole: 'hair' },
    extra: (j) => ({
      'x-case': {
        parent: 'hand-l',
        pivot: [j.l.fingers[0] - 2, j.l.fingers[1] - 14],
        tip: [j.l.fingers[0] - 2, j.l.fingers[1] + 130],
      },
    }),
    own: {
      brow: 'hair',
      hair: [
        blob(
          'hair',
          [446, 128],
          [462, 82],
          [510, 68],
          [548, 86],
          [556, 114],
          [528, 112],
          [506, 128],
          [498, 150],
          [480, 150],
          [480, 184],
          [494, 214],
          [470, 236],
          [440, 216],
          [436, 170],
        ),
        path('hair.shade', 'M480 150L480 184L494 214Q486 230 470 236Q470 190 480 150Z'),
      ],
      torso: [
        path('light', 'M506 228Q520 226 528 232Q556 254 561 300L546 330Q528 280 506 228Z'),
        path('primary.shade', 'M506 228Q528 280 546 330L540 356Q506 300 490 232Z'),
        circle('light', 546, 392, 5),
        circle('light', 547, 430, 5),
      ],
      case: true,
    },
  })
