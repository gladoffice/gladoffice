// SPDX-License-Identifier: Apache-2.0
// The drawn subjects' vehicles (docs/spec/svg-asset-library.md, 10, Own motions). Wheels
// hang from the root, not the body, so a body that bounces leaves them on the ground.
import { bone, circle, line, motion, path, puff, rect, subject, turn } from './lib.mjs'

const spokes = (paint, w, cx, cy, r, count, inner = 0) =>
  line(
    paint,
    w,
    Array.from({ length: count }, (_, i) => {
      const [[a, b], [c, d]] = turn((360 / count) * i, cx, cy, [
        [cx + inner, cy],
        [cx + r, cy],
      ])
      return `M${a} ${b}L${c} ${d}`
    }).join(''),
    'spokes',
  )

const bikeWheel = (x) => [
  line(
    'dark',
    14,
    `M${x - 168} 700A168 168 0 1 1 ${x + 168} 700A168 168 0 1 1 ${x - 168} 700Z`,
    'tyre',
  ),
  line(
    'metal.light',
    8,
    `M${x - 154} 700A154 154 0 1 1 ${x + 154} 700A154 154 0 1 1 ${x - 154} 700Z`,
    'rim',
  ),
  spokes('metal', 4, x, 700, 150, 12),
  circle('dark', x, 700, 18),
]

export const bicycle = () =>
  subject({
    id: 'vehicles-city-bike-with-a-basket-flat-cut',
    name: 'City bike with a basket',
    tags: ['bicycle', 'bike', 'cycling', 'city', 'basket', 'green travel'],
    category: 'vehicles',
    view: 'side',
    rig: 'parts',
    ground: 875,
    size: { class: 'bicycle', height: 1080 },
    W: 1000,
    H: 900,
    roles: { frame: 'teal', dark: 'ink', metal: 'steel', saddle: 'wood', flower: 'coral' },
    bones: {
      bike: bone(null, 480, 860),
      'wheel-back': bone('bike', 208, 700, 'spin'),
      'wheel-front': bone('bike', 780, 700, 'spin'),
      crank: bone('bike', 450, 712, 'spin'),
      flowers: bone('bike', 800, 330, 'rotate -7..7 (sway)'),
    },
    motions: {
      ride: {
        ...motion(1200, { flowers: [-3, 4, -5, 3], 'bike.y': [0, -2, 0, -3] }),
        spin: { 'wheel-back': 1, 'wheel-front': 1, crank: 1 },
      },
      sway: motion(2400, { flowers: [-6, 6] }),
    },
    parts: [
      ['wheel-back', bikeWheel(208)],
      ['wheel-front', bikeWheel(780)],
      [
        'flowers',
        line('frame.light', 8, 'M770 340L752 250M806 340L812 232M840 340L870 262', 'stems'),
        [
          [752, 244, 'flower'],
          [812, 222, 'saddle.light'],
          [872, 254, 'flower.light'],
        ].map(([x, y, paint]) => [
          [0, 72, 144, 216, 288].map((a) => {
            const [[px, py]] = turn(a, x, y, [[x, y - 20]])
            return circle(paint, px, py, 16)
          }),
          circle('dark', x, y, 10),
        ]),
      ],
      [
        'bike',
        line('frame.shade', 14, 'M208 700L450 712M208 700L372 430', 'bicycle-frame'),
        line('frame', 14, 'M36 636A184 184 0 0 1 330 562', 'mudguard'),
        line(
          'frame',
          18,
          'M450 712L356 390M450 712Q560 640 696 420M376 470Q520 560 640 510',
          'bicycle-frame',
        ),
        line('frame', 18, 'M686 360L720 470Q744 560 780 700', 'bicycle-frame'),
        line('metal.shade', 14, 'M690 372L668 300Q660 270 630 274L580 284', 'handlebar'),
        rect('dark', 556, 270, 84, 26, 12),
        path(
          'saddle.shade',
          'M270 352Q276 330 320 334L420 344Q452 350 450 366Q446 378 416 376Q370 374 340 398Q290 404 270 352Z',
        ),
        rect('metal.shade', 344, 376, 22, 40, 4),
        path('saddle', 'M716 318L894 318L872 432Q868 446 854 446L756 446Q742 446 738 432Z'),
        line(
          'saddle.shade',
          6,
          'M724 354L886 354M732 392L878 392M768 324L776 440M806 324L806 440M844 324L836 440',
        ),
        rect('saddle.light', 706, 306, 198, 22, 10),
        circle('flower', 60, 566, 18),
        line('metal.shade', 14, 'M690 380L744 410', 'basket-bracket'),
      ],
      [
        'crank',
        line('dark', 8, 'M386 712A64 64 0 1 1 514 712A64 64 0 1 1 386 712Z', 'chainring'),
        spokes('dark', 8, 450, 712, 62, 5),
        line('metal.shade', 14, 'M450 712L450 806M450 712L450 618', 'crank'),
        rect('dark', 408, 798, 84, 22, 8),
        rect('dark', 408, 604, 84, 22, 8),
        circle('metal', 450, 712, 20),
      ],
    ],
  })

const vanWheel = (x) => [
  circle('dark', x, 610, 90),
  circle('light', x, 610, 52),
  [0, 72, 144, 216, 288].map((a) => {
    const [[px, py]] = turn(a, x, 610, [[x, 578]])
    return circle('dark.light', px, py, 9)
  }),
  circle('primary', x, 610, 20),
]

export const camper = () =>
  subject({
    id: 'vehicles-camper-van-with-a-surfboard-flat-cut',
    name: 'Camper van with a surfboard',
    tags: ['camper', 'van', 'road trip', 'holiday', 'surf', 'summer'],
    category: 'vehicles',
    view: 'side',
    rig: 'parts',
    ground: 700,
    size: { class: 'van', height: 2100 },
    W: 1000,
    H: 740,
    roles: { primary: 'coral', light: 'cream', dark: 'ink', glass: 'sky', board: 'gold' },
    bones: {
      van: bone(null, 500, 700),
      body: bone('van', 500, 610, 'translateY -8..0 (bounce)'),
      board: bone('body', 470, 128, 'rotate -2..2 (rattle)'),
      'wheel-back': bone('van', 236, 610, 'spin'),
      'wheel-front': bone('van', 760, 610, 'spin'),
      curtain: bone('body', 316, 232, 'rotate -5..5 (sway)'),
    },
    motions: {
      drive: {
        ...motion(900, {
          'body.y': [0, -7, 0, -4],
          body: [0, -0.5, 0, 0.5],
          board: [-0.8, 0.8, -0.5, 0.8],
          curtain: [-3, 2, -2, 3],
        }),
        spin: { 'wheel-back': 1, 'wheel-front': 1 },
      },
      idle: motion(360, { 'body.y': [0, -2.5], board: [0, 0.5] }),
    },
    parts: [
      [
        'body',
        path('light', 'M70 400L70 250Q72 160 164 156L700 156Q812 160 860 270L916 400Z'),
        path(
          'primary',
          'M56 400L916 400Q952 420 952 476L952 560Q952 590 922 590L78 590Q48 590 48 560L48 430Q48 404 56 400Z',
        ),
        path('primary.shade', 'M48 540L952 540L952 560Q952 590 922 590L78 590Q48 590 48 560Z'),
        path('glass', 'M640 214L712 214Q774 222 808 292L842 372L640 372Z'),
        path('glass.light', 'M676 214L726 214L690 372L640 372L640 360Z'),
        rect('glass.shade', 130, 214, 200, 158, 20),
        rect('glass', 360, 214, 220, 158, 20),
        path('glass.light', 'M480 214L540 214L470 372L410 372Z'),
        line('primary.shade', 6, 'M612 180L612 572M612 440L390 440L390 572'),
        rect('light', 560, 462, 40, 12, 6),
        rect('light', 640, 462, 40, 12, 6),
        path('light', 'M48 432L952 432L950 448L48 448Z'),
        circle('board.light', 916, 492, 26),
        rect('board', 44, 470, 20, 50, 6),
        path('dark', 'M136 606Q136 500 236 500Q336 500 336 606Z'),
        path('dark', 'M660 606Q660 500 760 500Q860 500 860 606Z'),
        rect('dark', 926, 556, 50, 28, 10),
        rect('dark', 24, 556, 50, 28, 10),
        line('dark', 14, 'M250 158L250 128M650 158L650 128', 'roof-rack'),
      ],
      [
        'curtain',
        path(
          'light',
          'M130 230Q130 214 150 214L316 214L304 300Q284 326 262 300Q240 326 218 300Q196 326 174 300Q152 326 130 300Z',
        ),
      ],
      [
        'board',
        path('board', 'M110 112Q300 60 560 74Q740 84 830 112Q740 138 560 142Q300 150 110 112Z'),
        path(
          'primary',
          'M118 108Q300 102 560 104Q740 106 824 110Q740 118 560 118Q300 120 118 116Z',
        ),
      ],
      ['wheel-back', vanWheel(236)],
      ['wheel-front', vanWheel(760)],
    ],
  })

const gore = (paint, a, b) =>
  path(
    paint,
    `M400 40C${400 + a * 250} 44 ${400 + a * 344} 180 ${400 + a * 340} 320C${400 + a * 330} 470 ${400 + a * 170} 590 ${400 + a * 84} 690` +
      `L${400 + b * 84} 690C${400 + b * 170} 590 ${400 + b * 330} 470 ${400 + b * 340} 320C${400 + b * 344} 180 ${400 + b * 250} 44 400 40Z`,
  )

export const balloon = () =>
  subject({
    id: 'vehicles-hot-air-balloon-with-stripes-flat-cut',
    name: 'Hot-air balloon with stripes',
    tags: ['balloon', 'hot air', 'sky', 'travel', 'float', 'adventure'],
    category: 'vehicles',
    view: 'front',
    rig: 'parts',
    ground: null,
    size: { class: 'balloon', height: 22000 },
    W: 800,
    H: 1000,
    roles: { primary: 'coral', light: 'cream', accent: 'gold', basket: 'wood', dark: 'ink' },
    bones: {
      balloon: bone(null, 400, 360, 'rotate -4..4 (drift)'),
      basket: bone('balloon', 400, 690, 'rotate -7..7 (swing)'),
      flame: bone('balloon', 400, 780, 'scaleY 0..1.3 (burn)'),
      flag: bone('basket', 456, 860, 'rotate -12..12 (flutter)'),
    },
    motions: {
      float: motion(4200, {
        'balloon.y': [0, -16, -28, -14],
        balloon: [-2, 0, 2, 0],
        basket: [3, -1, -3, 1],
        'flame.opacity': [0],
      }),
      burn: motion(1200, {
        'flame.scaleY': [0.7, 1.25, 0.9, 1.3],
        'flame.scaleX': [1, 0.85, 1.05, 0.9],
        'balloon.y': [0, -5, -8, -4],
      }),
    },
    parts: [
      [
        'basket',
        line(
          'dark',
          4,
          'M322 676L336 852M478 676L464 852M364 690L366 852M436 690L434 852',
          'ropes',
        ),
      ],
      [
        'flame',
        path('accent', 'M400 676Q440 724 424 764Q414 786 400 786Q386 786 376 764Q360 724 400 676Z'),
        path(
          'accent.light',
          'M400 716Q420 744 412 766Q408 778 400 778Q392 778 388 766Q380 744 400 716Z',
        ),
      ],
      [
        'balloon',
        gore('primary.shade', -1, 1),
        gore('light.shade', -1, 0.72),
        gore('primary', -1, 0.36),
        gore('light', -0.36 * 2.0, 0.36),
        gore('primary', -0.36, 0.36),
        gore('primary', -1, -0.72),
        path('accent', 'M62 290Q400 372 738 290Q742 330 736 362Q400 446 64 362Q58 330 62 290Z'),
        path('accent.shade', 'M618 312Q686 302 738 290Q742 330 736 362Q686 376 610 388Z'),
        path('dark', 'M312 684L488 684L478 714L322 714Z'),
      ],
      [
        'basket',
        path('basket', 'M322 850L478 850L466 962Q464 976 450 976L350 976Q336 976 334 962Z'),
        path('basket.shade', 'M430 850L478 850L466 962Q464 976 450 976L416 976Z'),
        line('basket.shade', 6, 'M328 888L472 888M332 928L468 928'),
        rect('basket.light', 312, 838, 176, 24, 10),
      ],
      [
        'flag',
        path(
          'accent',
          'M470 862Q500 852 530 868Q556 878 584 866L576 906Q548 918 522 908Q496 894 470 904Z',
        ),
      ],
    ],
  })

export const tugboat = () =>
  subject({
    id: 'vehicles-tugboat-with-a-puffing-funnel-flat-cut',
    name: 'Tugboat with a puffing funnel',
    tags: ['tugboat', 'boat', 'harbour', 'sea', 'ship', 'smoke'],
    category: 'vehicles',
    view: 'side',
    rig: 'parts',
    ground: null,
    size: { class: 'boat', height: 6000 },
    W: 1000,
    H: 940,
    roles: { primary: 'coral', light: 'cream', dark: 'ink', water: 'sky', accent: 'gold' },
    bones: {
      boat: bone(null, 500, 780, 'rotate -5..5 (rock)'),
      'puff-1': bone('boat', 386, 250, 'opacity 0..1 (puff)'),
      'puff-2': bone('boat', 330, 170, 'opacity 0..1 (puff)'),
      'puff-3': bone('boat', 230, 90, 'opacity 0..1 (puff)'),
      flag: bone('boat', 836, 420, 'rotate -10..10 (flutter)'),
      waves: bone(null, 500, 850, 'translateX -36..36 (roll)'),
      'waves-back': bone(null, 500, 800, 'translateX -36..36 (roll)'),
    },
    motions: {
      sail: motion(2800, {
        boat: [-2.5, 0, 2.5, 0],
        'boat.y': [0, -10, 0, 8],
        'waves.x': [-30, 0, 30, 0],
        'waves-back.x': [24, 0, -24, 0],
        flag: [-6, 8, -4, 6],
        'puff-1.opacity': [0.3, 1, 1, 1],
        'puff-2.opacity': [1, 0.4, 1, 1],
        'puff-3.opacity': [1, 0.8, 0.2, 0.7],
        'puff-1.scaleX': [0.6, 0.9, 1.05, 1],
        'puff-1.scaleY': [0.6, 0.9, 1.05, 1],
        'puff-3.x': [-10, -24, 0, -4],
      }),
      rock: motion(2400, { boat: [-4, 4], 'waves.x': [-20, 20], 'waves-back.x': [16, -16] }),
    },
    parts: [
      [
        'waves-back',
        path(
          'water',
          'M40 800Q100 750 160 800T280 800T400 800T520 800T640 800T760 800T880 800T960 790L960 880L40 880Z',
        ),
      ],
      ['puff-3', puff('light.shade', [190, 104, 44], [240, 84, 52], [276, 112, 36])],
      ['puff-2', puff('light.shade', [306, 180, 34], [342, 164, 42], [372, 188, 26])],
      ['puff-1', puff('light.shade', [374, 256, 24], [400, 248, 30])],
      [
        'boat',
        path('primary', 'M340 320L446 320L454 500L332 500Z'),
        path('primary.shade', 'M414 320L446 320L454 500L408 500Z'),
        path('dark', 'M330 300L456 300L454 350L332 350Z'),
        line('dark', 14, 'M836 610L836 410', 'mast'),
        path('light', 'M470 420L720 420L744 640L470 640Z'),
        path('light.shade', 'M688 420L720 420L744 640L700 640Z'),
        rect('primary', 448, 396, 300, 34, 14),
        rect('water.shade', 506, 462, 78, 74, 14),
        rect('water.shade', 612, 462, 78, 74, 14),
        rect('light', 236, 500, 240, 140, 14),
        [290, 356, 422].map((x) => [circle('dark', x, 568, 24), circle('water', x, 568, 14)]),
        path('dark', 'M70 624L700 624Q850 610 972 548Q960 730 838 850L200 850Q110 790 70 624Z'),
        path('primary', 'M124 756Q158 820 200 850L838 850Q888 804 920 740Q600 762 124 756Z'),
        path(
          'accent',
          'M60 604L700 604Q850 588 962 528Q980 526 980 544L972 580Q850 634 700 648L68 648Z',
        ),
        [210, 390, 570, 750].map((x) => [
          circle('dark.light', x, 706, 36),
          circle('dark', x, 706, 16),
        ]),
      ],
      [
        'flag',
        path(
          'accent',
          'M838 414Q868 398 900 416Q928 430 960 414L952 470Q926 484 898 470Q868 456 838 470Z',
        ),
      ],
      [
        'waves',
        path(
          'water.shade',
          'M30 850Q90 800 150 850T270 850T390 850T510 850T630 850T750 850T870 850T970 842L970 900Q970 916 954 916L46 916Q30 916 30 900Z',
        ),
      ],
    ],
  })

export const rocket = () =>
  subject({
    id: 'vehicles-rocket-lifting-off-flat-cut',
    name: 'Rocket lifting off',
    tags: ['rocket', 'space', 'launch', 'startup', 'fly', 'science'],
    category: 'vehicles',
    view: 'side',
    rig: 'parts',
    ground: null,
    size: { class: 'rocket', height: 40000 },
    W: 700,
    H: 1000,
    roles: { light: 'cream', primary: 'coral', dark: 'ink', glass: 'sky', fire: 'gold' },
    bones: {
      rocket: bone(null, 350, 480, 'translateY -40..0 (lift off)'),
      flame: bone('rocket', 350, 740, 'scaleY 0.6..1.2 (burn)'),
      'flame-core': bone('rocket', 350, 740, 'scaleY 0.6..1.2 (burn)'),
      'smoke-l': bone(null, 200, 900, 'opacity 0..1 (billow)'),
      'smoke-r': bone(null, 500, 900, 'opacity 0..1 (billow)'),
    },
    motions: {
      burn: motion(360, {
        'flame.scaleY': [0.85, 1.08],
        'flame.scaleX': [1.05, 0.92],
        'flame-core.scaleY': [1.1, 0.8],
        'rocket.x': [-2, 2],
        'smoke-l.scaleX': [1, 1.04],
        'smoke-r.scaleY': [1.04, 1],
      }),
      'lift-off': motion(
        2600,
        {
          'rocket.y': [0, -6, -40, -180, -520, -1100],
          'flame.scaleY': [0.2, 0.9, 1.1, 1.3, 1.5, 1.6],
          'flame-core.scaleY': [0.2, 1, 0.9, 1.2, 1.3, 1.4],
          'smoke-l.x': [40, 0, -20, -40, -60, -80],
          'smoke-r.x': [-40, 0, 20, 40, 60, 80],
          'smoke-l.scaleX': [0.4, 1, 1.15, 1.25, 1.3, 1.35],
          'smoke-l.scaleY': [0.4, 1, 1.1, 1.15, 1.15, 1.15],
          'smoke-r.scaleX': [0.4, 1, 1.15, 1.25, 1.3, 1.35],
          'smoke-r.scaleY': [0.4, 1, 1.1, 1.15, 1.15, 1.15],
          'smoke-l.opacity': [0, 1, 1, 1, 0.7, 0],
          'smoke-r.opacity': [0, 1, 1, 1, 0.7, 0],
        },
        { loop: false },
      ),
      hover: motion(2600, {
        'rocket.y': [0, -14],
        rocket: [-1.5, 1.5],
        'flame.scaleY': [0.8, 1, 0.85, 1.05],
      }),
    },
    parts: [
      [
        'flame',
        path(
          'fire',
          'M276 740L424 740Q446 820 402 884Q392 862 376 860Q368 916 350 950Q332 916 324 860Q308 862 298 884Q254 820 276 740Z',
        ),
      ],
      ['flame-core', path('fire.light', 'M310 740L390 740Q398 800 350 868Q302 800 310 740Z')],
      [
        'rocket',
        path('primary.shade', 'M236 500Q130 560 118 740Q180 690 262 696Z'),
        path('primary.shade', 'M464 500Q570 560 582 740Q520 690 438 696Z'),
        path('dark', 'M276 690L424 690L436 744L264 744Z'),
        path(
          'light',
          'M350 40Q486 170 478 420Q472 590 430 704L270 704Q228 590 222 420Q214 170 350 40Z',
        ),
        path(
          'light.shade',
          'M350 40Q486 170 478 420Q472 590 430 704L372 704Q420 560 418 400Q416 180 350 40Z',
        ),
        path('primary', 'M350 40Q424 112 456 220Q350 260 244 220Q276 112 350 40Z'),
        path('primary.shade', 'M350 40Q424 112 456 220Q432 232 404 238Q392 120 350 40Z'),
        circle('dark', 350, 352, 76),
        circle('glass', 350, 352, 54),
        path(
          'glass.light',
          'M312 352A38 38 0 0 1 350 314L364 316Q330 332 326 374Q314 366 312 352Z',
        ),
        path('dark', 'M225 480Q350 520 475 480L473 512Q350 552 227 512Z'),
        path('primary', 'M350 560Q376 620 366 748L334 748Q324 620 350 560Z'),
      ],
      [
        'smoke-l',
        puff('light.shade', [92, 914, 58], [168, 880, 68], [246, 906, 60], [296, 936, 38]),
        rect('light.shade', 70, 920, 240, 54, 26),
      ],
      [
        'smoke-r',
        puff('light.shade', [608, 914, 58], [532, 880, 68], [454, 906, 60], [404, 936, 38]),
        rect('light.shade', 390, 920, 240, 54, 26),
      ],
    ],
  })
