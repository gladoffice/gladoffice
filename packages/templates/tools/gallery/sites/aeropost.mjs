// SPDX-License-Identifier: MIT
// TheGallery/aeropost → website-aeropost-tg01: the import's decisions for this site
// (docs/spec/template-semantics.md, Imported website templates; README.md, The plan file).
import { pathToShape } from '../core.mjs'
import { animate, everywhere, get, picture, wrap } from '../kit.mjs'

// the globe as the site draws it at the end of each étape (assets/src/aeropost-globe-*.svg,
// from js/globe.js): the active course and the endpoint labels, in canvas px (705 × 659)
const GLOBE = { x: 50.4, y: 64, width: 704.9, height: 658.7 }
const LEGS = [
  {
    still: 'aeropost-globe-etape1.webp',
    label: 'Étape I · La descente d’Espagne',
    km: '1 850 / 1 850 km',
    route: 'M398.3 202.7L400.1 208.8L401.8 214.9L403.5 221L405.3 227.1L407 233.2L408.7 239.3L410.4 245.4L412.2 251.5L406.7 260L401.3 268.6L395.9 277.1L390.4 285.7L385 294.3L379.5 302.8L374.1 311.4L368.6 320L356.7 326.9L344.8 333.8L332.8 340.7L320.9 347.7L309 354.6L297 361.5L285.1 368.4L273.2 375.4L268.8 381.3L264.4 387.2L260 393.1L255.6 399L251.2 404.9L246.8 410.8L242.4 416.6L238 422.5',
    ends: [['Toulouse', 398.3, 202.7], ['Casablanca', 238, 422.5]],
    heading: 149.9,
    // the wireless log: [time, station, message], the start line first
    log: [
      ['0345', 'Toulouse', 'chargement du courrier, moteur au point fixe'],
      ['0410', 'Toulouse', 'décollage avant l’aube, 12 sacs à bord'],
      ['0630', 'Barcelone', 'escale 15 min, plein d’essence'],
      ['0940', 'Alicante', 'mer d’huile, moteur régulier'],
      ['1510', 'Tanger', 'détroit franchi, l’Afrique en vue'],
      ['1750', 'Casablanca', 'courrier transbordé pour le sud'],
    ],
    // each waypoint's share of the course (great-circle distance, as js/globe.js)
    at: [0, 0, 0.12, 0.38, 0.68, 1],
  },
  {
    still: 'aeropost-globe-etape2.webp',
    label: 'Étape II · La côte des sables',
    km: '2 580 / 2 580 km',
    route: 'M455 184.8L451.9 191.3L448.8 197.9L445.7 204.5L442.6 211.1L439.5 217.7L436.4 224.3L433.3 230.9L430.2 237.6L424.4 242.8L418.6 248L412.8 253.3L407 258.6L401.2 263.8L395.4 269.1L389.5 274.4L383.7 279.6L378.2 288.4L372.7 297.2L367.1 306L361.6 314.8L356 323.6L350.5 332.4L345 341.3L339.4 350.1L337.3 355.7L335.2 361.3L333 367L330.9 372.6L328.8 378.3L326.6 383.9L324.5 389.5L322.4 395.2L323.3 405.2L324.3 415.3L325.2 425.4L326.2 435.4L327.2 445.5L328.1 455.5L329.1 465.5L330.1 475.5L328.1 478.2L326.2 480.9L324.3 483.6L322.3 486.3L320.4 489L318.5 491.7L316.6 494.4L314.6 497.1',
    ends: [['Casablanca', 455, 184.8], ['Dakar', 314.6, 497.1]],
    heading: 122.2,
    log: [
      ['1930', 'Casablanca', 'décollage de nuit, feux de bord allumés'],
      ['2215', 'Agadir', 'balise aperçue, vent NNE frais'],
      ['0055', 'Cap Juby', 'escale aux fanaux, sables calmes'],
      ['0320', 'Villa Cisneros', 'T.S.F. faible, cap maintenu'],
      ['0555', 'Port-Étienne', 'aube sur le banc d’Arguin'],
      ['1245', 'Saint-Louis', 'le fleuve Sénégal par bâbord'],
      ['1505', 'Dakar', 'courrier remis à l’hydravion'],
    ],
    at: [0, 0.14, 0.3, 0.48, 0.58, 0.88, 1],
  },
  {
    still: 'aeropost-globe-etape3.webp',
    label: 'Étape III · L’Atlantique Sud',
    km: '3 180 / 3 180 km',
    route: 'M461 186.1L452.1 197.9L443.1 209.7L434.1 221.6L425.1 233.5L416.1 245.4L407 257.4L397.9 269.3L388.8 281.4L379.7 293.4L370.6 305.5L361.4 317.5L352.3 329.6L343.1 341.6L334 353.7L324.9 365.8L315.7 377.8L306.6 389.8L297.5 401.8L293.5 405.7L289.5 409.6L285.5 413.4L281.5 417.3L277.5 421.2L273.5 425.1L269.5 428.9L265.5 432.8L261 435.9L256.4 439.1L251.8 442.3L247.3 445.4L242.7 448.6L238.2 451.7L233.6 454.9L229.1 458',
    ends: [['Dakar', 461, 186.1], ['Natal', 229.1, 458]],
    heading: 127.2,
    log: [
      ['0235', 'Dakar', 'chargement du courrier, moteur au point fixe'],
      ['0300', 'Dakar', 'l’Austral déjauge, houle longue'],
      ['1330', '30° Ouest', 'point par sextant, dérive 4°'],
      ['2210', 'Noronha', 'feu de l’île par tribord'],
      ['0010', 'Natal', 'amerrissage — les palmiers commencent'],
    ],
    at: [0, 0, 0.67, 0.86, 1],
  },
  {
    still: 'aeropost-globe-etape4.webp',
    label: 'Étape IV · La côte du Brésil',
    km: '4 110 / 4 110 km',
    route: 'M427.4 169.9L427.8 172.6L428.2 175.3L428.5 177.9L428.9 180.6L429.2 183.3L429.6 186L429.9 188.6L430.2 191.3L425.1 200.5L419.8 209.8L414.6 219.1L409.4 228.4L404.1 237.8L398.8 247.2L393.4 256.6L388.1 266.1L382.8 275.6L377.4 285.1L372 294.6L366.7 304.2L361.3 313.7L355.9 323.3L350.5 332.8L343.5 341L336.5 349.2L329.6 357.3L322.6 365.5L315.7 373.6L308.7 381.8L301.8 389.9L294.9 397.9L288.1 406L281.2 414L274.4 422L267.6 430L260.8 437.9L254.1 445.8L247.4 453.6L245.2 453.5L243 453.4L240.9 453.2L238.7 453.1L236.5 452.9L234.3 452.8L232.2 452.6L230 452.5',
    ends: [['Natal', 427.4, 169.9], ['Buenos Aires', 230, 452.5]],
    heading: 119.4,
    log: [
      ['0540', 'Natal', 'décollage, la côte au sud'],
      ['0725', 'Recife', 'grains évités au large'],
      ['1850', 'Rio de Janeiro', 'le Pain de Sucre au couchant'],
      ['0535', 'Montevideo', 'la Plata traversée à l’aube'],
      ['0730', 'Buenos Aires', '96 kg de courrier débarqués'],
    ],
    at: [0, 0.06, 0.45, 0.93, 1],
  },
  {
    still: 'aeropost-globe-etape5.webp',
    label: 'Étape V · La Cordillère',
    km: '1 390 / 1 390 km',
    route: 'M469 353.6L445 348.6L420.9 343.6L396.8 338.6L372.7 333.6L348.5 328.5L324.4 323.5L300.3 318.5L276.2 313.5L273.2 313.4L270.3 313.4L267.4 313.3L264.4 313.2L261.5 313.2L258.5 313.1L255.6 313.1L252.6 313L251.4 314.8L250.1 316.6L248.9 318.5L247.6 320.3L246.4 322.1L245.1 323.9L243.9 325.8L242.6 327.6',
    ends: [['Buenos Aires', 469, 353.6], ['Santiago', 242.6, 327.6]],
    heading: -168.2,
    log: [
      ['0535', 'Buenos Aires', 'chargement du courrier, moteur au point fixe'],
      ['0600', 'Buenos Aires', 'cap à l’ouest, la pampa sans fin'],
      ['1005', 'Mendoza', 'le vent du col est bon — on monte'],
      ['1140', 'La Cumbre', '5 900 m, moins vingt degrés'],
      ['1320', 'Santiago', 'courrier livré : six jours depuis Toulouse'],
    ],
    at: [0, 0, 0.82, 0.91, 1],
  },
]
// the overview (no étape flown yet): the six fields, as the site labels them
const MAINS = [
  ['Toulouse', 461.9, 149.3],
  ['Casablanca', 444.5, 193.3],
  ['Dakar', 413.4, 284.9],
  ['Natal', 326.3, 388.5],
  ['Buenos Aires', 239.1, 515, 10, 12],
  ['Santiago', 194.8, 507.4, -10, 0],
]

export default {
  prepare: '',

  name: 'Ligne Australe',
  author: 'Opus 5.5 xhigh',
  description:
    'A 1931 night-airmail line as an Art Deco travel poster: a sunrise biplane hero, a pinned globe that flies each leg as you scroll, a cream timetable and luggage labels.',
  tags: [
    'website',
    'art deco',
    'travel',
    'airmail',
    'aviation',
    'vintage',
    'poster',
    'map',
    'timetable',
    'navy',
    'gold',
  ],
  styles: ['art-deco'],
  looks: ['dark-ground', 'frame-layout'],
  // display type the role inference takes for body or UI text (AUTHORING.md, Web type scale)
  roles: {
    'equipage-t4': 'name',
    'equipage-t9': 'name',
    'equipage-t14': 'name',
    'equipage-t19': 'name',
    'equipage-t24': 'name',
    'equipage-t29': 'name',
    'escales-x9': 'heading',
    'escales-x15': 'heading',
  },
  // by Codex gpt-6.1-sol (xhigh), 2026-10-23
  i18n: {
    zh: {
      name: "南方航线",
      description: "1931年夜航邮线化作装饰艺术旅行海报：日出双翼机主视觉、标有航点且随滚动逐段飞行的地球仪、奶油色时刻表与行李签。",
      tags: ["网站", "装饰艺术", "旅行", "航空邮件", "航空", "复古", "海报", "地图", "时刻表", "海军蓝", "金色"],
    },
    fr: {
      name: "Ligne Australe",
      description: "Une ligne aéropostale de nuit de 1931 en affiche de voyage Art déco : un biplan au soleil levant en ouverture, un globe balisé où chaque étape du vol se parcourt au défilement, un tableau d’horaires crème et des étiquettes de bagages.",
      tags: ["site web", "art déco", "voyage", "poste aérienne", "aviation", "rétro", "affiche", "carte", "horaires", "bleu marine", "or"],
    },
  },

  header: 'top',
  footer: 'footer',
  pages: [
    { id: 'home', name: 'La ligne', role: 'home', sections: ['hero', 'ligne'] },
    { id: 'horaires', name: 'Horaires', role: 'services', sections: ['horaires', 'equipage'] },
    { id: 'escales', name: 'Escales', role: 'other', sections: ['escales', 'journal'] },
  ],
  links: {
    top: 'home',
    ligne: 'home',
    horaires: 'horaires',
    equipage: 'horaires',
    escales: 'escales',
    journal: 'escales',
  },
  // the paper sheet starts below the header, on the night blue
  crop: { horaires: [-71, 1085] },
  drop: [
    'page-b1',
    'page-t1',
    // the replay button replays the time-based flight; here the scroll flies it
    'ligne-b6',
    'ligne-t3',
  ],

  replace: [
    { from: 'Compagnie générale de navigation aérienne', to: 'Compagnie australe de navigation aérienne' },
    { from: '12 quai de la Daurade', to: '12 quai des Hélices' },
    { from: 'F‑LAUS', to: 'LA‑7' },
    { from: 'F-LAUS', to: 'LA-7' },
    { from: 'Latécoère 26', to: 'Laurège 26' },
    { from: 'Latécoère 28', to: 'Laurège 28' },
    { from: 'Laté 28', to: 'Laurège 28' },
    { from: 'Potez 25', to: 'Brévane 25' },
    { from: 'the Potez climbs', to: 'the Brévane climbs' },
    // the site balances the heading on two lines
    { from: 'Posted Thursday. Read Tuesday.', to: 'Posted Thursday.\nRead Tuesday.' },
    { from: /^T\.U\. \d\d:\d\d$/, to: 'T.U. 23:40' },
    {
      from: 'Scroll them slowly: the globe turns to each leg, the course draws itself in dashes, and the courier flies it — waypoint by waypoint — while the wireless log keeps time below the map.',
      to: 'Scroll them slowly: the globe turns to each leg and the courier flies its course, waypoint by waypoint, while the wireless log keeps time below the map.',
    },
    {
      from: ' Set in Limelight, Josefin Sans, EB Garamond & Cutive Mono; the map is drawn by d3-geo. MCMXXXI.',
      to: ' Set in Limelight, Josefin Sans, EB Garamond & Cutive Mono. MCMXXXI.',
    },
  ],

  compare: [
    { at: 0, page: 'home', y: 0, label: 'the poster' },
    { at: 1300, page: 'home', y: 1300, label: 'the globe over the line' },
    { at: 2600, page: 'home', y: 2600, label: 'étape III flown (static: étape V)' },
    { at: 5300, page: 'horaires', y: 61, label: 'the timetable' },
    { at: 6400, page: 'horaires', y: 1161, label: 'the crew' },
    { at: 7600, page: 'escales', y: 0, label: 'the labels' },
    { at: 8300, page: 'escales', y: 687, label: 'the diary' },
  ],

  notes: [
    'motion: home/ligne-instrument → fixed-backdrop over its section (the site\'s sticky left column); each étape view (ligne-leg1..5-view: the globe still, labels and cartouche) fades in by scroll when its card reaches the reading line, then the red course draws on (ligne-leg*-flown) and the courier rides it (ligne-leg*-plane, a scrubbed motion path) while the log lines print in turn. The site plays the turn, the course and the flight in time (0.95 s slerp, 1 s course, 8 s + km/350 flight) once a card is picked; here the scroll is the clock.',
    'motion: the étape cards glow while their leg flies (a scrubbed glow-up on ligne-leg*-frame) and the EN VOL cachet stamps on (it stays; the site lifts it when the card is left).',
    'not carried: the globe\'s continuous slerp between étapes (stills crossfade), the per-chip red "passed" state, the replay button, the live UTC clock and the terminator at the real minute (shown at each leg\'s arrival), the rolling log tape (each étape shows its last five lines).',
    'motion: hero → the site\'s load sequence (rays 0.25 s, sun 0.45 s, waves 0.8 s, plane 0.95 s over 2.6 s, stars 1.1 s; text lines 0.55–1.35 s) compressed into the website reveal\'s 1.2 s section budget.',
    'look: the paper section\'s fibre noise (a 5 % feTurbulence tile) is left out; the journal\'s star tile is drawn as two shapes.',
  ],

  finish(t, { draft }) {
    const [home, horaires, escales] = t.pages
    for (const page of t.pages) page.background = '#0d1f38'

    // ── the deco diamonds: squares turned 45° (the draft has their rotated boxes)
    for (const page of t.pages) for (const g of page.elements) diamonds(g)

    // ── header: brand split at its diamond, nav underlines, the brand to the first page
    everywhere(t, 'top', (g) => {
      splitAt(g, 'top-t1', ['Ligne', 'Australe'], ['top-b1'], 9.2)
      for (const n of [2, 3, 4, 5, 6]) {
        const el = get({ elements: [g] }, `top-t${n}`)
        animate(el, 'hover-underline', { trigger: 'hover', duration: 300 })
      }
    })
    // nav items whose section is not at the top of its page link to the section
    everywhere(t, 'top-t4', (el) => (el.link = { page: 'horaires', element: 'equipage' }))
    everywhere(t, 'top-t6', (el) => (el.link = { page: 'escales', element: 'journal' }))
    everywhere(t, 'top-t2', (el) => (el.link = { page: 'home', element: 'ligne' }))
    // the brand's two words are the brand, the clock a label (neither is a nav link)
    for (const id of ['top-t1', 'top-t1-r2']) everywhere(t, id, (el) => (el.role = 'brand'))
    everywhere(t, 'top-t7', (el) => (el.role = 'label'))

    // ── the poster
    const hero = get(home, 'hero')
    get(home, 'hero-t2').role = 'title'
    splitAt(hero, 'hero-t4', ['Toulouse', 'Casablanca', 'Dakar', 'Natal', 'Santiago'], ['hero-b5', 'hero-b6', 'hero-b7', 'hero-b8'], 10.1)
    // the slatted sun: the three night bands only inside the disc (the site clips them)
    sunBands(get(home, 'hero-s5'), get(home, 'hero-s4'))
    // the poster clips its art (overflow hidden): the sky, rays, waves and the incoming
    // courier stop at the frame
    get(home, 'hero-s1').y = 110
    get(home, 'hero-s1').height = 477
    const plane0 = hero.children.findIndex((c) => c.id === 'hero-s24') + 1
    hero.children.splice(
      plane0,
      0,
      ...[
        ['hero-clip-top', 0, 0, 1440, 107],
        ['hero-clip-bottom', 0, 829, 1440, 71],
        ['hero-clip-left', 0, 0, 119, 900],
        ['hero-clip-right', 1321, 0, 119, 900],
      ].map(([id, x, y, w, h]) => ({ ...rect(id, x, y, w, h), fill: '#0d1f38', deco: 'ground' })),
    )
    const rays = wrap(hero, ['hero-s2', 'hero-s3'], { id: 'hero-rays' })
    const sun = wrap(hero, ['hero-s4', 'hero-s5'], { id: 'hero-sun' })
    const stars = wrap(hero, ['hero-s6', 'hero-s7', 'hero-s8', 'hero-s9', 'hero-s10', 'hero-s11'], { id: 'hero-stars' })
    const waves = wrap(hero, ['hero-s13', 'hero-s14', 'hero-s15', 'hero-s16'], { id: 'hero-waves' })
    const bob = wrap(hero, ['hero-s18', 'hero-s19', 'hero-s20', 'hero-s21', 'hero-s22', 'hero-s23', 'hero-s24'], { id: 'hero-courier' })
    const plane = wrap(hero, ['hero-s17', 'hero-courier'], { id: 'hero-plane' })
    const sub = wrap(hero, ['hero-b3', 'hero-t3', 'hero-b4'], { id: 'hero-sub' })
    const route = wrap(hero, ['hero-t4', 'hero-b5', 'hero-b6', 'hero-b7', 'hero-b8'], { id: 'hero-route' })
    const line = (el, order, delay, duration = 700) =>
      animate(el, 'rise', { duration, delay, order, easing: 'settle', params: { distance: 26 } })
    animate(rays, 'scale-in', { duration: 900, order: 1, easing: 'settle', params: { from: 0.94 } })
    animate(sun, 'rise', { duration: 800, delay: 150, order: 2, easing: 'settle', params: { distance: 48 } })
    line(get(home, 'hero-t1'), 3, 150)
    line(get(home, 'hero-t2'), 4, 150)
    line(sub, 5, 120, 600)
    animate(waves, 'fade', { duration: 600, delay: 30, order: 6 })
    // the courier flies in from the upper right along its course, then bobs
    plane.animation = { effect: 'path', duration: 900, delay: 0, trigger: 'auto', order: 7, easing: 'settle', path: 'M430 -104 L0 0' }
    line(route, 8, 100, 500)
    animate(stars, 'fade', { duration: 500, delay: 0, order: 9 })
    line(get(home, 'hero-t5'), 10, 100, 400)
    animate(bob, 'float', { trigger: 'loop', duration: 7000, params: { amount: 3.5 } })

    // ── la ligne: the pinned instrument and the cards
    const ligne = get(home, 'ligne')
    const T = ligne.y
    splitAt(ligne, 'ligne-t1', ['Projection azimutale', 'hémisphère de vol', 'la nuit balaie la carte'], ['ligne-b2', 'ligne-b3'], 8.2)
    // each card's eyebrow: "Étape I ◆ La descente d’Espagne"
    for (const el of ligne.children.filter((c) => c.type === 'text' && /^Étape [IV]+\s{2,}/.test(c.text))) {
      const dia = ligne.children.find((c) => c.type === 'shape' && c.width < 10 && c.x > el.x && c.x < el.x + 200 && Math.abs(c.y - el.y) < 30)
      splitAt(ligne, el.id, el.text.split(/\s{2,}/), [dia.id], 9)
    }
    // the scroll: v (the viewport's top, page px) → a share of the section's passage
    const vh = 900
    const s = (v) => Math.round(((v - T + vh) / (ligne.height + vh)) * 10000) / 10000
    const cards = ligne.children.filter((c) => c.type === 'shape' && c.width > 500 && c.height > 300 && c.x > 800)
    // a card is flown from when it is the card nearest the reading line (the site's picker)
    const mid = cards.map((c) => T + c.y + c.height / 2)
    const starts = mid.map((m, i) => (i ? (mid[i - 1] + m) / 2 - vh / 2 : T + cards[0].y - 0.96 * vh))
    const ends = starts.map((a, i) => (i + 1 < starts.length ? starts[i + 1] : a + 900))

    // the instrument: overview first, then each étape's view over the one before
    const views = []
    const G = GLOBE
    const label = (id, name, x, y, dx = 10, dy = 0) => {
      const right = dx < 0
      return text(id, name, {
        x: right ? G.x + x + dx - 160 : G.x + x + dx,
        y: G.y + y + dy - 9,
        width: 160,
        height: 18,
        fontFamily: 'Josefin Sans',
        fontSize: 10.5,
        fontWeight: 600,
        letterSpacing: 0.15,
        textTransform: 'uppercase',
        color: '#f0e5c9',
        align: right ? 'right' : 'left',
        shadow: { x: 0, y: 0, blur: 3, color: 'rgba(7, 20, 38, 0.92)' },
      })
    }
    const cartouche = (id, head, sub) => [
      text(`${id}-label`, head, {
        x: G.x + 15, y: G.y + G.height - 44, width: 420, height: 16,
        fontFamily: 'Josefin Sans', fontSize: 10, fontWeight: 700, letterSpacing: 0.18,
        textTransform: 'uppercase', color: '#d9a648',
        shadow: { x: 0, y: 0, blur: 3, color: 'rgba(7, 20, 38, 0.92)' },
      }),
      text(`${id}-km`, sub, {
        x: G.x + 15, y: G.y + G.height - 25, width: 300, height: 18,
        fontFamily: 'Cutive Mono', fontSize: 12, fontWeight: 400, letterSpacing: 0,
        textTransform: 'uppercase', color: 'rgba(240, 229, 201, 0.8)',
        shadow: { x: 0, y: 0, blur: 3, color: 'rgba(7, 20, 38, 0.92)' },
      }),
    ]
    const overview = group('ligne-leg0-view', [
      picture('aeropost-globe-ligne.webp', { id: 'ligne-globe0', ...G }),
      ...MAINS.map(([n, x, y, dx, dy], i) => label(`ligne-leg0-city${i + 1}`, n, x, y, dx, dy)),
      ...cartouche('ligne-leg0', 'La ligne entière · Toulouse — Santiago', '13 110 km — six jours, cinq nuits'),
    ])
    views.push(overview)
    for (const n of [5, 6, 7]) get(home, `ligne-t${n}`).width = 40
    // the log's five slots, bottom-aligned as the site's (the overview's three are the last)
    const logY = get(home, 'ligne-t5').y - 2 * 21.4
    const legEls = []
    LEGS.forEach((leg, i) => {
      const k = i + 1
      const a = starts[i]
      const e = ends[i]
      const course = pathToShape(leg.route, [1, 0, 0, 1, G.x, G.y])
      // the flown course, mail red, draws behind the courier
      const flown = shape(`ligne-leg${k}-flown`, course, {
        fill: 'transparent', stroke: '#e2604a', strokeWidth: 2, strokeStyle: 'solid', strokeCap: 'round',
        shadow: { x: 0, y: 0, blur: 6, color: 'rgba(226, 96, 74, 0.75)' },
      })
      const f0 = a + 240
      const f1 = e - 160
      animate(flown, 'scroll-scrub', { trigger: 'scroll', duration: 1000, order: 101 + k * 10, params: { of: 'draw-on', from: s(f0), to: s(f1) } })
      // the courier: the site's glyph, nose along the course, riding it by scroll
      const [x0, y0] = leg.route.slice(1).split('L')[0].split(' ').map(Number)
      const rel = leg.route
        .slice(1)
        .split('L')
        .map((p) => p.split(' ').map(Number))
        .map(([x, y]) => `${Math.round((x - x0) * 10) / 10} ${Math.round((y - y0) * 10) / 10}`)
      const courier = {
        ...shape(`ligne-leg${k}-plane`, { x: G.x + x0 - 9, y: G.y + y0 - 9, width: 18, height: 18, path: COURIER }, {
          fill: '#f0e5c9', strokeWidth: 0,
          shadow: { x: 0, y: 0, blur: 9, color: 'rgba(217, 166, 72, 0.9)' },
        }),
        rotation: leg.heading,
      }
      courier.animation = {
        effect: 'scroll-scrub', duration: 1000, delay: 0, trigger: 'scroll', order: 102 + k * 10,
        params: { of: 'path', from: s(f0), to: s(f1) },
        path: `M${rel.join(' L')}`,
      }
      // the étape's view: still, dashed course, the flown course and the courier over it;
      // it fades in over the view before, so the earlier courses stay under it
      const view = group(`ligne-leg${k}-view`, [
        picture(leg.still, { id: `ligne-globe${k}`, ...G }),
        shape(`ligne-leg${k}-course`, course, {
          fill: 'transparent', stroke: 'rgba(240, 229, 201, 0.92)', strokeWidth: 1.6, strokeStyle: 'dashed',
        }),
        flown,
        ...leg.ends.map(([n, x, y], j) => label(`ligne-leg${k}-city${j + 1}`, n, x, y)),
        ...cartouche(`ligne-leg${k}`, leg.label, leg.km),
        courier,
      ])
      animate(view, 'scroll-scrub', { trigger: 'scroll', duration: 1000, order: 100 + k * 10, params: { of: 'fade', from: s(a), to: s(a + 140) } })
      // the wireless log: the étape's last five lines, each printing as the courier passes
      const lines = leg.log.slice(-5).map((l, j, all) => {
        const at = leg.at.slice(-5)[j]
        const y = logY + j * 21.4
        const dim = j < all.length - 2
        const row = group(`ligne-leg${k}-log${j + 1}`, [
          text(`ligne-leg${k}-log${j + 1}-t`, l[0], {
            x: 69, y, width: 44, height: 21, fontFamily: 'Cutive Mono', fontSize: 12.2, color: '#d9a648',
          }),
          text(`ligne-leg${k}-log${j + 1}-m`, `${l[1].toUpperCase()} — ${l[2]}`, {
            x: 105.6, y, width: 630, height: 21, fontFamily: 'Cutive Mono', fontSize: 12.2, color: 'rgba(240, 229, 201, 0.86)',
          }),
        ])
        if (dim) row.opacity = 0.45
        const v0 = at === 0 ? a + 60 : f0 + at * (f1 - f0)
        animate(row, 'scroll-scrub', { trigger: 'scroll', duration: 1000, order: 103 + k * 10, params: { of: 'fade', from: s(v0 - 40), to: s(v0) } })
        return row
      })
      const panel = group(`ligne-leg${k}-log`, [
        { ...rect(`ligne-leg${k}-log-ground`, 51, logY - 4, 703, 5 * 21.4 + 8), fill: '#09172b' },
        ...lines,
      ])
      animate(panel, 'scroll-scrub', { trigger: 'scroll', duration: 1000, order: 100 + k * 10, params: { of: 'fade', from: s(a), to: s(a + 60) } })
      legEls.push(view, panel)
      // the card: glows while its étape flies, and the EN VOL cachet stamps on
      const card = cards[i]
      card.id = `ligne-leg${k}-frame`
      animate(card, 'scroll-scrub', { trigger: 'scroll', duration: 1000, order: 104 + k * 10, params: { of: 'glow-up', from: s(a), to: s(e) } })
      const cachet = group(`ligne-leg${k}-cachet`, [
        { ...rect(`ligne-leg${k}-cachet-box`, 0, 0, 92, 28), fill: 'transparent', stroke: '#e2604a', strokeWidth: 2 },
        text(`ligne-leg${k}-cachet-t`, 'En vol', {
          x: 6, y: 5, width: 84, height: 18, fontFamily: 'Josefin Sans', fontSize: 10.2, fontWeight: 700,
          letterSpacing: 0.3, textTransform: 'uppercase', color: '#e2604a', align: 'center',
        }),
      ])
      Object.assign(cachet, { x: card.x + card.width - 16 - 92, y: card.y + 16, rotation: 6 })
      animate(cachet, 'scroll-scrub', { trigger: 'scroll', duration: 1000, order: 105 + k * 10, params: { of: 'stamp', from: s(a + 120), to: s(a + 260) } })
      ligne.children.splice(ligne.children.indexOf(card) + 1, 0, cachet)
    })
    // the overview log's caret blinks; the log head stays
    const caret = text('ligne-log-caret', '▁', {
      x: 500, y: get(home, 'ligne-t7').y, width: 14, height: 21, fontFamily: 'Cutive Mono', fontSize: 12.2, color: '#e2604a',
    })
    animate(caret, 'blink', { trigger: 'loop', duration: 1050, params: { rate: 1 } })
    ligne.children.push(...views, ...legEls, caret)
    // the caption floats over the globe
    for (const id of ['ligne-b2', 'ligne-b3', 'ligne-t1', 'ligne-t1-r2', 'ligne-t1-r3']) {
      const c = ligne.children.find((x) => x.id === id)
      ligne.children.splice(ligne.children.indexOf(c), 1)
      ligne.children.push(c)
    }
    const instrumentIds = ligne.children
      .filter((c) => c.x < 780 && c.id !== 'ligne-b1')
      .map((c) => c.id)
    const instrument = wrap(ligne, instrumentIds, { id: 'ligne-instrument' })
    animate(instrument, 'fixed-backdrop', { trigger: 'scroll', duration: 1000, order: 99, params: { span: 'section' } })

    // the cards reveal as the site's .rv blocks; the intro's rule draws from the left
    const reveal = (el, order, delay = 0) =>
      animate(el, 'rise', { duration: 750, delay, order, easing: 'settle', params: { distance: 26 } })
    const intro = wrap(ligne, ['ligne-t8', 'ligne-t9', 'ligne-t10'], { id: 'ligne-intro' })
    reveal(intro, 20)
    animate(get(home, 'ligne-p1'), 'wipe', { duration: 900, delay: 350, order: 21, easing: 'settle' })
    cards.forEach((card, i) => {
      const k = i + 1
      const inside = ligne.children
        .filter((c) => c !== card && c.x >= card.x && c.x <= card.x + card.width && c.y >= card.y && c.y + c.height <= card.y + card.height + 1 && !c.id.endsWith('-cachet'))
        .map((c) => c.id)
      const g = wrap(ligne, [card.id, ...inside, `ligne-leg${k}-cachet`], { id: `ligne-leg${k}-card`, role: 'item' })
      reveal(g, 30 + k)
    })
    reveal(get(home, 'ligne-t56'), 40)

    // ── horaires: the airmail edge, the head, rows printing in turn
    const paper = get(horaires, 'horaires')
    paper.children.splice(1, 0, ...airmailEdge(71))
    const head = (page, sec, ids, rule) => {
      const g = wrap(get(page, sec), ids, { id: `${sec}-head` })
      reveal(g, 50)
      animate(get(page, rule), 'wipe', { duration: 900, delay: 350, order: 51, easing: 'settle' })
    }
    head(horaires, 'horaires', ['horaires-t1', 'horaires-t2', 'horaires-t3'], 'horaires-p2')
    const rowsOf = (sec, ids) => ids.map((r) => r.filter((id) => sec.children.some((c) => c.id === id)))
    const timetable = rowsOf(paper, [
      ['horaires-b7-bottom', 'horaires-t10', 'horaires-t11', 'horaires-t12', 'horaires-t13', 'horaires-t14'],
      ['horaires-b12-bottom', 'horaires-t15', 'horaires-t16', 'horaires-t17', 'horaires-t18', 'horaires-t19'],
      ['horaires-b17-bottom', 'horaires-t20', 'horaires-t21', 'horaires-t22', 'horaires-t23', 'horaires-t24'],
      ['horaires-b22-bottom', 'horaires-t25', 'horaires-t26', 'horaires-t27', 'horaires-t28', 'horaires-t29'],
      ['horaires-b27-bottom', 'horaires-t30', 'horaires-t31', 'horaires-t32', 'horaires-t33', 'horaires-t34'],
      ['horaires-b32-top', 'horaires-t35', 'horaires-t36'],
    ])
    Object.assign(get(horaires, 'horaires-t34'), { width: 140, wrap: false })
    timetable.forEach((ids, i) =>
      animate(wrap(paper, ids, { id: `horaires-row${i + 1}` }), 'fade', { duration: 550, delay: i === 5 ? 150 : i ? 100 : 0, order: 52 + i, easing: 'settle' }),
    )
    const tarifs = rowsOf(paper, [
      ['horaires-b37-bottom', 'horaires-t42', 'horaires-t43', 'horaires-t44'],
      ['horaires-b40-bottom', 'horaires-t45', 'horaires-t46', 'horaires-t47'],
      ['horaires-b43-bottom', 'horaires-t48', 'horaires-t49', 'horaires-t50'],
      ['horaires-b46-bottom', 'horaires-t51', 'horaires-t52', 'horaires-t53'],
      ['horaires-b49-bottom', 'horaires-t54', 'horaires-t55', 'horaires-t56'],
    ])
    tarifs.forEach((ids, i) =>
      animate(wrap(paper, ids, { id: `horaires-tarif${i + 1}` }), 'fade', { duration: 550, delay: i ? 100 : 0, order: 60 + i, easing: 'settle' }),
    )
    // the PAR AVION cachet, turned as printed; it straightens a little on hover
    const stamp = wrap(paper, ['horaires-b52', 'horaires-t57', 'horaires-t58'], { id: 'horaires-par-avion' })
    stamp.rotation = -3.5
    animate(stamp, 'stamp', { duration: 450, delay: 200, order: 66 })
    animate(stamp, 'hover-lift', { trigger: 'hover', duration: 300 })

    // ── équipage: cards lift on hover
    head(horaires, 'equipage', ['equipage-t1', 'equipage-t2', 'equipage-t3'], 'equipage-p1')
    const crew = get(horaires, 'equipage')
    const frames = crew.children.filter((c) => c.type === 'shape' && c.width > 350 && c.width < 500 && c.height > 300)
    frames.forEach((f, i) => {
      const ids = crew.children
        .filter((c) => c !== f && c.x >= f.x && c.x + c.width <= f.x + f.width + 1 && c.y >= f.y && c.y + c.height <= f.y + f.height)
        .map((c) => c.id)
      const card = wrap(crew, [f.id, ...ids], { id: `equipage-card${i + 1}`, role: 'item' })
      reveal(card, 70 + i, i % 3 ? 90 : 0)
      animate(card, 'hover-lift', { trigger: 'hover', duration: 400 })
    })

    // ── escales: the five luggage labels, turned, lift and straighten on hover
    head(escales, 'escales', ['escales-t1', 'escales-t2', 'escales-t3'], 'escales-p1')
    const labels = get(escales, 'escales')
    const badges = [
      [100, 340],
      [380, 560],
      [610, 830],
      [860, 1080],
      [1110, 1330],
    ]
    // the labels' caps (the site's SVG text is uppercase by its CSS)
    for (const c of labels.children)
      if (c.type === 'text' && c.fontFamily !== 'Cutive Mono') c.textTransform = 'uppercase'
    get(escales, 'escales-x5').fontSize = 14.5
    get(escales, 'escales-x4').fontSize = 9
    get(escales, 'escales-x8').fontSize = 9
    badges.forEach(([x0, x1], i) => {
      const ids = labels.children
        .filter((c) => c.y > 300 && c.x + c.width / 2 >= x0 && c.x + c.width / 2 <= x1)
        .map((c) => c.id)
      const b = wrap(labels, ids, { id: `escales-label${i + 1}`, role: 'item' })
      const outer = b.children.find((c) => c.type === 'shape')
      outer.shadow = { x: 0, y: 14, blur: 22, color: 'rgba(0, 0, 0, 0.45)' }
      reveal(b, 80 + i, i ? 90 : 0)
      animate(b, 'hover-lift', { trigger: 'hover', duration: 450 })
    })

    // ── journal: the star tile, the head, the diary
    const journal = get(escales, 'journal')
    journal.children.unshift(
      {
        ...rect('journal-sky', 0, 0, 1440, journal.height),
        deco: 'ground',
        fill: { type: 'radial', angle: 0, stops: [{ color: '#0b2038', offset: 0 }, { color: '#071426', offset: 0.7 }] },
      },
      ...starTile(journal.height),
    )
    head(escales, 'journal', ['journal-t1', 'journal-t2', 'journal-t3'], 'journal-p1')
    // the drop cap: the first two lines wrap beside it, the rest runs under it
    const p1 = get(escales, 'journal-t5')
    const rest = p1.text.replace(/^wenty-three forty\. The moon went down an hour ago and the desert has given up its colour the way the sea gives up a /, '')
    const lh = p1.lineHeight * p1.fontSize
    const beside = { ...p1, id: 'journal-t5', text: 'wenty-three forty. The moon went down an hour ago and the desert has given up its colour the way the sea gives up a', x: p1.x + 61, width: p1.width - 61, height: 2 * lh }
    const under = { ...p1, id: 'journal-t5b', text: rest, y: p1.y + 2 * lh, height: p1.height - 2 * lh }
    journal.children.splice(journal.children.indexOf(p1), 1, beside, under)
    const diary = wrap(journal, ['journal-t4', 'journal-t5', 'journal-t5b', 'journal-t6', 'journal-t7', 'journal-t8', 'journal-t9', 'journal-t10'], { id: 'journal-diary' })
    reveal(diary, 91)

    // ── footer: brand split, the grid reveals
    everywhere(t, 'footer', (g) => {
      splitAt(g, 'footer-t1', ['Ligne', 'Australe'], ['footer-b2'], 9.7)
      animate(g, 'rise', { duration: 750, order: 95, easing: 'settle', params: { distance: 26 } })
    })
    void draft
  },
}

// ---------------------------------------------------------------- helpers

/** the courier glyph of js/globe.js (wings and fuselage, nose to +x), in an 18 px box */
const COURIER = (() => {
  const pts = [
    [[2.4, 0], [-2.4, -8.6], [-4.8, -8.6], [-1.8, 0], [-4.8, 8.6], [-2.4, 8.6]],
    [[9, 0], [-6.8, 2.3], [-5.2, 0], [-6.8, -2.3]],
  ]
  const f = (n) => Math.round(((n + 9) / 18) * 10000) / 100
  return pts.map((p) => `M${p.map(([x, y]) => `${f(x)} ${f(y)}`).join(' L')} Z`).join(' ')
})()

function text(id, value, o) {
  return {
    id,
    type: 'text',
    x: o.x,
    y: o.y,
    width: o.width,
    height: o.height,
    rotation: 0,
    opacity: 1,
    text: value,
    fontFamily: o.fontFamily,
    fontSize: o.fontSize,
    fontWeight: o.fontWeight ?? 400,
    italic: false,
    underline: false,
    strike: false,
    align: o.align ?? 'left',
    lineHeight: 1.6,
    letterSpacing: o.letterSpacing ?? 0,
    color: o.color,
    autoHeight: true,
    wrap: false,
    ...(o.textTransform ? { textTransform: o.textTransform } : {}),
    ...(o.shadow ? { shadow: o.shadow } : {}),
  }
}

function rect(id, x, y, width, height) {
  return { id, type: 'shape', shapeId: 'rect', x, y, width, height, rotation: 0, opacity: 1, fill: 'transparent', strokeWidth: 0 }
}

function shape(id, box, style) {
  return { id, type: 'shape', shapeId: 'rect', path: box.path, x: box.x, y: box.y, width: box.width, height: box.height, rotation: 0, opacity: 1, ...style }
}

function group(id, children) {
  const x0 = Math.min(...children.map((c) => c.x))
  const y0 = Math.min(...children.map((c) => c.y))
  const x1 = Math.max(...children.map((c) => c.x + c.width))
  const y1 = Math.max(...children.map((c) => c.y + c.height))
  const r = (n) => Math.round(n * 10) / 10
  return {
    id,
    type: 'group',
    x: r(x0),
    y: r(y0),
    width: r(x1 - x0),
    height: r(y1 - y0),
    rotation: 0,
    opacity: 1,
    children: children.map((c) => ({ ...c, x: r(c.x - x0), y: r(c.y - y0) })),
  }
}

/** the site's .dia: a small square turned 45° (the draft has the turned box) */
function diamonds(g) {
  for (const c of g.children ?? []) {
    if (c.type === 'group') diamonds(c)
    else if (c.type === 'shape' && !c.path && ['#d9a648', '#a93123'].includes(c.fill) && c.width < 17 && Math.abs(c.width - c.height) < 0.5) {
      const side = Math.round((c.width / Math.SQRT2) * 10) / 10
      c.x = Math.round((c.x + (c.width - side) / 2) * 10) / 10
      c.y = Math.round((c.y + (c.height - side) / 2) * 10) / 10
      c.width = c.height = side
      c.rotation = 45
    }
  }
}

/**
 * A one-line text the site breaks with inline diamonds → one text per part, each between
 * its diamonds (`gap`: the diamond's margin, px), on the diamonds' centre line.
 */
function splitAt(g, id, parts, diaIds, gap) {
  const i = g.children.findIndex((c) => c.id === id)
  const el = g.children[i]
  const dias = diaIds.map((d) => g.children.find((c) => c.id === d)).sort((p, q) => p.x - q.x)
  const lh = el.lineHeight * el.fontSize
  const cy = dias[0].y + dias[0].height / 2
  // the text's own box (a one-line draft text has 12 % + 8 px of slack)
  const one = el.height <= lh * 1.2
  const w0 = one ? (el.width - 8) / 1.12 : el.width
  const x0 = one && el.align === 'center' ? el.x + (el.width - w0) / 2 : el.x
  const out = parts.map((p, k) => {
    const from = k ? dias[k - 1].x + dias[k - 1].width + gap : x0
    const to = k < dias.length ? dias[k].x - gap : one ? x0 + w0 : from + 400
    const align = k === parts.length - 1 && k ? 'left' : k === 0 && parts.length > 1 ? 'right' : 'center'
    const slack = 24
    return {
      ...el,
      id: k ? `${id}-r${k + 1}` : id,
      text: p,
      align,
      x: Math.round((align === 'right' ? from - slack : from - (align === 'center' ? slack / 2 : 0)) * 10) / 10,
      y: Math.round((cy - lh / 2) * 10) / 10,
      width: Math.round((to - from + slack) * 10) / 10,
      height: Math.round(lh * 10) / 10,
      wrap: false,
    }
  })
  g.children.splice(i, 1, ...out)
}

/** the slatted sun: the night bands as quads inside the disc */
function sunBands(bands, disc) {
  const cx = disc.x + disc.width / 2
  const cy = disc.y + disc.height / 2
  const r = disc.width / 2
  // the three bands of the draft's path, in page px
  const ys = [...bands.path.matchAll(/M0 ([\d.]+) L100 [\d.]+ L100 ([\d.]+)/g)].map((m) => [
    bands.y + (Number(m[1]) / 100) * bands.height,
    bands.y + (Number(m[2]) / 100) * bands.height,
  ])
  const half = (y) => Math.sqrt(Math.max(0, r * r - (y - cy) * (y - cy)))
  const d = ys
    .map(([a, b]) => `M${cx - half(a)} ${a} L${cx + half(a)} ${a} L${cx + half(b)} ${b} L${cx - half(b)} ${b} Z`)
    .join(' ')
  Object.assign(bands, pathToShape(d, [1, 0, 0, 1, 0, 0]))
}

/** the paper's airmail edge: 135° stripes, red 18, cream 6, night 18, cream 6, 8 px tall */
function airmailEdge(y) {
  const h = 8
  const strip = (id, colour, offset) => {
    let d = ''
    for (let x = -48 + offset; x < 1440 + 48; x += 48)
      d += `M${x} ${y + h} L${x + 18} ${y + h} L${x + 18 + h} ${y} L${x + h} ${y} Z `
    return { id, deco: 'ornament', ornamentKind: 'edge', ...shape(id, pathToShape(d.trim(), [1, 0, 0, 1, 0, 0]), { fill: colour, strokeWidth: 0 }) }
  }
  // the stripes run past the edges; the section clips at the page
  return [strip('horaires-airmail-red', '#be3a2b', 0), strip('horaires-airmail-night', '#0d1f38', 24)]
}

/** the journal's 420 px star tile (two sparkles, six specks) over the section */
function starTile(height) {
  const sparkles = [
    [60, 40, 2.5, 7],
    [320, 300, 2, 5.5],
  ]
  const specks = [
    [210, 120, 1.3],
    [330, 60, 1],
    [140, 230, 1],
    [40, 360, 1.2],
    [390, 210, 1.1],
    [250, 395, 1],
  ]
  let a = ''
  let b = ''
  for (let ty = 0; ty < height; ty += 420)
    for (let tx = 0; tx < 1440; tx += 420) {
      for (const [x, y, s, l] of sparkles) {
        const X = tx + x
        const Y = ty + y
        a += `M${X} ${Y} L${X + s} ${Y + l} L${X + s + l} ${Y + l + s} L${X + s} ${Y + l + 2 * s} L${X} ${Y + 2 * l + 2 * s} L${X - s} ${Y + l + 2 * s} L${X - s - l} ${Y + l + s} L${X - s} ${Y + l} Z `
      }
      for (const [x, y, r] of specks) {
        const X = tx + x
        const Y = ty + y
        b += `M${X - r} ${Y} L${X} ${Y - r} L${X + r} ${Y} L${X} ${Y + r} Z `
      }
    }
  return [
    { deco: 'texture', ...shape('journal-sparkles', pathToShape(a.trim(), [1, 0, 0, 1, 0, 0]), { fill: '#e9d9ac', strokeWidth: 0, opacity: 0.3 }) },
    { deco: 'texture', ...shape('journal-specks', pathToShape(b.trim(), [1, 0, 0, 1, 0, 0]), { fill: '#e9d9ac', strokeWidth: 0, opacity: 0.25 }) },
  ]
}
