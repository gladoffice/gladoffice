// SPDX-License-Identifier: Apache-2.0
// The drawn subjects' tools (docs/spec/svg-asset-library.md, 10, Own motions).
import { bone, circle, faint, line, motion, oval, path, poly, rect, subject, tilt } from './lib.mjs'

/** one half of the scissors: its blade on the side `s`, its grip past the rivet on the other */
const half = (s, blade, edge, grip) => {
  const x = (v) => 400 + s * v
  const g = (v) => 400 - s * v
  return [
    path(
      blade,
      `M${x(-34)} 560L${x(-30)} 180Q${x(-22)} 80 ${x(6)} 40Q${x(26)} 120 ${x(30)} 260L${x(30)} 560Z`,
    ),
    path(edge, `M${x(6)} 40Q${x(26)} 120 ${x(30)} 260L${x(30)} 540L${x(12)} 540L${x(8)} 240Z`),
    path(
      grip,
      `M${g(-34)} 540L${g(32)} 540Q${g(40)} 620 ${g(74)} 664Q${g(150)} 690 ${g(172)} 770Q${g(186)} 870 ${g(136)} 916Q${g(80)} 952 ${g(20)} 910Q${g(-20)} 870 ${g(-14)} 790Q${g(-10)} 740 ${g(-16)} 690Q${g(-34)} 620 ${g(-34)} 540Z` +
        `M${g(40)} 760Q${g(28)} 830 ${g(52)} 866Q${g(88)} 894 ${g(118)} 860Q${g(140)} 810 ${g(114)} 758Q${g(74)} 706 ${g(40)} 760Z`,
    ),
  ]
}
const evenodd = (shapes) =>
  shapes.map((s, i) => (i === 2 ? { ...s, attrs: { ...s.attrs, 'fill-rule': 'evenodd' } } : s))
const open = (deg, shapes) => tilt(deg, 400, 560, shapes)

export const scissors = () =>
  subject({
    id: 'objects-scissors-cutting-flat-cut',
    name: 'Scissors cutting',
    tags: ['scissors', 'cut', 'craft', 'paper', 'tailor', 'office'],
    category: 'objects',
    view: 'top',
    rig: 'parts',
    ground: null,
    size: { class: 'tool-hand', height: 210 },
    W: 800,
    H: 1000,
    roles: { metal: 'steel', primary: 'coral', dark: 'ink', light: 'cream' },
    bones: {
      body: bone(null, 400, 560, 'translateY -20..20 (advance)'),
      'blade-l': bone('body', 400, 560, 'rotate -18..12 (cut)'),
      'blade-r': bone('body', 400, 560, 'rotate -12..18 (cut)'),
    },
    motions: {
      snip: motion(700, { 'blade-l': [0, 15], 'blade-r': [0, -15] }),
      advance: motion(1400, {
        'blade-l': [0, 15, 0, 15],
        'blade-r': [0, -15, 0, -15],
        'body.y': [10, -4, -18, -4],
      }),
    },
    parts: [
      ['blade-l', open(-16, evenodd(half(-1, 'metal', 'metal.light', 'primary.shade')))],
      ['blade-r', open(16, evenodd(half(1, 'metal.shade', 'metal', 'primary')))],
      ['body', circle('dark', 400, 560, 24), circle('light', 394, 554, 8)],
    ],
  })

export const hammer = () =>
  subject({
    id: 'objects-hammer-and-nail-flat-cut',
    name: 'Hammer and nail',
    tags: ['hammer', 'nail', 'build', 'repair', 'tool', 'carpenter'],
    category: 'objects',
    view: 'side',
    rig: 'parts',
    ground: null,
    size: { class: 'tool-hand', height: 330 },
    W: 1000,
    H: 860,
    roles: { metal: 'steel', wood: 'wood', primary: 'teal', dark: 'ink', spark: 'gold' },
    bones: {
      block: bone(null, 500, 800),
      nail: bone('block', 208, 640, 'translateY 0..60 (driven in)'),
      hammer: bone(null, 900, 470, 'rotate 0..52 (strike)'),
      sparks: bone('block', 208, 560, 'opacity 0..1 (hit)'),
    },
    motions: {
      strike: {
        duration: 900,
        loop: true,
        keys: [
          {
            time: 0,
            values: { hammer: 0, 'sparks.opacity': 1, 'sparks.scaleX': 1, 'sparks.scaleY': 1 },
            ease: 'inOut',
          },
          {
            time: 160,
            values: { hammer: 12, 'sparks.opacity': 0, 'sparks.scaleX': 1.3, 'sparks.scaleY': 1.3 },
            ease: 'inOut',
          },
          {
            time: 560,
            values: { hammer: 46, 'sparks.opacity': 0, 'sparks.scaleX': 0.3, 'sparks.scaleY': 0.3 },
            ease: 'inOut',
          },
          {
            time: 700,
            values: { hammer: 48, 'sparks.opacity': 0, 'sparks.scaleX': 0.3, 'sparks.scaleY': 0.3 },
            ease: 'linear',
          },
          {
            time: 890,
            values: { hammer: 0, 'sparks.opacity': 0, 'sparks.scaleX': 0.5, 'sparks.scaleY': 0.5 },
            ease: 'linear',
          },
        ],
      },
      'drive-in': {
        duration: 2400,
        loop: false,
        keys: [0, 1, 2].flatMap((hit) => {
          const at = hit * 800
          const down = { 'nail.y': hit * 26 }
          return [
            {
              time: at,
              values: { ...down, hammer: hit ? -hit * 2 : 0, 'sparks.opacity': hit ? 1 : 0 },
              ease: 'inOut',
            },
            { time: at + 460, values: { ...down, hammer: 46, 'sparks.opacity': 0 }, ease: 'inOut' },
            {
              time: at + 580,
              values: { ...down, hammer: 48, 'sparks.opacity': 0 },
              ease: 'linear',
            },
            {
              time: at + 799,
              values: { ...down, hammer: -(hit + 1) * 2, 'sparks.opacity': 0 },
              ease: 'linear',
            },
          ]
        }),
      },
    },
    parts: [
      [
        'nail',
        path('metal.shade', 'M200 574L216 574L216 724L208 750L200 724Z'),
        rect('metal.shade', 178, 560, 60, 16, 6),
      ],
      [
        'block',
        rect('wood', 30, 690, 940, 130, 10),
        path('wood.shade', 'M30 776L970 776L970 810Q970 820 960 820L40 820Q30 820 30 810Z'),
        line(
          'wood.shade',
          6,
          'M330 720Q480 706 640 724T930 716M70 746Q200 734 300 748M470 752Q600 742 760 756',
        ),
      ],
      [
        'sparks',
        [
          [120, 560, 66, 540],
          [132, 520, 92, 478],
          [284, 520, 324, 478],
          [296, 560, 350, 540],
        ].map(([x, y, a, b]) => line('spark', 14, `M${x} ${y}L${a} ${b}`)),
      ],
      [
        'hammer',
        path('wood.light', 'M250 444L640 444L640 496L250 496Z'),
        path(
          'primary',
          'M600 438Q760 426 920 432Q966 440 966 470Q966 502 920 508Q760 514 600 502Z',
        ),
        path('primary.shade', 'M600 484Q760 492 964 478Q960 504 920 508Q760 514 600 502Z'),
        line(
          'primary.shade',
          6,
          'M690 450L690 476M736 446L736 476M782 444L782 476M828 442L828 476',
        ),
        path(
          'metal',
          'M164 414L236 414L250 396L254 330Q262 214 392 176Q346 250 340 340L342 398L342 512L164 512Z',
        ),
        path(
          'metal.shade',
          'M392 176Q346 250 340 340L342 398L342 512L306 512L304 340Q318 236 392 176Z',
        ),
        rect('dark', 146, 506, 116, 54, 10),
        rect('metal.light', 178, 434, 70, 14, 6),
      ],
    ],
  })

export const roller = () =>
  subject({
    id: 'objects-paint-roller-with-a-stripe-flat-cut',
    name: 'Paint roller with a stripe',
    tags: ['paint', 'roller', 'wall', 'decorate', 'renovation', 'colour'],
    category: 'objects',
    view: 'front',
    rig: 'parts',
    ground: null,
    size: { class: 'tool-hand', height: 400 },
    W: 1000,
    H: 900,
    roles: { paint: 'gold', metal: 'steel', primary: 'blue', light: 'cream' },
    bones: {
      wall: bone(null, 60, 200),
      stripe: bone('wall', 60, 200, 'scaleX 0.1..1 (painted)'),
      roller: bone(null, 700, 200, 'translateX -560..0 (roll)'),
      drip: bone('stripe', 330, 300, 'scaleY 0.2..1 (drip)'),
    },
    motions: {
      paint: motion(
        1600,
        {
          'stripe.scaleX': [0.2, 1],
          'roller.x': [-512, 0],
          'drip.opacity': [0, 0, 0, 1],
          'drip.scaleY': [0.2, 0.2, 0.2, 1],
        },
        { loop: false, ease: 'inOut' },
      ),
      roll: motion(1500, { 'roller.x': [0, -240], roller: [0, 1.5] }),
    },
    parts: [
      [
        'stripe',
        path(
          'paint',
          'M60 100L700 100L700 300L60 300Q76 284 60 268Q84 246 60 226Q78 204 60 180Q82 160 60 142Q74 120 60 100Z',
        ),
      ],
      [
        'drip',
        path('paint', 'M306 296L354 296L346 384Q344 412 330 412Q316 412 314 384Z'),
        path('paint', 'M420 296L456 296L450 336Q448 354 438 354Q428 354 426 336Z'),
      ],
      [
        'roller',
        line(
          'metal.shade',
          14,
          'M700 200L936 200Q956 200 956 220L956 420Q956 440 936 440L760 440Q740 440 740 460L740 560',
          'roller-frame',
        ),
        rect('paint', 520, 86, 370, 228, 34),
        path('paint.shade', 'M520 250L890 250L890 280Q890 314 856 314L554 314Q520 314 520 280Z'),
        path(
          'paint.light',
          'M556 118L846 118Q858 118 858 130Q858 142 846 142L556 142Q544 142 544 130Q544 118 556 118Z',
        ),
        rect('metal', 886, 164, 22, 72, 8),
        path(
          'primary',
          'M712 540L768 540Q782 540 784 556L798 820Q798 866 740 866Q682 866 682 820L696 556Q698 540 712 540Z',
        ),
        path(
          'primary.shade',
          'M752 540L768 540Q782 540 784 556L798 820Q798 866 740 866Q764 850 762 800Z',
        ),
        circle('light', 740, 828, 13),
      ],
    ],
  })

export const wateringCan = () =>
  subject({
    id: 'objects-watering-can-and-seedling-flat-cut',
    name: 'Watering can and seedling',
    tags: ['watering can', 'garden', 'plant', 'grow', 'water', 'spring'],
    category: 'objects',
    view: 'side',
    rig: 'parts',
    ground: null,
    size: { class: 'tool-hand', height: 420 },
    W: 1000,
    H: 860,
    roles: { primary: 'teal', dark: 'ink', water: 'sky', leaf: 'leaf', earth: 'cocoa' },
    bones: {
      earth: bone(null, 190, 820),
      plant: bone('earth', 190, 770, 'scaleY 0.3..1 (grow)'),
      'leaf-l': bone('plant', 190, 640, 'rotate -20..14'),
      'leaf-r': bone('plant', 190, 670, 'rotate -14..20'),
      can: bone(null, 760, 420, 'rotate -14..12 (pour)'),
      drops: bone(null, 214, 430, 'translateY 0..120 (fall)'),
    },
    motions: {
      pour: {
        duration: 900,
        loop: true,
        keys: [
          {
            time: 0,
            values: { can: 0, 'drops.y': -30, 'drops.opacity': 0, 'leaf-l': 0, 'leaf-r': 0 },
            ease: 'linear',
          },
          {
            time: 200,
            values: { can: -1, 'drops.y': 0, 'drops.opacity': 1, 'leaf-l': -3, 'leaf-r': 3 },
            ease: 'linear',
          },
          {
            time: 650,
            values: { can: -1, 'drops.y': 110, 'drops.opacity': 1, 'leaf-l': 6, 'leaf-r': -6 },
            ease: 'linear',
          },
          {
            time: 880,
            values: { can: 0, 'drops.y': 170, 'drops.opacity': 0, 'leaf-l': 1, 'leaf-r': -1 },
            ease: 'linear',
          },
        ],
      },
      grow: motion(
        2600,
        {
          'plant.scaleY': [0.25, 0.7, 1.06, 1],
          'plant.scaleX': [0.4, 0.8, 1, 1],
          'leaf-l': [40, 22, -8, 0],
          'leaf-r': [-40, -22, 8, 0],
          can: [10, 0, -2, 12],
          'drops.y': [-20, 60, 120, 160],
          'drops.opacity': [0, 1, 1, 0],
        },
        { loop: false },
      ),
    },
    parts: [
      [
        'leaf-l',
        path('leaf', 'M192 648Q150 560 60 566Q74 656 192 660Z'),
        line('leaf.shade', 6, 'M96 588Q150 612 188 652'),
      ],
      [
        'leaf-r',
        path('leaf.light', 'M188 678Q226 596 312 606Q300 690 188 690Z'),
        line('leaf.shade', 6, 'M276 630Q226 648 194 682'),
      ],
      [
        'plant',
        path('leaf.shade', 'M182 780Q188 680 184 590Q190 580 198 590Q200 690 200 780Z'),
        path('leaf', 'M190 596Q160 560 184 516Q222 552 194 598Z'),
      ],
      [
        'earth',
        path(
          'earth',
          'M40 820Q70 752 190 748Q312 752 344 820Q346 836 330 836L56 836Q38 836 40 820Z',
        ),
        path('earth.light', 'M116 778Q190 756 262 778Q190 770 116 778Z'),
      ],
      [
        'drops',
        [
          [150, 420],
          [214, 440],
          [276, 424],
          [184, 520],
          [246, 530],
        ].map(([x, y]) =>
          path(
            'water.shade',
            `M${x} ${y - 34}Q${x + 22} ${y} ${x + 20} ${y + 12}Q${x + 14} ${y + 28} ${x} ${y + 28}Q${x - 14} ${y + 28} ${x - 20} ${y + 12}Q${x - 22} ${y} ${x} ${y - 34}Z`,
          ),
        ),
      ],
      [
        'can',
        tilt(-12, 760, 420, [
          line('primary.shade', 14, 'M600 260Q640 60 790 100Q900 140 880 250', 'can-handle'),
          path(
            'primary.shade',
            'M540 540Q430 440 320 300L268 236L292 212L356 266Q470 372 560 420Z',
          ),
          path('dark', 'M298 208L276 116Q262 110 250 122L180 192Q168 204 176 216L266 238Z'),
          line('primary.light', 6, 'M258 136L194 200'),
          path('primary', 'M540 250L880 250L916 640Q914 668 886 668L534 668Q506 668 504 640Z'),
          path(
            'primary.shade',
            'M800 250L880 250L916 640Q914 668 886 668L790 668Q830 640 826 560Z',
          ),
          path('primary.light', 'M568 320L604 320L594 590L556 590Z'),
          path(
            'dark',
            'M538 234L882 234Q896 236 896 250Q896 264 882 266L538 266Q524 264 524 250Q524 236 538 234Z',
          ),
          path('dark', 'M506 612L914 612L916 640Q914 668 886 668L534 668Q506 668 504 640Z'),
          line('primary.shade', 14, 'M872 330Q980 350 968 450Q950 540 896 560', 'can-handle'),
        ]),
      ],
    ],
  })

export const lamp = () =>
  subject({
    id: 'objects-desk-lamp-that-nods-flat-cut',
    name: 'Desk lamp that nods',
    tags: ['lamp', 'desk', 'light', 'study', 'idea', 'office'],
    category: 'objects',
    view: 'side',
    rig: 'parts',
    ground: 960,
    size: { class: 'lamp-desk', height: 520 },
    W: 900,
    H: 1000,
    roles: { primary: 'coral', dark: 'ink', glow: 'gold', light: 'cream' },
    bones: {
      base: bone(null, 280, 950),
      lower: bone('base', 280, 890, 'rotate -14..16'),
      upper: bone('lower', 190, 560, 'rotate -16..20'),
      head: bone('upper', 520, 250, 'rotate -30..24 (nod)'),
      beam: bone('head', 600, 330, 'opacity 0..1 (switch on)'),
    },
    motions: {
      nod: motion(1600, {
        head: [0, 14, 0, 14, 0, 0],
        upper: [0, 3, 0, 3, 0, 0],
        lower: [0, -1, 0, -1, 0, 0],
      }),
      search: motion(3600, { head: [-18, -8, 18, 10], upper: [-6, 0, 8, 2], lower: [3, 0, -4, 0] }),
      'switch-on': {
        duration: 900,
        loop: false,
        keys: [
          { time: 0, values: { 'beam.opacity': 0, head: 12, upper: 4 }, ease: 'inOut' },
          { time: 350, values: { 'beam.opacity': 0, head: -4, upper: -1 }, ease: 'hold' },
          { time: 430, values: { 'beam.opacity': 1, head: -4, upper: -1 }, ease: 'hold' },
          { time: 520, values: { 'beam.opacity': 0.2, head: -4, upper: -1 }, ease: 'hold' },
          { time: 600, values: { 'beam.opacity': 1, head: -4, upper: -1 }, ease: 'inOut' },
          { time: 900, values: { 'beam.opacity': 1, head: 0, upper: 0 } },
        ],
      },
    },
    parts: [
      ['beam', faint(0.5, poly('glow.light', [516, 420], [716, 262], [880, 780], [420, 860]))],
      ['lower', line('dark', 14, 'M272 890L182 560M302 884L212 552', 'lamp-arm')],
      [
        'base',
        path(
          'primary',
          'M120 916Q130 880 200 876L360 876Q430 880 440 916L444 944Q444 960 428 960L132 960Q116 960 116 944Z',
        ),
        path('primary.shade', 'M116 930L444 930L444 944Q444 960 428 960L132 960Q116 960 116 944Z'),
        oval('dark', 280, 880, 52, 18),
      ],
      [
        'upper',
        line('dark', 14, 'M186 546L510 236M206 570L530 262', 'lamp-arm'),
        circle('primary', 196, 556, 36),
        circle('light', 196, 556, 13),
      ],
      [
        'head',
        circle('glow', 616, 344, 66),
        path(
          'primary',
          'M462 222Q470 168 524 160Q566 160 590 178Q704 170 744 256Q750 272 738 282L528 438Q514 446 502 436Q430 370 474 262Q464 240 462 222Z',
        ),
        path(
          'primary.shade',
          'M744 256Q750 272 738 282L528 438Q514 446 502 436Q492 426 484 414Q640 340 730 232Q738 242 744 256Z',
        ),
        circle('dark', 520, 250, 24),
        circle('light', 520, 250, 8),
      ],
    ],
  })
