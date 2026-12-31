// SPDX-License-Identifier: Apache-2.0
// The drawn subjects' food (docs/spec/svg-asset-library.md, 10, Own motions).
import { bone, circle, faint, line, motion, oval, path, rect, subject } from './lib.mjs'

const wisp = (x, y) =>
  faint(
    0.8,
    path(
      'steam',
      `M${x - 8} ${y}Q${x - 44} ${y - 60} ${x - 6} ${y - 110}Q${x + 26} ${y - 150} ${x - 6} ${y - 210}Q${x + 60} ${y - 160} ${x + 30} ${y - 100}Q${x - 2} ${y - 54} ${x + 12} ${y}Z`,
    ),
  )
/** steam rises, fades and starts again unseen: held at the ends, so no wisp jumps in view */
const steaming = {
  duration: 2400,
  loop: true,
  keys: [
    [30, 0, -10, 0.9, -40, 0.3],
    [0, 0.8, -30, 0.6, 26, 0],
    [-16, 0.9, -46, 0, 0, 0.8],
    [-40, 0.3, 30, 0, -16, 0.9],
    [-54, 0, 6, 0.7, -30, 0.6],
  ].map(([a, b, c, d, e, f], i) => ({
    time: i * 480,
    values: {
      'steam-1.y': a,
      'steam-1.opacity': b,
      'steam-2.y': c,
      'steam-2.opacity': d,
      'steam-3.y': e,
      'steam-3.opacity': f,
    },
    ease: 'inOut',
  })),
}
export const coffee = () =>
  subject({
    id: 'objects-coffee-cup-with-steam-flat-cut',
    name: 'Coffee cup with steam',
    tags: ['coffee', 'cup', 'cafe', 'breakfast', 'hot drink', 'steam'],
    category: 'objects',
    view: 'side',
    rig: 'parts',
    ground: null,
    size: { class: 'cup', height: 95 },
    W: 900,
    H: 1000,
    roles: { primary: 'teal', light: 'cream', coffee: 'cocoa', steam: 'sky', biscuit: 'bread' },
    bones: {
      saucer: bone(null, 440, 850),
      cup: bone('saucer', 430, 800, 'rotate -5..5 (rattle)'),
      biscuit: bone('saucer', 730, 770, 'rotate -6..6'),
      'steam-1': bone('cup', 330, 340, 'opacity 0..1 (rise)'),
      'steam-2': bone('cup', 430, 320, 'opacity 0..1 (rise)'),
      'steam-3': bone('cup', 530, 340, 'opacity 0..1 (rise)'),
    },
    motions: {
      steam: steaming,
      rattle: motion(260, { cup: [-1.2, 1.2], biscuit: [1.5, -1.5], 'cup.y': [0, -4] }),
      lift: motion(
        1800,
        { 'cup.y': [0, -90, -90, 0], cup: [0, -9, -9, 0], biscuit: [0, 0, 0, -3] },
        { ease: 'inOut' },
      ),
    },
    parts: [
      ['steam-1', wisp(330, 330)],
      ['steam-2', wisp(430, 300)],
      ['steam-3', wisp(530, 330)],
      [
        'saucer',
        path('light.shade', 'M80 790L800 790Q780 860 640 866L240 866Q100 860 80 790Z'),
        path(
          'light',
          'M60 776Q60 764 76 764L804 764Q820 764 820 776Q820 800 790 804L90 804Q60 800 60 776Z',
        ),
      ],
      [
        'cup',
        path(
          'primary.shade',
          'M660 462Q844 440 834 574Q820 696 612 702L624 664Q786 660 796 572Q796 480 666 500Z',
        ),
        path(
          'primary',
          'M176 380L684 380Q696 600 600 720Q560 772 500 772L360 772Q300 772 260 720Q164 600 176 380Z',
        ),
        path(
          'primary.shade',
          'M590 380L684 380Q696 600 600 720Q560 772 500 772L430 772Q570 690 590 380Z',
        ),
        oval('primary.light', 430, 382, 254, 46),
        oval('coffee', 430, 388, 226, 34),
        path(
          'coffee.light',
          'M330 396Q380 370 430 388Q490 372 540 394Q490 412 430 402Q370 414 330 396Z',
        ),
        path(
          'light',
          'M430 650Q330 590 340 530Q352 490 396 500Q420 506 430 530Q440 506 464 500Q508 490 520 530Q530 590 430 650Z',
        ),
      ],
      [
        'biscuit',
        path('biscuit', 'M664 766L700 690Q712 668 736 676L828 712Q848 722 838 744L824 772Z'),
        path('biscuit.shade', 'M664 766L672 750L832 754L824 772Z'),
        circle('coffee', 740, 710, 9),
        circle('coffee', 780, 734, 9),
        circle('coffee', 716, 738, 9),
      ],
    ],
  })

export const burger = () =>
  subject({
    id: 'objects-burger-stacking-up-flat-cut',
    name: 'Burger stacking up',
    tags: ['burger', 'fast food', 'lunch', 'cheese', 'restaurant', 'layers'],
    category: 'objects',
    view: 'side',
    rig: 'parts',
    ground: null,
    size: { class: 'food', height: 120 },
    W: 1000,
    H: 900,
    roles: {
      bun: 'bread',
      patty: 'cocoa',
      cheese: 'gold',
      salad: 'leaf',
      tomato: 'coral',
      light: 'cream',
    },
    bones: {
      'bun-bottom': bone(null, 500, 850),
      patty: bone('bun-bottom', 500, 690, 'translateY -60..0'),
      cheese: bone('bun-bottom', 500, 620, 'translateY -120..0'),
      tomato: bone('bun-bottom', 500, 560, 'translateY -180..0'),
      salad: bone('bun-bottom', 500, 510, 'translateY -240..0'),
      'bun-top': bone('bun-bottom', 500, 470, 'translateY -320..0 (lid)'),
    },
    motions: {
      stack: motion(
        2200,
        {
          'patty.y': [-600, 0, 0, 0, 0, 0, 0, 0],
          'cheese.y': [-700, -500, 0, 0, 0, 0, 0, 0],
          'tomato.y': [-800, -700, -460, 0, 0, 0, 0, 0],
          'salad.y': [-900, -800, -700, -420, 0, 0, 0, 0],
          'bun-top.y': [-1100, -1000, -900, -800, -500, 0, -22, 0],
          'patty.opacity': [0, 1, 1, 1, 1, 1, 1, 1],
          'cheese.opacity': [0, 0, 1, 1, 1, 1, 1, 1],
          'tomato.opacity': [0, 0, 0, 1, 1, 1, 1, 1],
          'salad.opacity': [0, 0, 0, 0, 1, 1, 1, 1],
          'bun-top.opacity': [0, 0, 0, 0, 0, 1, 1, 1],
        },
        { loop: false, ease: 'inOut' },
      ),
      open: motion(
        2800,
        {
          'patty.y': [0, -8, -8, 0],
          'cheese.y': [0, -24, -24, 0],
          'tomato.y': [0, -46, -46, 0],
          'salad.y': [0, -70, -70, 0],
          'bun-top.y': [0, -110, -110, 0],
          'bun-top': [0, -3, 3, 0],
        },
        { ease: 'inOut' },
      ),
      bounce: motion(700, {
        'bun-top.y': [0, -16],
        'salad.y': [0, -10],
        'tomato.y': [0, -7],
        'cheese.y': [0, -4],
        'bun-top': [-1, 1],
      }),
    },
    parts: [
      [
        'bun-bottom',
        path('bun', 'M108 730L892 730L892 780Q880 868 770 868L230 868Q120 868 108 780Z'),
        path('bun.shade', 'M110 794L890 794Q872 868 770 868L230 868Q128 868 110 794Z'),
      ],
      [
        'patty',
        rect('patty', 84, 634, 832, 108, 52),
        path('patty.shade', 'M86 694L914 694Q908 742 864 742L136 742Q92 742 86 694Z'),
        [200, 330, 470, 620, 760].map((x, i) => circle('patty.light', x, 660 + (i % 2) * 14, 9)),
      ],
      [
        'cheese',
        path(
          'cheese',
          'M110 604L890 604L880 636L740 646L640 724Q626 732 612 722L520 646L330 646L262 694Q250 700 238 692L170 644L118 636Z',
        ),
        path('cheese.shade', 'M520 646L740 646L640 724Q626 732 612 722Z'),
      ],
      [
        'tomato',
        rect('tomato', 128, 556, 356, 54, 24),
        rect('tomato', 512, 556, 356, 54, 24),
        rect('tomato.shade', 142, 586, 330, 24, 12),
        rect('tomato.shade', 526, 586, 330, 24, 12),
      ],
      [
        'salad',
        path(
          'salad',
          'M96 500L904 500Q952 520 930 556Q900 590 860 556Q820 596 770 560Q720 604 664 562Q610 606 552 562Q500 604 446 562Q390 604 336 562Q284 604 232 560Q180 594 142 556Q98 588 72 552Q52 518 96 500Z',
        ),
        path('salad.light', 'M96 500L904 500Q930 510 934 526L66 526Q72 508 96 500Z'),
      ],
      [
        'bun-top',
        path(
          'bun',
          'M92 470Q92 130 500 122Q908 130 908 470Q908 514 864 514L136 514Q92 514 92 470Z',
        ),
        path('bun.shade', 'M92 462Q500 500 908 462L908 470Q908 514 864 514L136 514Q92 514 92 470Z'),
        path(
          'bun.light',
          'M190 330Q230 210 370 178Q396 178 386 200Q280 240 236 344Q206 362 190 330Z',
        ),
        [
          [470, 210, -20],
          [600, 190, 16],
          [560, 290, -8],
          [700, 270, 28],
          [430, 316, 20],
          [670, 380, -14],
          [790, 370, 40],
          [320, 400, -30],
          [520, 400, 10],
        ].map(([x, y, a]) => {
          const r = (a * Math.PI) / 180
          const [c, s] = [Math.cos(r) * 20, Math.sin(r) * 20]
          return path(
            'light',
            `M${x - c} ${y - s}Q${x + s * 0.7} ${y - c * 0.7} ${x + c} ${y + s}Q${x - s * 0.7} ${y + c * 0.7} ${x - c} ${y - s}Z`,
          )
        }),
      ],
    ],
  })

export const ramen = () =>
  subject({
    id: 'objects-ramen-bowl-with-chopsticks-flat-cut',
    name: 'Ramen bowl with chopsticks',
    tags: ['ramen', 'noodles', 'soup', 'japanese food', 'chopsticks', 'dinner'],
    category: 'objects',
    view: 'side',
    rig: 'parts',
    ground: null,
    size: { class: 'food', height: 280 },
    W: 1000,
    H: 960,
    roles: {
      bowl: 'coral',
      noodle: 'gold',
      light: 'cream',
      dark: 'ink',
      green: 'leaf',
      stick: 'wood',
    },
    bones: {
      bowl: bone(null, 500, 900),
      chopsticks: bone('bowl', 760, 130, 'translateY -60..30 (lift noodles)'),
      noodles: bone('chopsticks', 420, 280, 'rotate -3..3 (swing)'),
      egg: bone('bowl', 700, 470, 'translateY -6..6 (float)'),
      greens: bone('bowl', 240, 480, 'rotate -8..8'),
    },
    motions: {
      lift: motion(2600, {
        'chopsticks.y': [36, -10, -40, -10],
        noodles: [-1, 2, -2, 1],
        'egg.y': [0, 4, 0, -4],
        greens: [0, 3, 0, -3],
      }),
      stir: motion(1800, {
        'chopsticks.x': [-26, 0, 26, 0],
        'chopsticks.y': [20, 28, 20, 12],
        noodles: [4, 0, -4, 0],
        egg: [-5, 0, 5, 0],
        'egg.x': [-8, 0, 8, 0],
        greens: [-6, 0, 6, 0],
      }),
    },
    parts: [
      [
        'greens',
        path('green', 'M150 500Q110 400 170 320Q236 380 236 500Z'),
        path('green.shade', 'M220 500Q220 380 300 330Q344 410 300 500Z'),
        line('green.light', 6, 'M176 372Q186 430 190 490M286 380Q262 430 256 490'),
      ],
      [
        'noodles',
        [320, 356, 392, 428, 464].map((x, i) =>
          line(
            i % 2 ? 'noodle.shade' : 'noodle',
            14,
            `M${x} 262Q${x - 22} 340 ${x + 6} 410Q${x + 26} 470 ${x + 4} 540`,
            'noodle',
          ),
        ),
      ],
      [
        'chopsticks',
        path(
          'noodle',
          'M298 282Q296 220 392 216Q490 220 486 282Q480 300 462 290Q392 262 322 290Q302 300 298 282Z',
        ),
        path('stick', 'M286 268L952 74L960 98L292 286Z'),
        path('stick.shade', 'M284 300L964 164L970 188L288 318Z'),
        path('dark', 'M820 112L952 74L960 98L826 136Z'),
        path('dark', 'M830 190L964 164L970 188L834 214Z'),
      ],
      [
        'egg',
        oval('light', 700, 466, 116, 76),
        oval('noodle', 706, 462, 60, 40),
        oval('noodle.light', 694, 452, 26, 14),
      ],
      [
        'bowl',
        path('light.shade', 'M340 836L660 836L640 900Q638 910 626 910L374 910Q362 910 360 900Z'),
        path(
          'bowl',
          'M60 510L940 510Q940 720 780 812Q720 850 640 850L360 850Q280 850 220 812Q60 720 60 510Z',
        ),
        path(
          'bowl.shade',
          'M780 510L940 510Q940 720 780 812Q720 850 640 850L540 850Q760 760 780 510Z',
        ),
        path(
          'light',
          'M40 482Q40 470 54 470L946 470Q960 470 960 482L960 514Q960 526 946 526L54 526Q40 526 40 514Z',
        ),
        path('dark', 'M66 566L934 566Q930 590 924 610L76 610Q70 590 66 566Z'),
        [140, 260, 380, 500, 620, 740, 860].map((x) => circle('light', x, 588, 10)),
      ],
    ],
  })

export const cupcake = () =>
  subject({
    id: 'objects-birthday-cupcake-with-a-candle-flat-cut',
    name: 'Birthday cupcake with a candle',
    tags: ['cupcake', 'birthday', 'candle', 'party', 'cake', 'celebrate'],
    category: 'objects',
    view: 'front',
    rig: 'parts',
    ground: null,
    size: { class: 'food', height: 130 },
    W: 760,
    H: 1000,
    roles: {
      icing: 'pink',
      case: 'teal',
      cake: 'bread',
      flame: 'gold',
      light: 'cream',
      cherry: 'coral',
    },
    bones: {
      cupcake: bone(null, 380, 950, 'rotate -5..5 (wobble)'),
      icing: bone('cupcake', 380, 640, 'scaleY 0.9..1.05 (squash)'),
      candle: bone('icing', 380, 330, 'rotate -4..4'),
      flame: bone('candle', 380, 168, 'scaleY 0..1.2 (flicker)'),
    },
    motions: {
      flicker: motion(700, {
        'flame.scaleY': [1, 1.14, 0.92, 1.08],
        'flame.scaleX': [1, 0.92, 1.06, 0.96],
        flame: [-3, 4, -2, 3],
      }),
      wobble: motion(900, {
        cupcake: [-3, 0, 3, 0],
        'icing.scaleY': [1, 0.98, 1, 0.98],
        candle: [3, 0, -3, 0],
        flame: [6, 0, -6, 0],
      }),
      'blow-out': {
        duration: 1600,
        loop: false,
        keys: [
          {
            time: 0,
            values: { 'flame.scaleY': 1, 'flame.scaleX': 1, 'flame.opacity': 1 },
            ease: 'inOut',
          },
          {
            time: 700,
            values: { flame: 34, 'flame.scaleY': 0.9, 'flame.scaleX': 0.8, 'flame.opacity': 1 },
            ease: 'inOut',
          },
          {
            time: 1000,
            values: { flame: 44, 'flame.scaleY': 0.4, 'flame.scaleX': 0.6, 'flame.opacity': 0 },
            ease: 'inOut',
          },
          {
            time: 1600,
            values: { flame: 44, 'flame.scaleY': 0.4, 'flame.scaleX': 0.6, 'flame.opacity': 0 },
          },
        ],
      },
    },
    parts: [
      [
        'flame',
        path('flame', 'M380 30Q438 104 424 146Q412 178 380 178Q348 178 336 146Q330 108 380 30Z'),
        path(
          'flame.light',
          'M380 92Q408 130 400 152Q394 168 380 168Q366 168 360 152Q354 130 380 92Z',
        ),
      ],
      [
        'candle',
        line('case.shade', 6, 'M380 196L380 166'),
        rect('light', 354, 190, 52, 180, 8),
        path('cherry', 'M354 238L406 206L406 236L354 268Z'),
        path('cherry', 'M354 306L406 274L406 304L354 336Z'),
      ],
      [
        'cupcake',
        path('cake', 'M128 610L632 610L618 690L142 690Z'),
        path('case', 'M130 660L630 660L570 938Q566 956 548 956L212 956Q194 956 190 938Z'),
        [
          [206, 246, 240, 268],
          [290, 330, 310, 338],
          [374, 414, 372, 402],
          [458, 498, 434, 466],
          [542, 582, 496, 528],
        ].map(([a, b, c, d]) => path('case.shade', `M${a} 660L${b} 660L${d} 956L${c} 956Z`)),
      ],
      [
        'icing',
        path(
          'icing.shade',
          'M120 640Q70 600 110 540Q150 500 210 506L556 506Q620 500 652 544Q690 604 636 640Q596 676 556 640Q514 684 468 644Q424 686 380 644Q336 686 292 644Q246 684 204 640Q160 676 120 640Z',
        ),
        path(
          'icing',
          'M112 590Q80 530 140 494Q170 478 200 482L560 482Q600 478 626 498Q676 536 644 592Q600 634 552 596Q510 636 466 600Q424 640 380 600Q336 640 294 600Q250 636 208 596Q160 632 112 590Z',
        ),
        path(
          'icing.shade',
          'M196 500Q150 440 214 402Q300 380 380 384Q460 380 546 402Q610 440 564 500Q470 540 380 536Q290 540 196 500Z',
        ),
        path(
          'icing',
          'M206 478Q168 428 226 396Q300 372 380 376Q460 372 534 396Q592 428 554 478Q470 512 380 508Q290 512 206 478Z',
        ),
        path(
          'icing.shade',
          'M270 400Q240 350 300 324Q380 306 460 324Q520 350 490 400Q440 426 380 424Q320 426 270 400Z',
        ),
        path(
          'icing',
          'M278 382Q254 340 310 318Q380 302 450 318Q506 340 482 382Q440 404 380 402Q320 404 278 382Z',
        ),
        [
          [190, 556, 24],
          [300, 548, -30],
          [420, 566, 50],
          [560, 548, -16],
          [270, 446, 60],
          [390, 452, -10],
          [500, 440, 34],
          [336, 356, -40],
          [438, 360, 20],
        ].map(([x, y, a], i) => {
          const r = (a * Math.PI) / 180
          const [c, s] = [Math.cos(r) * 13, Math.sin(r) * 13]
          return line(['cherry', 'light', 'case'][i % 3], 8, `M${x - c} ${y - s}L${x + c} ${y + s}`)
        }),
      ],
    ],
  })
