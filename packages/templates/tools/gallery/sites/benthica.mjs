// SPDX-License-Identifier: MIT
// TheGallery/benthica: native, responsive chapters and motion; pictures are build-time stills.
import { animate, picture, walk } from '../kit.mjs'
import { line, shape, text } from './_g4.mjs'
import { applyReplacements } from '../core.mjs'
import { inlineAssetsForRender, withRenderPage } from '../../lib/browser.mjs'

const ICE = '#9fc3cf'
const BRIGHT = '#e6f1f4'
const BIO = '#64f0d2'
const MONO = 'IBM Plex Mono'
const p = (t, r = 64, b = 150, l = 230.4) => ({ t, r, b, l })
const stack = (padding, gap = 0, direction = 'column') => ({
  direction,
  gap,
  padding,
  align: 'start',
  justify: 'start',
})
const base = (id, width = 1440, height = 900) => ({
  id,
  type: 'group',
  x: 0,
  y: 0,
  width,
  height,
  rotation: 0,
  opacity: 1,
  children: [],
})
const fill = { width: 'fill', height: 'hug' }
const absolute = {
  width: 'fixed',
  height: 'fixed',
  absolute: true,
  constraints: { h: 'left-right', v: 'top-bottom' },
}
const txt = (id, value, width, size, role = 'body', extra = {}) =>
  text(id, { x: 0, y: 0, width, height: size * 1.3 }, value, {
    fontFamily:
      role === 'body' || role === 'title' || role === 'heading' || role === 'brand'
        ? 'Archivo'
        : MONO,
    fontSize: size,
    fontWeight: 400,
    color: ICE,
    role,
    lineHeight: 1.3,
    layout: { width: 'fixed', height: 'hug' },
    ...extra,
  })
const ground = (id, color, height = 900) =>
  shape(id, { x: 0, y: 0, width: 1440, height }, { fill: color, deco: 'ground', layout: absolute })
const reveal = (el, order, delay = 0) =>
  animate(el, 'rise', { duration: 900, delay, order, easing: 'reveal', params: { distance: 26 } })
const pagePadding = (g, top, bottom = 150) => {
  g.autoLayout = stack(p(top, 64, bottom))
  g.layout = fill
  g.responsive = {
    tablet: { autoLayout: { padding: p(top, 32, bottom, 92) } },
    phone: { autoLayout: { padding: p(Math.min(top, 180), 18.4, Math.min(bottom, 110), 18.4) } },
  }
  return g
}
const scenes = {
  5: 'siphonophore',
  6: 'scattering',
  7: 'lanternfish',
  9: 'anglerfish',
  11: 'dumbo',
  16: 'floor',
  17: 'floor',
}
const zones = [
  ['epipelagic', 'EPIPELAGIC', 'THE SUNLIT ZONE · 0 – 200 M', '#c4dee6', '#0b5267'],
  ['mesopelagic', 'MESOPELAGIC', 'THE TWILIGHT ZONE · 200 – 1,000 M', ICE, '#082c48'],
  ['bathypelagic', 'BATHYPELAGIC', 'THE MIDNIGHT ZONE · 1,000 – 4,000 M', '#7fa3b0', '#02060d'],
  ['abyssopelagic', 'ABYSSOPELAGIC', 'THE ABYSS · 4,000 – 6,000 M', '#6e92a0', '#000103'],
  ['hadal-zone', 'HADAL', 'THE TRENCH · 6,000 – 10,911 M', '#61828f', '#000000'],
]

const LOGS = [
  {
    n: 1,
    depth: 0,
    met: 0,
    stamp: 'T+00:00 · 0 M',
    chip: null,
    body: 'Hatch sealed at 06:12. Iversen floods the ballast tanks and the sea closes over the viewport in one green heave. The swell still owns us; VELA rolls like a bottle. Eleven kilometers below, where we are going, the water has not felt weather since the Pleistocene.',
  },
  {
    n: 2,
    depth: 40,
    met: 2,
    stamp: 'T+00:02 · 40 M',
    chip: null,
    body: 'The rolling stops all at once, like a hand laid flat on the hull. First silence of the dive. Iversen trims us to forty-four meters a minute and takes his hands off the sticks. From here down, gravity is the pilot.',
  },
  {
    n: 3,
    depth: 150,
    met: 9,
    stamp: 'T+00:09 · 150 M',
    chip: null,
    body: 'Red went first, then orange, then the idea of yellow. I press my thumb to the viewport and it comes back grey. We are leaving the last photosynthesis behind — everything below this line borrows its living from the thin rain of what dies above.',
  },
  {
    n: 4,
    depth: 340,
    met: 16,
    stamp: 'T+00:16 · 340 M',
    chip: null,
    body: 'Cabin at sixteen degrees and falling. Condensation gathers on the steel above my head and drips on a schedule, every forty seconds. Iversen switches us to red light to keep our eyes dark-adapted. Outside: a blue so deep it is almost a sound.',
  },
  {
    n: 5,
    depth: 612,
    met: 24,
    stamp: 'T+00:24 · 612 M',
    chip: 'CONTACT',
    body: 'It crosses the viewport for a full minute before I understand it is one animal. Siphonophore — a colony longer than VELA, forty meters of transparent bells towing one another through the dark. When our wake touches it, light runs the whole chain, stem to stern, blue-green, a fuse that never reaches anything. Iversen kills the thrusters. Neither of us breathes.',
  },
  {
    n: 6,
    depth: 800,
    met: 31,
    stamp: 'T+00:31 · 800 M',
    chip: null,
    body: 'The oxygen minimum. Life here idles — hatchetfish holding still as coins, jellies pulsing at half speed. On sonar, the deep scattering layer reads as a false seafloor: ten billion small bodies beginning their nightly commute toward the surface as we fall through them. The largest migration on Earth, done daily, in the dark.',
  },
  {
    n: 7,
    depth: 1210,
    met: 44,
    stamp: 'T+00:44 · 1,210 M',
    chip: 'CONTACT',
    body: 'A school of lanternfish finds us — or finds our glow. Dozens, each the length of a finger, hulls stitched with photophores blinking codes I cannot read and their predators cannot resist. For three minutes they school at the glass, rewriting their constellations. Then every light goes out at once, and they are gone.',
  },
  {
    n: 8,
    depth: 1900,
    met: 65,
    stamp: 'T+01:05 · 1,900 M',
    chip: null,
    body: 'One hundred ninety atmospheres. The hull ticks as it cools — titanium settling its accounts. Iversen pours tea from the thermos with the unhurried precision of a man doing something ordinary at nineteen hundred meters. Half the water column is still below us.',
  },
  {
    n: 9,
    depth: 2507,
    met: 82,
    stamp: 'T+01:22 · 2,507 M',
    chip: 'CONTACT',
    body: 'A light where no light should be, forty meters off the port quarter, swinging in small patient arcs. Anglerfish — female; the males carry no lantern. We go dark and drift. When she turns, the lure throws its glow across a jaw built like a sprung trap, teeth the shape of commitment. She is fishing. Everything down here is fishing. She does not rate us worth the wattage.',
  },
  {
    n: 10,
    depth: 3300,
    met: 107,
    stamp: 'T+01:47 · 3,300 M',
    chip: null,
    body: "The snow is heavier now, streaming up past the viewport — we fall faster than it does. Every flake is a ledger line from the sunlit world: diatom glass, fish scale, somebody's lost summer. It settles on the floor at a centimeter per thousand years. We will be landing on a million years of patience.",
  },
  {
    n: 11,
    depth: 4050,
    met: 130,
    stamp: 'T+02:10 · 4,050 M',
    chip: 'CONTACT',
    body: "Something pale wheels through the port floodlight: a dumbo octopus, ear-fins rowing, arms gathered under the web like a held skirt. It circles once, unhurried — a resident of a country that has never had weather, checking the strangers' papers — then banks away into the black and is a rumor again.",
  },
  {
    n: 12,
    depth: 5200,
    met: 151,
    stamp: 'T+02:31 · 5,200 M',
    chip: null,
    body: 'Nothing for an hour, and I have stopped waiting for something. The cabin is down to eleven degrees; the tea is long gone. Iversen hums two notes and stops. We are the only warm thing for a hundred kilometers in any direction.',
  },
  {
    n: 13,
    depth: 7400,
    met: 184,
    stamp: 'T+03:04 · 7,400 M',
    chip: null,
    body: 'Seven hundred thirty-six atmospheres. Once — only once — the hull speaks: a single low note, like a struck bell heard through the floor. We both watch the pressure display say nothing at all for ten long seconds. Titanium is allowed one word per dive, Iversen says. That was it.',
  },
  {
    n: 14,
    depth: 9100,
    met: 219,
    stamp: 'T+03:39 · 9,100 M',
    chip: null,
    body: 'The sonar has stopped finding the bottom below us and started finding walls beside us. We are inside the trench now, descending a corridor. Somewhere overhead, our entire sunlit species is asleep on a film of warm water thinner than this trench is deep.',
  },
  {
    n: 15,
    depth: 10300,
    met: 242,
    stamp: 'T+04:02 · 10,300 M',
    chip: null,
    body: 'Iversen wakes the thrusters and begins to brake. Down-sonar returns firm and flat: floor at six hundred meters. Four hundred. Two-fifty. My handwriting has become very careful.',
  },
  {
    n: 16,
    depth: 10911,
    met: 258,
    stamp: 'T+04:18 · 10,911 M',
    chip: 'BOTTOM',
    body: 'Floodlights on. The floor of the Cassiel Deep develops out of the black like a photograph: pale ochre sediment, perfectly still, printed with ripples by a current too patient to see. Within a minute the amphipods find us — pale, thumb-sized, swarming the beams like winter moths. VELA settles onto her skids with a sound like a held breath let go. One thousand eighty-five atmospheres hold the hull like a hand. The lights make a room of the floor of the world — the first room there has ever been here.',
  },
  {
    n: 17,
    depth: 10911,
    met: 269,
    stamp: 'T+04:29 · 10,911 M',
    chip: null,
    body: 'We stay eleven minutes. We take two sediment cores, one amphipod, three hundred photographs, and less water than a swimmer swallows. Then the weights drop away, the floor lets go of the light, and VELA rises like a slow bubble toward a surface no instrument aboard can see. Above us: eleven kilometers, and morning. The log ends where the light begins.',
  },
]

function waterColor(depth) {
  const ramp = [
    [0, 15, 126, 138],
    [60, 13, 105, 122],
    [150, 11, 75, 98],
    [250, 10, 59, 92],
    [420, 8, 44, 72],
    [650, 6, 32, 55],
    [900, 5, 23, 41],
    [1200, 4, 15, 29],
    [1600, 3, 10, 20],
    [2100, 2, 6, 13],
    [2800, 1, 4, 9],
    [3600, 1, 2, 5],
    [4800, 0, 1, 3],
    [6200, 0, 0, 1],
    [8000, 0, 0, 0],
  ]
  const next = ramp.findIndex(([d]) => d >= depth)
  const a = ramp[Math.max(0, next - 1)]
  const b = next < 0 ? ramp.at(-1) : ramp[next]
  const mix = next < 0 ? 1 : Math.max(0, (depth - a[0]) / (b[0] - a[0] || 1))
  return (
    '#' +
    a
      .slice(1)
      .map((c, i) =>
        Math.round(c + (b[i + 1] - c) * mix)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  )
}
function chapterNav(active) {
  const g = base('chapter-nav', 900, 44)
  g.role = 'nav'
  g.autoLayout = stack(p(0, 0, 0, 0), 28, 'row')
  g.autoLayout.wrap = true
  g.layout = fill
  for (const [id, label] of [
    ['home', 'SURFACE'],
    ['twilight', 'TWILIGHT'],
    ['midnight', 'MIDNIGHT'],
    ['hadal', 'HADAL'],
  ]) {
    g.children.push(
      txt(`nav-${id}`, label, 120, 11.5, 'nav', {
        link: { page: id },
        navState: { style: 'color', color: BIO, ...(id === active ? { active: true } : {}) },
        letterSpacing: 0.2,
        lineHeight: 2.5,
        color: BRIGHT,
      }),
    )
  }
  return g
}
function header() {
  const g = base('hud-top', 1440, 50)
  g.role = 'section'
  g.autoLayout = {
    ...stack(p(14, 26, 8, 26), 16, 'row'),
    justify: 'space-between',
    align: 'center',
  }
  g.layout = { ...absolute, pin: 'stay', constraints: { h: 'left-right', v: 'top' } }
  g.responsive = { phone: { height: 44, autoLayout: { padding: p(0, 18.4, 0, 18.4), gap: 10 } } }
  g.children = [
    ground(
      'hud-top-ground',
      {
        type: 'linear',
        angle: 180,
        stops: [
          { offset: 0, color: 'rgba(0, 2, 5, 0.55)' },
          { offset: 1, color: 'rgba(0, 2, 5, 0)' },
        ],
      },
      50,
    ),
    txt('hud-brand', 'BENTHICA', 188, 16.32, 'brand', {
      fontWeight: 800,
      fontStretch: 125,
      letterSpacing: 0.34,
      color: BRIGHT,
      link: { page: 'home' },
      responsive: { phone: { fontSize: 14.08, width: 144 } },
    }),
    txt('hud-mission', 'DSV VELA · DIVE 47 · CASSIEL DEEP', 380, 10.56, 'label', {
      letterSpacing: 0.22,
      align: 'center',
      responsive: { tablet: { hidden: true } },
    }),
    txt('hud-link', '● LINK — R/V ALDEBARAN', 208, 10.56, 'label', {
      letterSpacing: 0.18,
      align: 'right',
      responsive: { phone: { fontSize: 9.28, width: 178 } },
    }),
  ]
  animate(g, 'fade', { duration: 600, order: 0 })
  return g
}
function telemetry(from, to, tempFrom, tempTo, metFrom, metTo) {
  const digits = to.toLocaleString('en-US', { minimumFractionDigits: 1 }).length
  const panelWidth = 225.3 + Math.max(0, digits - 6.4) * 17.76
  const phoneWidth = 188.2 + Math.max(0, digits - 6.4) * 12.96
  const g = base('hud-instruments', panelWidth, 147.5)
  Object.assign(g, {
    x: 1414.4 - panelWidth,
    y: 70.4,
    role: 'collection',
    layout: { ...absolute, pin: 'stay', constraints: { h: 'right', v: 'top' } },
  })
  g.autoLayout = { ...stack(p(18.9, 18, 17.3, 19.2), 4.48), align: 'stretch' }
  g.responsive = {
    phone: {
      x: 1421.6 - phoneWidth,
      y: 54.4,
      width: phoneWidth,
      height: 112.6,
      autoLayout: { padding: p(13.3, 14.8, 11.7, 16), gap: 2.88 },
    },
  }
  const bg = shape(
    'hud-instruments-ground',
    { x: 0, y: 0, width: panelWidth, height: 147.5 },
    {
      fill: 'rgba(0, 3, 7, 0.42)',
      deco: 'ground',
      layout: absolute,
      responsive: { phone: { hidden: true } },
    },
  )
  const spine = shape(
    'hud-spine',
    { x: panelWidth - 2, y: 0, width: 2, height: 147.5 },
    {
      fill: '#9fc3cf',
      responsive: { phone: { height: 112.6 } },
      opacity: 0.35,
      deco: 'divider',
      layout: { ...absolute, constraints: { h: 'right', v: 'top' } },
    },
  )
  const progress = shape(
    'hud-progress',
    { x: panelWidth - 2, y: 0, width: 2, height: (147.5 * to) / 10911 },
    {
      path: 'M50 0 L50 100',
      stroke: BRIGHT,
      strokeWidth: 2,
      fill: 'transparent',
      deco: 'accent',
      layout: { ...absolute, constraints: { h: 'right', v: 'top' } },
      responsive: { phone: { height: (112.6 * to) / 10911 } },
    },
  )
  animate(progress, 'scroll-scrub', {
    trigger: 'scroll',
    params: { of: 'draw-on', 'of.fill': 0, over: 'page' },
    easing: 'linear',
  })
  g.children = [
    bg,
    {
      ...bg,
      height: 112.6,
      layout: { ...absolute, constraints: { h: 'left-right', v: 'top' } },
      id: 'hud-instruments-ground-phone',
      fill: 'rgba(0, 3, 7, 0.6)',
      hidden: true,
      responsive: { phone: { hidden: false } },
    },
    spine,
    progress,
  ]
  for (const [key, label, value, start, unit, size] of [
    ['depth', 'DEPTH', to.toLocaleString('en-US', { minimumFractionDigits: 1 }), from, 'M', 29.6],
    [
      'pressure',
      'PRESS',
      (1 + to / 10.06).toLocaleString('en-US', {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      }),
      1 + from / 10.06,
      'ATM',
      15.2,
    ],
    ['temperature', 'TEMP', `+${tempTo.toFixed(1)}`, tempFrom, '°C', 15.2],
    ['elapsed', 'M.E.T.', `T+${metTo}:00`, metFrom, '', 15.2],
  ]) {
    const row = base(`hud-${key}-row`, 193, size * 1.3)
    row.autoLayout = { ...stack(p(0, 0, 0, 0), 7, 'row'), align: 'end', justify: 'end' }
    row.responsive = { phone: { autoLayout: { gap: 5 } } }
    row.layout = fill
    const number = txt(
      `hud-${key}`,
      value,
      key === 'depth' ? Math.max(6.4, digits) * 17.76 : key === 'elapsed' ? 113 : 62,
      size,
      'stat',
      {
        align: 'right',
        wrap: false,
        color: BRIGHT,
        fontWeight: key === 'depth' ? 600 : 500,
        layout: { width: 'fixed', height: 'hug' },
        responsive: {
          tablet: { fontSize: size },
          phone: {
            fontSize: key === 'depth' ? 21.6 : 12.8,
            width: key === 'depth' ? Math.max(6.4, digits) * 12.96 : key === 'elapsed' ? 94 : 52,
          },
        },
      },
    )
    // Page-wise interpolation is our shared scroll-value effect, without a pin spacer.
    animate(number, 'scroll-value', { trigger: 'scroll', params: { from: start, over: 'page' } })
    row.children = [
      txt(`hud-${key}-label`, label, 38, 9.6, 'stat-label', {
        align: 'right',
        wrap: false,
        letterSpacing: 0.24,
        opacity: key === 'depth' ? 1 : 0.66,
        responsive: { phone: { width: 38 } },
      }),
      number,
    ]
    if (unit)
      row.children.push(
        txt(`hud-${key}-unit`, unit, 15, 9.6, 'label', {
          letterSpacing: 0.14,
          wrap: false,
          opacity: 0.66,
          responsive: { phone: { width: 15 } },
        }),
      )
    g.children.push(row)
  }
  return g
}
function depthTape(from, to) {
  const g = base('depth-tape', 76, 900)
  g.role = 'chart'
  g.layout = { ...absolute, pin: 'stay', constraints: { h: 'left', v: 'top-bottom' } }
  g.responsive = { phone: { hidden: true } }
  const low = Math.max(0, Math.floor((from - 500) / 10) * 10)
  const high = Math.min(10910, to + 500)
  const track = base('tape-track', 76, (high - low) * 1.15 + 20)
  track.y = 450 + (low - to) * 1.15
  track.layout = { ...absolute, constraints: { h: 'left', v: 'center' } }
  // Stored geometry is the final chapter reference; normal desktop motion starts at from.
  const y = (m) => (m - low) * 1.15
  track.children.push(
    shape(
      'tape-baseline',
      { x: 62, y: y(low), width: 1, height: y(high) - y(low) },
      { fill: ICE, opacity: 0.34, deco: 'divider' },
    ),
  )
  const ticks = { major: [], mid: [], minor: [] }
  for (let m = low; m <= high; m += 10) {
    const major = m % 100 === 0
    const mid = m % 50 === 0
    const w = major ? 18 : mid ? 12 : 7
    const yy = Math.round((y(m) * 100000) / track.height) / 1000
    ticks[major ? 'major' : mid ? 'mid' : 'minor'].push(
      `M${((62 - w) * 100) / 76} ${yy} L${(62 * 100) / 76} ${yy}`,
    )
    if (major)
      track.children.push(
        txt(`tape-label-${m}`, String(m), 40, 9, 'label', {
          x: 0,
          y: y(m) - 5.85,
          align: 'right',
          opacity: 0.66,
        }),
      )
  }
  for (const [kind, paths] of Object.entries(ticks))
    track.children.unshift(
      shape(
        `tape-${kind}-ticks`,
        { x: 0, y: 0, width: 76, height: track.height },
        {
          path: paths.join(' '),
          fill: 'transparent',
          stroke: ICE,
          strokeWidth: kind === 'major' ? 1.4 : 1,
          opacity: kind === 'major' ? 0.72 : kind === 'mid' ? 0.5 : 0.3,
          deco: 'drawing',
        },
      ),
    )
  for (const m of [200, 1000, 4000, 6000])
    if (m >= low && m <= high)
      track.children.push(
        shape(
          `tape-zone-${m}`,
          { x: 38, y: y(m), width: 24, height: 1.6 },
          { fill: BIO, opacity: 0.75, deco: 'divider' },
        ),
      )
  for (const m of [612, 1210, 2507, 4050])
    if (m >= low && m <= high)
      track.children.push(
        shape(
          `tape-contact-${m}`,
          { x: 58.6, y: y(m) - 4.4, width: 6.8, height: 8.8 },
          { path: 'M0 50 L50 0 L100 50 L50 100 Z', fill: BIO, opacity: 0.8, deco: 'drawing' },
        ),
      )
  if (to === 10911) {
    track.children.push(
      shape(
        'tape-floor',
        { x: 36, y: y(10911), width: 26, height: 2 },
        { fill: '#ffe9c4', opacity: 0.8, deco: 'divider' },
      ),
    )
    for (let i = 0; i < 6; i++)
      track.children.push(
        line(
          `tape-floor-hatch-${i}`,
          38 + i * 4,
          y(10911) + 3,
          34 + i * 4,
          y(10911) + 9,
          '#ffe9c4',
          1,
          { opacity: 0.4, deco: 'drawing' },
        ),
      )
  }
  animate(track, 'scroll-scrub', {
    trigger: 'scroll',
    params: { of: 'path', over: 'page' },
    easing: 'linear',
  })
  track.animation.path = `M0 ${(to - from) * 1.15} L0 0`
  const index = base('tape-index', 76, 10)
  index.y = 445
  index.layout = { ...absolute, constraints: { h: 'left', v: 'center' } }
  index.children = [
    shape(
      'tape-index-arrow',
      { x: 66, y: 0, width: 8, height: 10 },
      { path: 'M0 0 L100 50 L0 100 Z', fill: BRIGHT, opacity: 0.95, deco: 'drawing' },
    ),
    shape(
      'tape-index-line',
      { x: 32, y: 5, width: 34, height: 1.2 },
      { fill: BRIGHT, opacity: 0.7, deco: 'divider' },
    ),
  ]
  g.children = [track, index]
  return g
}
function sonar(id, label) {
  const g = base(`sonar-${id}`, 1440, 240)
  g.x = 0
  g.y = 70
  g.layout = { ...absolute, constraints: { h: 'left-right', v: 'top' } }
  g.responsive = { phone: { y: 228 } }
  g.children = [
    txt(`sonar-${id}-label`, label, 1440, 11.52, 'label', {
      y: 110,
      align: 'center',
      color: BIO,
      letterSpacing: 0.24,
      layout: { ...absolute, constraints: { h: 'left-right', v: 'top' } },
      responsive: { phone: { fontSize: 9.92, y: 0 } },
    }),
  ]
  animate(g, 'ripple-ring', {
    duration: 1800,
    order: 10,
    params: { rings: 3, gap: 160, radius: 5280, line: 1, color: BIO },
  })
  return g
}
function hero() {
  const g = pagePadding(base('surface'), 282.1, 126)
  g.role = 'section'
  g.layout = { ...g.layout, height: 'fixed' }
  g.autoLayout.justify = 'end'
  g.autoLayout.padding = p(0, 64, 141.75)
  g.autoLayout.gap = 28.8
  g.responsive.tablet.autoLayout.padding = p(0, 32, 126, 92)
  g.responsive.phone.autoLayout.padding = p(0, 18.4, 185.7, 18.4)
  g.responsive.phone.height = 844
  g.responsive.phone.autoLayout.gap = 25.6
  const sea = picture(
    'benthica-surface.webp',
    { id: 'surface-sea', x: 0, y: 0, width: 1440, height: 900 },
    { role: undefined, layout: absolute, deco: 'ground' },
  )
  animate(sea, 'scroll-fade', {
    trigger: 'scroll',
    params: { opacity: 0.1, scale: 1, y: 0, over: 1.2 },
  })
  const title = txt('surface-title', 'BENTHICA', 1000, 136.8, 'title', {
    layout: { width: 'fixed', height: 'hug', margin: p(0, 0, 0, -6.56) },
    fontWeight: 800,
    fontStretch: 125,
    lineHeight: 0.95,
    letterSpacing: 0.045,
    color: '#f2fbfb',
    responsive: { tablet: { fontSize: 72.96 }, phone: { fontSize: 48.36 } },
  })
  const intro = txt(
    'surface-intro',
    'The complete descent log of research submersible VELA — Dive 47, surface to the floor of the Cassiel Deep. 10,911 meters. Two crew. One viewport. Past a thousand meters, every light is made by something alive.',
    554,
    17.92,
    'body',
    {
      fontWeight: 420,
      lineHeight: 1.66,
      color: '#eaf6f6',
      responsive: { tablet: { fontSize: 16.32, width: 505 }, phone: { fontSize: 16.32 } },
    },
  )
  const button = base('begin-descent', 193, 37.2)
  button.autoLayout = stack(p(11.25, 20.25, 11.25, 20.25))
  button.responsive = { phone: { autoLayout: { padding: p(0, 18, 0, 18) } } }
  button.layout = { width: 'hug', height: 'hug', margin: p(18, 0, 0, 0) }
  button.children = [
    shape(
      'begin-ground',
      { x: 0, y: 0, width: 193, height: 37.2 },
      {
        fill: 'transparent',
        stroke: 'rgba(230, 241, 244, 0.4)',
        strokeWidth: 1,
        deco: 'ground',
        layout: absolute,
      },
    ),
    txt('begin-label', 'BEGIN DESCENT ▾', 160, 11.84, 'cta', {
      color: BRIGHT,
      letterSpacing: 0.28,
      link: { page: 'home', element: 'epipelagic' },
      responsive: { phone: { fontSize: 11.84 } },
    }),
  ]
  animate(button, 'hover-fill', {
    trigger: 'hover',
    duration: 350,
    params: { color: '#9fc3cf', opacity: 0.1 },
  })
  const phoneSea = picture(
    'benthica-surface-phone.webp',
    { id: 'surface-sea-phone', x: 0, y: 0, width: 1440, height: 900 },
    {
      role: undefined,
      deco: 'ground',
      layout: absolute,
      hidden: true,
      responsive: { phone: { hidden: false } },
    },
  )
  sea.responsive = { tablet: { hidden: true } }
  const tabletSea = picture(
    'benthica-surface-tablet.webp',
    { id: 'surface-sea-tablet', x: 0, y: 0, width: 1440, height: 900 },
    {
      role: undefined,
      deco: 'ground',
      layout: absolute,
      hidden: true,
      responsive: { tablet: { hidden: false }, phone: { hidden: true } },
    },
  )
  intro.paragraphs = [
    {
      runs: [
        { text: intro.text.split('VELA')[0] },
        { text: 'VELA', fontWeight: 640, fontStretch: 118 },
        { text: intro.text.split('VELA')[1] },
      ],
    },
  ]
  g.children = [
    sea,
    phoneSea,
    tabletSea,
    txt(
      'surface-eyebrow',
      'HALEWOOD OCEANOGRAPHIC · BENTHICA PROGRAM · ARCHIVE COPY 47-B',
      940,
      10.88,
      'eyebrow',
      {
        letterSpacing: 0.3,
        color: BRIGHT,
        opacity: 0.82,
        responsive: { phone: { fontSize: 10.88 } },
      },
    ),
    title,
    intro,
    txt(
      'surface-fix',
      'R/V ALDEBARAN HOLDING STATION · 11°22′S 142°35′W · SEA STATE 2 · 14 MARCH 2026 · HATCH SEALED 06:12',
      380,
      10.56,
      'caption',
      {
        lineHeight: 2,
        letterSpacing: 0.18,
        color: BRIGHT,
        opacity: 0.72,
        responsive: { phone: { fontSize: 10.56 } },
      },
    ),
    button,
  ]
  g.children.slice(3).forEach((e, i) =>
    animate(e, i === 1 ? 'track-in' : 'rise', {
      duration: i === 1 ? 1700 : 1300,
      delay: [50, 150, 420, 600, 780][i],
      order: i + 1,
      easing: 'reveal',
      params: i === 1 ? { from: 0.16 } : { distance: 18 },
    }),
  )
  return g
}
function zone(index) {
  const [id, title, sub, color] = zones[index]
  const g = pagePadding(base(id, 1440, 300), index === 0 ? 150 : 260, 70)
  if (index > 0) g.responsive.phone.autoLayout.padding.t = 280
  g.role = 'section'
  g.children = [
    txt(`${id}-title`, title, 1120, id === 'abyssopelagic' ? 84 : 102.4, 'heading', {
      fontWeight: 750,
      fontStretch: 125,
      letterSpacing: 0.07,
      lineHeight: 1.02,
      color,
      responsive: {
        tablet: { fontSize: id === 'abyssopelagic' ? 42 : 56 },
        phone: { fontSize: id === 'abyssopelagic' ? 26 : id === 'hadal-zone' ? 38 : 32 },
      },
    }),
    txt(`${id}-subtitle`, sub, 1000, 11.52, 'eyebrow', {
      letterSpacing: 0.34,
      lineHeight: 1.6,
      color,
      opacity: 0.88,
      layout: { width: 'fill', height: 'hug', margin: p(16, 0, 0, 0) },
    }),
  ]
  if (index > 0) {
    const ping = sonar(id, `SONAR — ZONE BOUNDARY · ${title}`)
    if (index === 3) {
      ping.y = -112
      ping.responsive.tablet = { y: 6 }
      ping.responsive.phone.y = 204
    }
    g.children.push(ping)
  }
  reveal(g.children[0], 10 + index)
  return g
}
function entry(log) {
  const g = pagePadding(base(`entry-${log.n}`, 1440, 640), 185, 160)
  g.role = 'section'
  const card = base(`entry-${log.n}-card`, 544, 250)
  card.role = 'item'
  card.autoLayout = stack(p(24, 30.4, 25.6, 31.4), 16)
  card.layout = { width: 'fixed', height: 'hug' }
  card.responsive = { phone: { autoLayout: { padding: p(19.2, 20.8, 20.8, 21.8) } } }
  const warm = log.n === 16
  card.children = [
    shape(
      `entry-${log.n}-panel`,
      { x: 0, y: 0, width: 544, height: 250 },
      {
        fill: 'rgba(2, 10, 16, 0.44)',
        deco: 'ground',
        layout: absolute,
        responsive: { phone: { hidden: true } },
      },
    ),
    shape(
      `entry-${log.n}-spine`,
      { x: 0, y: 0, width: 1, height: 250 },
      {
        fill: warm ? '#ffe9c4' : ICE,
        opacity: 0.4,
        deco: 'divider',
        layout: { ...absolute, constraints: { h: 'left', v: 'top-bottom' } },
      },
    ),
  ]
  card.children.splice(1, 0, {
    ...card.children[0],
    id: `entry-${log.n}-panel-phone`,
    fill: 'rgba(2, 10, 16, 0.66)',
    hidden: true,
    responsive: { phone: { hidden: false } },
  })
  const stamp = base(`entry-${log.n}-stamp-row`, 482, 20)
  stamp.autoLayout = { ...stack(p(0, 0, 0, 0), 12, 'row'), wrap: true, align: 'center' }
  stamp.layout = fill
  stamp.children = [
    txt(`entry-${log.n}-stamp`, log.stamp, 190, 12.16, 'label', {
      letterSpacing: 0.16,
      layout: { width: 'hug', height: 'hug' },
      fontWeight: 500,
      color: warm ? '#d8c9a8' : ICE,
    }),
  ]
  if (log.chip) {
    const chip = base(`entry-${log.n}-contact-chip`, 74, 20)
    chip.autoLayout = stack(p(3.4, 8.7, 2.9, 8.7))
    chip.layout = { width: 'hug', height: 'hug' }
    chip.children = [
      shape(
        `entry-${log.n}-contact-outline`,
        { x: 0, y: 0, width: 74, height: 20 },
        {
          fill: 'transparent',
          stroke: warm ? 'rgba(255, 233, 196, 0.55)' : 'rgba(100, 240, 210, 0.5)',
          strokeWidth: 1,
          deco: 'ground',
          layout: absolute,
        },
      ),
      txt(`entry-${log.n}-contact`, log.chip, 52, 9.6, 'label', {
        letterSpacing: 0.22,
        fontWeight: 500,
        color: warm ? '#ffe9c4' : BIO,
        layout: { width: 'hug', height: 'hug' },
        wrap: false,
      }),
    ]
    stamp.children.push(chip)
  }
  const body = txt(`entry-${log.n}-body`, log.body, 482.2, 16.8, 'body', {
    lineHeight: 1.72,
    fontWeight: 410,
    color: '#c9dae1',
    layout: fill,
    responsive: { phone: { fontSize: 15.68 } },
  })
  card.children.push(stamp, body)
  reveal(card, 20 + log.n)
  if (scenes[log.n]) {
    const art = picture(
      `benthica-${scenes[log.n]}.webp`,
      { id: `entry-${log.n}-scene`, x: 0, y: 185 - 324, width: 1440, height: 900 },
      {
        role: 'picture',
        layout: { ...absolute, constraints: { h: 'left-right', v: 'top' } },
        depth: 0.7,
      },
    )
    animate(art, 'scroll-parallax', {
      trigger: 'scroll',
      duration: 1000,
      params: { range: 240, strength: 0.6 },
    })
    if (['siphonophore', 'dumbo', 'anglerfish'].includes(scenes[log.n]))
      animate(art, 'float', { trigger: 'loop', duration: 9000, params: { amount: 6 } })
    const phoneArt = picture(
      `benthica-${scenes[log.n]}-phone.webp`,
      { id: `entry-${log.n}-scene-phone`, x: 0, y: 0, width: 1440, height: 900 },
      {
        layout: { ...absolute, constraints: { h: 'left-right', v: 'top' } },
        hidden: true,
        responsive: { phone: { hidden: false, y: -124, height: 844 } },
      },
    )
    art.responsive = { tablet: { hidden: true } }
    const tabletArt = picture(
      `benthica-${scenes[log.n]}-tablet.webp`,
      { id: `entry-${log.n}-scene-tablet`, x: 0, y: 185 - 324, width: 1440, height: 900 },
      {
        role: 'picture',
        layout: { ...absolute, constraints: { h: 'left-right', v: 'top' } },
        hidden: true,
        responsive: { tablet: { hidden: false }, phone: { hidden: true } },
      },
    )
    if (log.n === 17) {
      // The closing log keeps the floor below it; overlapping full scenes would double the beams.
      for (const layer of [art, tabletArt]) {
        layer.y += 450
        layer.height = 450
        layer.cropY = 1
      }
      phoneArt.responsive.phone.y += 422
      phoneArt.responsive.phone.height = 422
      phoneArt.cropY = 1
    }
    if (log.n >= 16)
      for (const layer of [art, tabletArt, phoneArt])
        animate(layer, 'scroll-scrub', { trigger: 'scroll', params: { of: 'fade', over: 'page' } })
    g.children.push(art, tabletArt, phoneArt)
  }
  if (warm) {
    const ping = sonar('bottom', 'BOTTOM CONTACT · SKIDS DOWN')
    ping.y = -90
    ping.responsive.tablet = { y: -69 }
    ping.responsive.phone.y = 104
    g.children.push(ping)
  }
  g.children.push(card)
  return g
}
function footer(id) {
  const g = pagePadding(base('credits', 1440, 600), 200, 210)
  g.role = 'footer'
  g.autoLayout.gap = 6
  g.children = [
    txt(
      'credits-program',
      'BENTHICA PROGRAM — DIVE 47 · CASSIEL DEEP, MERIDIAN TRENCH',
      1040,
      11.2,
      'footer',
      { letterSpacing: 0.24, lineHeight: 2.4 },
    ),
    txt('credits-crew', 'DSV VELA · PILOT V-02 · OBSERVER V-03', 1040, 11.2, 'footer', {
      letterSpacing: 0.24,
      lineHeight: 2.4,
    }),
    txt(
      'credits-support',
      'SURFACE SUPPORT R/V ALDEBARAN · HALEWOOD OCEANOGRAPHIC PARTNERSHIP',
      1040,
      11.2,
      'footer',
      { letterSpacing: 0.24, lineHeight: 2.4 },
    ),
    txt(
      'credits-dates',
      'LOG RECORDED 14 MARCH 2026 · RELEASED TO THE ARCHIVE 02 JUNE 2026',
      1040,
      11.2,
      'footer',
      { letterSpacing: 0.24, lineHeight: 2.4 },
    ),
    txt(
      'credits-note',
      'The trench and crew are fictional. Depths, pressures and temperatures follow the archived descent profile.',
      520,
      10.56,
      'footer',
      {
        letterSpacing: 0.12,
        lineHeight: 2.1,
        layout: { width: 'fixed', height: 'hug', margin: p(29, 0, 22, 0) },
      },
    ),
    chapterNav(id),
  ]
  reveal(g, 60)
  return g
}

export default {
  name: 'Benthica',
  author: 'GPT 6.1 Sol xhigh',
  description:
    'An ocean descent archive: teal sunlight gives way to midnight water, bioluminescent encounters and a floodlit trench floor, with a precise mono instrument HUD.',
  tags: [
    'website',
    'ocean',
    'deep sea',
    'submersible',
    'science',
    'logbook',
    'bioluminescence',
    'underwater',
    'dark',
    'telemetry',
  ],
  styles: ['fui-hud', 'photo-longexposure'],
  looks: ['dark-ground', 'full-bleed'],
  i18n: {
    zh: {
      name: 'Benthica 深潜日志',
      description:
        '从青绿色的表层阳光潜入午夜深海，邂逅发光生物与探照灯下的海沟底部，以等宽字体仪表记录每一段下潜。',
      tags: ['网站', '海洋', '深海', '潜水器', '科学', '日志', '生物发光', '水下', '暗色', '遥测'],
    },
    fr: {
      name: 'Benthica',
      description:
        'Une archive de plongée où la lumière turquoise cède la place aux eaux de minuit, aux rencontres bioluminescentes et au fond éclairé de la fosse, avec une télémétrie en chasse fixe.',
      tags: [
        'site web',
        'océan',
        'grands fonds',
        'submersible',
        'science',
        'journal de bord',
        'bioluminescence',
        'sous-marin',
        'sombre',
        'télémétrie',
      ],
    },
  },
  header: 'hud-top',
  footer: 'credits',
  pages: [
    { id: 'home', name: 'Surface', role: 'home', sections: ['surface'] },
    { id: 'twilight', name: 'Twilight', role: 'other', sections: ['log'] },
    { id: 'midnight', name: 'Midnight', role: 'other', sections: ['log'] },
    { id: 'hadal', name: 'Hadal', role: 'other', sections: ['log'] },
  ],
  links: { 'log-start': 'home', surface: 'home' },
  replace: [
    { from: 'Iversen', to: 'V-02' },
    {
      from: 'DSV VELA · PILOT R. IVERSEN · OBSERVER M. OKONKWO',
      to: 'DSV VELA · PILOT V-02 · OBSERVER V-03',
    },
    {
      from: 'The trench is fictional. The physics is not — every depth, pressure and temperature on this page is computed from the descent profile.',
      to: 'The trench and crew are fictional. Depths, pressures and temperatures follow the archived descent profile.',
    },
  ],
  notes: [
    'picture: benthica-surface, snow, siphonophore, scattering, lanternfish, anglerfish, dumbo and floor are text-free layers of the original sea.js and creatures.js canvas, random calls seeded (47), at the site’s reduced-motion frame t = 1.7 s; surface light at t = 3 s. Transparent creatures keep their own editable picture elements.',
    'layout: four linked chapters follow the five depth zones; the original 28,500 px dive’s empty travel intervals are shortened, all seventeen log entries retained. No pin-scrub or spacer: each card supplies its own flow height, including reduced motion.',
    'motion: entry-*-card and zone headings rise 26 px in 900 ms; surface title closes its tracking on arrival. Native fixed HUD readouts and the native depth tape share page-wise scroll progress. Live card centres anchor depth, pressure, temperature and elapsed time to the archived descent profile. Rate is an archived 44 m/min rather than the source derivative. The HUD and tape follow user scrolling at every width, also in reduced motion; script-free exports retain the final chapter reference.',
    'fidelity: source ambient ramp rebuilt as one continuous native water gradient, with editable contact badge outlines; the standfirst measure, bottom-aligned hero and HUD label/value sizes follow the original at the review widths.',
    'fidelity: native 10/50/100 m tape ticks, zone strokes, contact diamonds, centre index and hatched floor replace the surface-only tape. Floor layers fade in on the approach instead of lighting earlier entries. Five new English sonar captions follow the original wording; existing translation keys and text stay stable, captions await translation.',
    'motion: each creature layer uses scroll-parallax for its passage and a slow float where applicable; the original moving fins, pulses, schooling, flash plankton, floodlight flicker and amphipod swimming are held in the captured frame. The snow layers use scroll-parallax instead of simulating individual particles; tablet and phone stills are recomposed by the same source code at 768 by 900 and 390 by 844.',
    'layout: one native water-column gradient follows the recorded depths continuously across sections; surface-sea fades as the hero leaves. Tablet and phone keep live chapter telemetry; reduced motion disables entrances and loops while preserving instrument progress. Native CSS fixed positioning keeps the header and instruments visible at every width without scroll spacers.',
    'content: the original fictional BENTHICA, VELA, ALDEBARAN, Cassiel Deep, Meridian Trench and Halewood names stay. Personal names become pilot/crew identifiers, and the footer describes the archived rather than live physics. Four chapter links are added to the repeated archive footer.',
    'new style: a canvas-painted bathymetric log has no exact picker style; fui-hud and photo-longexposure are the nearest instrument and luminous-water families.',
  ],
  compare: [{ at: 0, page: 'home', y: 0, label: 'surface light and archive title' }],
  async finish(t, { plan }) {
    const home = [hero(), zone(0), ...LOGS.slice(0, 3).map(entry)]
    const twilight = [zone(1), ...LOGS.slice(3, 6).map(entry)]
    const midnight = [
      zone(2),
      ...LOGS.slice(6, 10).map(entry),
      zone(3),
      ...LOGS.slice(10, 12).map(entry),
    ]
    const hadal = [zone(4), ...LOGS.slice(12).map(entry)]
    for (const section of midnight) {
      section.autoLayout.padding.t =
        section.id === 'abyssopelagic'
          ? 160
          : section.role === 'section' && section.id.startsWith('entry-')
            ? 130
            : section.autoLayout.padding.t
      if (section.id.startsWith('entry-')) {
        section.autoLayout.padding.b = 100
        for (const child of section.children)
          if (child.id.endsWith('-scene') || child.id.endsWith('-scene-tablet')) child.y = 130 - 324
      }
    }
    const params = [
      [0, 200, 21.4, 11.9, '00:00', '00:12'],
      [200, 1000, 11.9, 4.4, '00:12', '00:38'],
      [1000, 6000, 4.4, 1.6, '00:38', '02:52'],
      [6000, 10911, 1.6, 2.3, '02:52', '04:29'],
    ]
    for (const [i, page] of t.pages.entries()) {
      page.background = ['#0b5267', '#082c48', '#02060d', '#000000'][i]
      page.autoLayout = stack(p(0, 0, 0, 0))
      const sections = [home, twilight, midnight, hadal][i]
      for (const section of sections.filter((g) => g.id !== 'surface')) {
        const snow = picture(
          'benthica-snow.webp',
          { id: `${section.id}-snow`, x: 0, y: 0, width: 1440, height: section.height },
          { role: undefined, deco: 'texture', layout: absolute, depth: 0.3 },
        )
        animate(snow, 'scroll-parallax', {
          trigger: 'scroll',
          params: { range: 120, strength: 0.3 },
        })
        section.children.unshift(snow)
      }
      page.elements = [
        ...sections,
        footer(page.id),
        depthTape(params[i][0], params[i][1]),
        header(),
        telemetry(...params[i]),
      ]
    }
    applyReplacements(t, plan.replace)
    // Persist the browser-measured desktop geometry, so canvas/export/translation checks agree.
    await withRenderPage(async (page) => {
      const inline = inlineAssetsForRender(t)
      for (let i = 0; i < t.pages.length; i++) {
        await page.evaluate(([t, i]) => window.__renderPage(t, i), [inline, i])
        t.pages[i] = await page.evaluate(
          async ([p, w, path]) => {
            const { relayoutPage } = await import(path)
            return relayoutPage(
              p,
              w,
              (el, width) => {
                const n = document.querySelector(`[data-el-id="${CSS.escape(el.id)}"]`)
                const old = { width: n.style.width, height: n.style.height }
                n.style.width = `${width}px`
                n.style.height = 'auto'
                const h = n.getBoundingClientRect().height
                Object.assign(n.style, old)
                return h
              },
              { kind: 'site' },
            )
          },
          [
            t.pages[i],
            t.width,
            '/@fs' +
              new URL('../../../../artboard/src/layout/resolve.ts', import.meta.url).pathname,
          ],
        )
      }
    })
    for (const page of t.pages) {
      // The sea is behind every log and heading, as on the original fixed canvas.
      // A creature crossing a chapter boundary belongs below the preceding heading too.
      for (const [entryId, zoneId] of [
        ['entry-7', 'bathypelagic'],
        ['entry-11', 'abyssopelagic'],
      ]) {
        const stage = page.elements.find((e) => e.id === entryId)
        const heading = page.elements.find((e) => e.id === zoneId)
        if (!stage || !heading) continue
        for (const suffix of ['', '-tablet']) {
          const index = stage.children.findIndex((e) => e.id === `${entryId}-scene${suffix}`)
          const [scene] = stage.children.splice(index, 1)
          scene.y += stage.y - heading.y
          heading.children.splice(1, 0, scene)
        }
      }
      const tape = page.elements.find((e) => e.id === 'depth-tape')
      for (const child of tape.children) child.y += (page.height - tape.height) / 2
      tape.height = page.height
      // Bottom status belongs at the page bottom in static art and the viewport bottom in HTML.
      const status = base('hud-bottom', 1440, 46)
      status.y = page.height - 46
      status.layout = { ...absolute, pin: 'stay', constraints: { h: 'left-right', v: 'bottom' } }
      status.autoLayout = { ...stack(p(12, 26, 12, 26), 16, 'row'), justify: 'space-between' }
      status.responsive = { phone: { autoLayout: { padding: p(10, 18.4, 10, 18.4) } } }
      status.children = [
        ground(
          'hud-bottom-ground',
          {
            type: 'linear',
            angle: 180,
            stops: [
              { offset: 0, color: 'rgba(0, 2, 5, 0)' },
              { offset: 1, color: 'rgba(0, 2, 5, 0.55)' },
            ],
          },
          46,
        ),
        txt(
          'hud-zone',
          `ZONE  ${page.id === 'home' ? 'SURFACE' : page.id === 'midnight' ? 'BATHYPELAGIC' : page.id === 'twilight' ? 'MESOPELAGIC' : 'HADAL'}`,
          600,
          10,
          'label',
          { letterSpacing: 0.2, color: BRIGHT, responsive: { phone: { fontSize: 9, width: 235 } } },
        ),
        txt('hud-rate', 'RATE  44 M/MIN', 180, 10, 'label', {
          letterSpacing: 0.2,
          align: 'right',
          responsive: { phone: { fontSize: 9, width: 110 } },
        }),
      ]
      status.children.slice(1).forEach((el, i) => {
        el.x = i ? 1234 : 26
        el.y = 12
      })
      page.elements.push(status)
      const i = t.pages.indexOf(page)
      const [from, to, tempFrom, tempTo, metFrom, metTo] = params[i]
      const temps = [
        21.4, 20.5, 13.8, 9.4, 6.3, 5.2, 3.9, 3.0, 2.4, 2.0, 1.8, 1.6, 1.8, 2.0, 2.2, 2.3, 2.3,
      ]
      const minutes = (s) => Number(s.split(':')[0]) * 60 + Number(s.split(':')[1])
      const anchors = page.elements
        .filter((e) => e.id.startsWith('entry-') || zones.some(([id]) => id === e.id))
        .map((e) => {
          const log = LOGS.find((l) => e.id === `entry-${l.n}`)
          if (log)
            return { id: `${e.id}-card`, depth: log.depth, temp: temps[log.n - 1], met: log.met }
          const z = zones.findIndex(([id]) => id === e.id)
          return {
            id: `${e.id}-title`,
            depth: [0, 200, 1000, 4000, 6000][z],
            temp: [21.4, 11.9, 4.4, 1.8, 1.6][z],
            met: [0, 12, 38, 128, 172][z],
          }
        })
      anchors.push({ id: 'credits-program', depth: to, temp: tempTo, met: minutes(metTo) })
      const stops = [{ offset: 0, color: waterColor(from) }]
      for (const anchor of anchors) {
        const section = page.elements.find((e) => e.id === anchor.id.replace(/-(card|title)$/, ''))
        if (!section) continue
        const content = section.children.find((e) => e.id === anchor.id)
        stops.push({
          offset: (section.y + content.y + content.height / 2) / page.height,
          color: waterColor(anchor.depth),
        })
      }
      stops.push({ offset: 1, color: waterColor(to) })
      page.elements.unshift(
        ground('water-column', { type: 'linear', angle: 180, stops }, page.height),
      )
      const depthAnchors = anchors.map((a) => [a.id, (a.depth - from) / (to - from)])
      for (const { el } of walk(page.elements)) {
        if (el.type === 'image' && /^entry-(16|17)-scene/.test(el.id)) {
          const fade = (el.animations ?? [el.animation]).find((a) => a?.effect === 'scroll-scrub')
          fade.anchors = anchors.map((a) => [a.id, a.depth >= 10911 ? 1 : 0])
        }
        if (el.id === 'tape-track') el.animation.anchors = depthAnchors
        if (el.id === 'hud-progress')
          el.animation.anchors = anchors.map((a) => [a.id, a.depth / to])
        if (el.id === 'hud-depth' || el.id === 'hud-pressure') el.animation.anchors = depthAnchors
        if (el.id === 'hud-temperature')
          el.animation.anchors = anchors.map((a) => [
            a.id,
            (a.temp - tempFrom) / (tempTo - tempFrom),
          ])
        if (el.id === 'hud-elapsed')
          el.animation.anchors = anchors.map((a) => [
            a.id,
            (a.met - minutes(metFrom)) / (minutes(metTo) - minutes(metFrom)),
          ])
      }
      // Ocean texture is decorative; the actual content always remains native and in flow.
      for (const { el } of walk(page.elements))
        if (el.type === 'image')
          el.naturalAspect = el.src.includes('-phone.')
            ? 390 / 844
            : el.src.includes('-tablet.')
              ? 768 / 900
              : 1.6
    }
  },
}
