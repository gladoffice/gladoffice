// SPDX-License-Identifier: Apache-2.0
// The drawn subjects' buildings (docs/spec/svg-asset-library.md, 10, Own motions).
import { bone, circle, faint, line, motion, path, poly, puff, rect, subject, turn } from './lib.mjs'

/** one sail: a lattice on a pole, pointing up from the hub, turned by `deg` */
const sail = (deg) => {
  const at = (...pts) => turn(deg, 450, 390, pts)
  const run = (...pts) => {
    const p = at(...pts)
    return `M${p[0].join(' ')}L${p[1].join(' ')}`
  }
  return [
    poly('light', ...at([458, 330], [534, 330], [534, 50], [458, 50])),
    poly('light.shade', ...at([496, 330], [534, 330], [534, 50], [496, 50])),
    line(
      'wood.shade',
      6,
      [50, 106, 162, 218, 274, 330].map((y) => run([450, y], [534, y])).join('') +
        run([534, 50], [534, 330]),
    ),
    line('wood.shade', 14, run([450, 390], [450, 36]), 'sail-pole'),
  ]
}

export const windmill = () =>
  subject({
    id: 'buildings-windmill-with-turning-sails-flat-cut',
    name: 'Windmill with turning sails',
    tags: ['windmill', 'mill', 'farm', 'wind', 'holland', 'countryside'],
    category: 'buildings',
    view: 'front',
    rig: 'parts',
    ground: 980,
    size: { class: 'tower', height: 24000 },
    W: 900,
    H: 1000,
    roles: {
      brick: 'brick',
      light: 'cream',
      wood: 'wood',
      roof: 'ink',
      door: 'teal',
      ground: 'leaf',
    },
    bones: {
      ground: bone(null, 450, 980),
      tower: bone('ground', 450, 950),
      sails: bone('tower', 450, 390, 'spin'),
      door: bone('tower', 414, 880, 'scaleX 1..0.2 (open)'),
    },
    motions: {
      turn: { ...motion(6000, { tower: [0] }), spin: { sails: 1 } },
      gust: motion(3200, { sails: [0, 12, 4, 16, 6], tower: [0, 0.3, 0, 0.3, 0] }),
      'open-door': motion(900, { 'door.scaleX': [1, 0.15] }, { loop: false, ease: 'inOut' }),
    },
    parts: [
      [
        'ground',
        path(
          'ground',
          'M40 962Q200 916 450 920Q700 916 860 962Q868 980 850 980L50 980Q32 980 40 962Z',
        ),
      ],
      [
        'tower',
        path('brick', 'M336 380L564 380L640 944L260 944Z'),
        path('brick.shade', 'M500 380L564 380L640 944L540 944Z'),
        path('light', 'M318 560L582 560L590 616L310 616Z'),
        path('light.shade', 'M517 560L582 560L590 616L524 616Z'),
        line(
          'brick.shade',
          6,
          'M330 700L372 700M400 730L440 730M320 780L360 780M352 480L392 480M424 510L462 510M330 860L352 860',
        ),
        path('roof', 'M316 390Q320 262 450 226Q580 262 584 390Z'),
        path('roof.light', 'M450 226Q580 262 584 390L510 390Q508 286 450 226Z'),
        rect('light', 300, 378, 300, 26, 10),
        path('light', 'M420 646Q420 612 450 612Q480 612 480 646L480 680L420 680Z'),
        path('roof', 'M430 646Q430 622 450 622Q470 622 470 646L470 670L430 670Z'),
        path('light', 'M400 944L400 830Q400 776 450 776Q500 776 500 830L500 944Z'),
        path('roof', 'M414 944L414 832Q414 790 450 790Q486 790 486 832L486 944Z'),
      ],
      [
        'door',
        path('door', 'M414 944L414 832Q414 790 450 790Q486 790 486 832L486 944Z'),
        circle('light', 474, 872, 6),
      ],
      [
        'sails',
        [28, 118, 208, 298].map(sail),
        circle('roof', 450, 390, 32),
        circle('light', 450, 390, 13),
      ],
    ],
  })

export const lighthouse = () =>
  subject({
    id: 'buildings-lighthouse-with-a-sweeping-beam-flat-cut',
    name: 'Lighthouse with a sweeping beam',
    tags: ['lighthouse', 'sea', 'coast', 'beacon', 'light', 'guide'],
    category: 'buildings',
    view: 'front',
    rig: 'parts',
    ground: null,
    size: { class: 'tower', height: 32000 },
    W: 1000,
    H: 1000,
    roles: { primary: 'coral', light: 'cream', dark: 'ink', glow: 'gold', water: 'blue' },
    bones: {
      rock: bone(null, 500, 900),
      tower: bone('rock', 500, 860),
      'beam-l': bone('tower', 470, 212, 'scaleX 0..1 (sweep)'),
      'beam-r': bone('tower', 530, 212, 'scaleX 0..1 (sweep)'),
      lamp: bone('tower', 500, 212, 'scale 0.8..1.2 (glow)'),
      waves: bone(null, 500, 940, 'translateX -30..30 (roll)'),
    },
    motions: {
      sweep: motion(
        4000,
        {
          'beam-r.scaleX': [1, 0.05, 0.05, 0.05],
          'beam-r.opacity': [1, 0, 0, 0],
          'beam-l.scaleX': [0.05, 0.05, 1, 0.05],
          'beam-l.opacity': [0, 0, 1, 0],
          'lamp.scaleX': [1, 1.25, 1, 1.25],
          'lamp.scaleY': [1, 1.25, 1, 1.25],
          'waves.x': [-16, 0, 16, 0],
        },
        { ease: 'inOut' },
      ),
      flash: motion(
        1600,
        {
          'beam-l.opacity': [1, 1, 0.1, 0.1],
          'beam-r.opacity': [1, 1, 0.1, 0.1],
          'lamp.scaleX': [1.2, 1.2, 0.8, 0.8],
          'lamp.scaleY': [1.2, 1.2, 0.8, 0.8],
          'waves.x': [-8, 0, 8, 0],
        },
        { ease: 'inOut' },
      ),
    },
    parts: [
      ['beam-l', faint(0.65, poly('glow.light', [470, 196], [470, 228], [30, 320], [30, 104]))],
      ['beam-r', faint(0.65, poly('glow.light', [530, 196], [530, 228], [970, 320], [970, 104]))],
      [
        'rock',
        path(
          'dark',
          'M170 930Q210 850 300 838Q340 800 420 812L620 812Q700 800 730 846Q820 860 850 930L850 955L170 955Z',
        ),
        path(
          'dark.light',
          'M300 838Q340 800 420 812L470 812Q420 850 330 862Q260 880 220 930L170 930Q210 850 300 838Z',
        ),
      ],
      [
        'tower',
        path('light', 'M424 330L576 330L626 830L374 830Z'),
        path('primary', 'M414 430L586 430L596 530L404 530Z'),
        path('primary', 'M394 630L606 630L616 730L384 730Z'),
        path('light.shade', 'M540 330L576 330L586 430L548 430Z'),
        path('primary.shade', 'M548 430L586 430L596 530L556 530Z'),
        path('light.shade', 'M556 530L596 530L606 630L564 630Z'),
        path('primary.shade', 'M564 630L606 630L616 730L572 730Z'),
        path('light.shade', 'M572 730L616 730L626 830L580 830Z'),
        path('dark', 'M468 830L468 776Q468 744 500 744Q532 744 532 776L532 830Z'),
        rect('dark', 482, 560, 36, 48, 18),
        rect('dark', 484, 366, 32, 42, 16),
        rect('dark', 388, 308, 224, 28, 8),
        line(
          'dark',
          8,
          'M398 308L398 262M448 308L448 262M552 308L552 262M602 308L602 262M394 262L606 262',
          'railing',
        ),
        rect('glow.light', 446, 158, 108, 150),
        line('dark', 8, 'M446 158L446 308M554 158L554 308', 'lantern-frame'),
        path('primary', 'M420 160Q428 92 500 76Q572 92 580 160Z'),
        path('primary.shade', 'M500 76Q572 92 580 160L530 160Q532 108 500 76Z'),
        line('dark', 8, 'M500 78L500 40'),
        circle('dark', 500, 40, 11),
      ],
      ['lamp', circle('glow', 500, 212, 32)],
      [
        'waves',
        path(
          'water',
          'M60 930Q120 886 180 930T300 930T420 930T540 930T660 930T780 930T940 922L940 964Q940 980 924 980L76 980Q60 980 60 964Z',
        ),
        line(
          'water.light',
          6,
          'M160 956Q200 940 240 956M420 960Q460 944 500 960M700 956Q740 940 780 956',
        ),
      ],
    ],
  })

export const flowerShop = () =>
  subject({
    id: 'buildings-flower-shop-with-an-awning-flat-cut',
    name: 'Flower shop with an awning',
    tags: ['shop', 'store', 'florist', 'awning', 'street', 'small business'],
    category: 'buildings',
    view: 'front',
    rig: 'parts',
    ground: 940,
    size: { class: 'shopfront', height: 4600 },
    W: 1000,
    H: 980,
    roles: {
      wall: 'teal',
      light: 'cream',
      primary: 'coral',
      glass: 'sky',
      wood: 'wood',
      leaf: 'leaf',
    },
    bones: {
      shop: bone(null, 500, 940),
      door: bone('shop', 640, 700, 'scaleX 1..0.2 (open)'),
      awning: bone('shop', 500, 330, 'scaleY 0.2..1 (unroll)'),
      sign: bone('shop', 902, 420, 'rotate -12..12 (swing)'),
      plants: bone('shop', 260, 850, 'rotate -4..4 (sway)'),
      tag: bone('door', 726, 566, 'rotate -10..10'),
    },
    motions: {
      breeze: motion(2800, {
        sign: [-7, 7],
        plants: [-1.5, 2],
        'awning.scaleY': [1, 1.03],
        tag: [-3, 3],
      }),
      open: motion(
        1800,
        {
          'awning.scaleY': [0.15, 1.06, 1, 1, 1],
          'door.scaleX': [1, 1, 1, 0.25, 0.25],
          'tag.opacity': [1, 1, 1, 0, 0],
          sign: [0, 9, -7, 4, 0],
        },
        { loop: false, ease: 'inOut' },
      ),
    },
    parts: [
      [
        'shop',
        path('wall', 'M90 170L860 170L860 940L90 940Z'),
        path('wall.shade', 'M790 170L860 170L860 940L790 940Z'),
        rect('light', 66, 140, 818, 44, 10),
        path(
          'light',
          'M200 206L740 206Q756 206 756 222L756 296Q756 312 740 312L200 312Q184 312 184 296L184 222Q184 206 200 206Z',
        ),
        [
          [300, 260],
          [470, 260],
          [640, 260],
        ].map(([x, y]) => [
          [0, 72, 144, 216, 288].map((a) => {
            const [[px, py]] = turn(a, x, y, [[x, y - 22]])
            return circle('primary', px, py, 17)
          }),
          circle('light', x, y, 11),
        ]),
        line('leaf', 8, 'M346 260Q385 236 424 260M516 260Q555 284 594 260'),
        rect('light', 140, 470, 432, 330, 12),
        rect('glass', 160, 490, 392, 290),
        poly('glass.light', [270, 490], [370, 490], [230, 780], [160, 780], [160, 718]),
        line('light', 14, 'M356 490L356 780', 'glazing-bar'),
        rect('light', 616, 470, 196, 470, 12),
        rect('wall.shade', 636, 490, 156, 450),
        rect('light', 90, 892, 500, 48),
      ],
      [
        'door',
        rect('primary', 636, 490, 156, 450),
        rect('glass', 660, 516, 108, 230, 8),
        rect('primary.shade', 660, 772, 108, 132, 8),
        circle('light', 772, 756, 10),
      ],
      [
        'tag',
        line('wood.shade', 4, 'M690 596L714 566L738 596'),
        rect('light', 674, 594, 80, 40, 6),
        rect('leaf', 688, 608, 52, 12, 6),
      ],
      [
        'awning',
        Array.from({ length: 8 }, (_, i) => {
          const top = 110 + i * 91.25
          const low = 70 + i * 101.25
          return path(
            i % 2 ? 'light' : 'primary',
            `M${top} 330L${top + 91.25} 330L${low + 101.25} 440Q${low + 101.25} 484 ${low + 50.6} 484Q${low} 484 ${low} 440Z`,
          )
        }),
        path('primary.shade', 'M110 330L840 330L846 344L104 344Z'),
      ],
      [
        'sign',
        line('wood.shade', 8, 'M856 400L960 400M880 400L880 432M940 400L940 432', 'sign-bracket'),
        rect('wood', 856, 430, 108, 92, 14),
        path(
          'light',
          'M910 508Q872 484 878 462Q888 446 902 456L910 466L918 456Q932 446 942 462Q948 484 910 508Z',
        ),
      ],
      [
        'plants',
        path(
          'leaf',
          'M150 850Q110 760 160 700Q200 760 190 850ZM230 850Q190 730 250 660Q306 740 280 850ZM340 850Q330 750 390 700Q428 780 384 850Z',
        ),
        path(
          'leaf.shade',
          'M196 850Q180 770 214 730Q246 780 236 850ZM290 850Q290 760 330 730Q356 790 332 850ZM390 850Q400 780 446 750Q460 810 430 850Z',
        ),
        [
          [160, 700],
          [250, 664],
          [330, 730],
          [392, 700],
          [446, 750],
          [212, 734],
        ].map(([x, y], i) => [
          circle(i % 2 ? 'light' : 'primary', x, y, 24),
          circle(i % 2 ? 'primary' : 'light', x, y, 9),
        ]),
        path('wood', 'M120 842L480 842L466 926Q464 940 450 940L150 940Q136 940 134 926Z'),
        path('wood.shade', 'M124 866L476 866L472 890L128 890Z'),
      ],
    ],
  })

const star = (x, y, r) =>
  path(
    'glow',
    `M${x} ${y - r}Q${x + r * 0.16} ${y - r * 0.16} ${x + r} ${y}Q${x + r * 0.16} ${y + r * 0.16} ${x} ${y + r}Q${x - r * 0.16} ${y + r * 0.16} ${x - r} ${y}Q${x - r * 0.16} ${y - r * 0.16} ${x} ${y - r}Z`,
  )

export const observatory = () =>
  subject({
    id: 'buildings-observatory-with-a-telescope-flat-cut',
    name: 'Observatory with a telescope',
    tags: ['observatory', 'telescope', 'astronomy', 'stars', 'science', 'night'],
    category: 'buildings',
    view: 'front',
    rig: 'parts',
    ground: null,
    size: { class: 'house', height: 9800 },
    W: 1000,
    H: 940,
    roles: {
      dome: 'steel',
      wall: 'cream',
      dark: 'ink',
      accent: 'coral',
      glow: 'gold',
      ground: 'plum',
    },
    bones: {
      hill: bone(null, 500, 900),
      building: bone('hill', 500, 840),
      dome: bone('building', 500, 540, 'rotate -6..6 (track)'),
      telescope: bone('dome', 520, 430, 'rotate -16..18 (aim)'),
      'stars-1': bone(null, 200, 200, 'opacity 0.2..1 (twinkle)'),
      'stars-2': bone(null, 700, 100, 'opacity 0.2..1 (twinkle)'),
    },
    motions: {
      twinkle: motion(2600, { 'stars-1.opacity': [1, 0.25], 'stars-2.opacity': [0.25, 1] }),
      track: motion(5200, {
        telescope: [-8, 0, 12, 4],
        'stars-1.opacity': [1, 0.4, 1, 0.4],
        'stars-2.opacity': [0.4, 1, 0.4, 1],
      }),
    },
    parts: [
      ['stars-1', star(150, 270, 34), star(300, 120, 26), star(890, 330, 24)],
      ['stars-2', star(90, 470, 22), star(500, 70, 22), star(200, 60, 18), star(920, 120, 30)],
      [
        'telescope',
        line('dark', 14, 'M520 440L640 300'),
        poly('accent', [486, 424], [548, 478], [776, 218], [698, 150]),
        poly('accent.shade', [522, 455], [548, 478], [776, 218], [742, 188]),
        poly('dark', [682, 160], [786, 250], [812, 220], [708, 130]),
        poly('dark', [470, 440], [532, 494], [552, 470], [490, 416]),
      ],
      [
        'dome',
        path('dome', 'M210 540Q216 280 500 262Q784 280 790 540Z'),
        path('dome.shade', 'M660 306Q786 374 790 540L690 540Q706 402 660 306Z'),
        path(
          'dome.light',
          'M260 500Q276 360 390 312Q408 312 400 330Q312 384 300 500Q280 520 260 500Z',
        ),
        path('dark', 'M500 540Q510 420 604 274Q654 284 696 312Q606 424 604 540Z'),
      ],
      [
        'building',
        rect('dome.shade', 190, 526, 620, 40, 10),
        rect('wall', 220, 566, 560, 280),
        path('wall.shade', 'M690 566L780 566L780 846L690 846Z'),
        [280, 380, 600].map((x) =>
          path(
            'dark',
            `M${x} 720L${x} 650Q${x} 620 ${x + 30} 620Q${x + 60} 620 ${x + 60} 650L${x + 60} 720Z`,
          ),
        ),
        [280, 380, 600].map((x) =>
          path(
            'glow',
            `M${x + 8} 712L${x + 8} 652Q${x + 8} 628 ${x + 30} 628Q${x + 52} 628 ${x + 52} 652L${x + 52} 712Z`,
          ),
        ),
        path('accent', 'M470 846L470 700Q470 650 520 650Q570 650 570 700L570 846Z'),
        circle('glow', 552, 760, 8),
        rect('wall.shade', 440, 828, 160, 22, 4),
      ],
      [
        'hill',
        path(
          'ground',
          'M30 900Q120 830 260 838L740 838Q880 830 970 900Q976 920 956 920L44 920Q24 920 30 900Z',
        ),
        path('ground.light', 'M120 862Q190 838 280 846Q210 850 160 876Q120 884 120 862Z'),
        puff(
          'ground.shade',
          [110, 868, 38],
          [160, 856, 46],
          [212, 872, 34],
          [820, 866, 40],
          [872, 872, 34],
        ),
      ],
    ],
  })
