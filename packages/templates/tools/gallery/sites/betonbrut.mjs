// SPDX-License-Identifier: MIT
// TheGallery/betonbrut → website-betonbrut-tg07: the import's decisions for this site
// (docs/spec/template-semantics.md, Imported website templates; README.md, The plan file).
import { animate, byText, everywhere, get, inSection, picture, wrap } from '../kit.mjs'

const WORKS = [
  { key: 'fiche-07', cast: 'betonbrut-cast-chapelle.webp' },
  { key: 'fiche-11', cast: 'betonbrut-cast-bibliotheque.webp' },
  { key: 'fiche-04', cast: 'betonbrut-cast-chateau-eau.webp' },
]

// the site's draw-order windows (js/main.js WIN) within the tracing phase, which ends at 0.55
const WINDOWS = { 0: [0, 0.18], 1: [0.08, 0.44], 2: [0.36, 0.62], 3: [0.54, 0.82], 4: [0.7, 0.97], 5: [0.84, 1] }
const TRACE = 0.55
const r3 = (n) => Math.round(n * 1000) / 1000

export default {
  // the template shows each work at the end of its scroll: cured concrete, the HUD at 100 %,
  // and the cyanotype still on it (the site strips it last; see notes)
  prepare: `
    for (const s of document.querySelectorAll('.stage')) s.classList.add('curing')
    for (const b of document.querySelectorAll('.bp')) b.style.opacity = '0.9'
    // each stage as the site pins it: one viewport, the drawing within 100vh - 230px
    for (const st of document.querySelectorAll('.stage')) st.style.height = '100vh'
    for (const d of document.querySelectorAll('.drawing')) d.style.marginTop = '0'
    for (const svg of document.querySelectorAll('.drawing svg')) {
      svg.style.height = '100%'
      svg.style.maxHeight = 'calc(100vh - 230px)'
    }
    for (const sec of document.querySelectorAll('[data-project]')) {
      const hud = sec.querySelector('.hud')
      hud.style.display = 'block'
      sec.querySelector('.hud-phase').textContent = 'DÉCOFFRAGE — OUVRAGE NU'
      sec.querySelector('.hud-niv').textContent = '▽ NIVEAU +' + sec.dataset.h + ' M'
      sec.querySelector('.hud-pct').textContent = '100%'
      sec.querySelector('.hud-bar i').style.width = '100%'
    }`,

  name: 'Béton Brut',
  author: 'Opus 5.5 xhigh',
  description:
    'A raw-concrete architecture studio in Marseille: debossed grey type on board-formed concrete, cyanotype elevations that cure into cast buildings, and mono annotations.',
  tags: [
    'website',
    'architecture',
    'architect',
    'concrete',
    'brutalist',
    'blueprint',
    'portfolio',
    'studio',
    'grey',
    'industrial',
    'marseille',
  ],
  styles: ['brutalist', 'blueprint'],
  looks: ['oversized-type', 'architectural-illustration'],
  // by Codex gpt-6.1-sol (xhigh), 2026-10-23
  i18n: {
    zh: {
      name: "清水混凝土建筑",
      description: "马赛清水混凝土建筑工作室：木模混凝土上的凹印灰字、逐渐凝固为浇筑建筑的蓝晒立面图，以及等宽字体注释。",
      tags: ["网站", "建筑", "建筑师", "混凝土", "粗野主义", "蓝图", "作品集", "工作室", "灰色", "工业风", "马赛"],
    },
    fr: {
      name: "Béton Brut",
      description: "Un studio d’architecture en béton brut à Marseille : des caractères gris gravés en creux dans du béton coffré en planches, des élévations en cyanotype qui durcissent en bâtiments de béton coulé et des annotations à chasse fixe.",
      tags: ["site web", "architecture", "architecte", "béton", "brutaliste", "plan d’architecte", "portfolio", "studio", "gris", "industriel", "Marseille"],
    },
  },

  header: 'site-head',
  footer: 'contact',
  pages: [
    { id: 'home', name: 'Home', role: 'home', sections: ['hero', 'joint', 'manifesto', 'joint-2'] },
    { id: 'works', name: 'Works', role: 'work', sections: ['ouvrages', 'fiche-07', 'fiche-11', 'fiche-04'] },
    {
      id: 'studio',
      name: 'Studio',
      role: 'about',
      sections: ['joint-3', 'matiere', 'methode', 'joint-4', 'studio'],
    },
  ],
  links: {
    top: 'home',
    ouvrages: 'works',
    matiere: 'studio',
    methode: 'studio',
    studio: 'studio',
    contact: 'studio',
  },
  // room for the header above a page's first section
  crop: { ouvrages: [-90, 385], 'joint-3': [-110, 95] },
  drop: [
    // the cast drawing is a picture (assets/src/betonbrut-cast-*.html); its shapes go
    { section: '^fiche-', svg: 'true', data: '^\\{\\}$' },
  ],

  replace: [
    { from: 'Diocèse de Marseille', to: 'Association du Ressac' },
    { from: 'Équerre d’argent, nomination 2024', to: 'Prix de la Banche, mention 2024' },
    { from: '23 TRAVERSE DE LA MADRAGUE-VILLE', to: '7 QUAI DES BANCHES' },
    { from: '+33 4 91 60 22 14', to: '+33 4 00 00 00 00' },
    { from: 'STUDIO@BETONBRUT.FR', to: 'STUDIO@BETONBRUT.EXAMPLE' },
    { from: 'ORDRE DES ARCHITECTES PACA Nº S-13-4471 · ', to: '' },
    // the hosted IBM Plex Mono has no Greek: the height difference is written out
    { from: 'Δ 42 000', to: 'H 42 000' },
  ],

  // original scroll depth (live layout: each work pinned for 300vh) → our page and y
  compare: [
    { at: 0, page: 'home', y: 0, label: 'first screen' },
    { at: 1150, page: 'home', y: 1150, label: 'manifesto' },
    { at: 2416 + 540, page: 'works', y: 529, label: 'chapel, tracing (30 %)' },
    { at: 2416 + 1700, page: 'works', y: 529, label: 'chapel, cured (94 %)' },
    { at: 12472, page: 'studio', y: 205, label: 'matière' },
    { at: 14279, page: 'studio', y: 2012, label: 'footer' },
  ],

  notes: [
    'motion: each work (works/fiche-*) pins for two viewports (pin-scrub) and plays the site\'s phases in windows of the pin: the cyanotype draws in its six draw-order windows over 0–0.55, the cast concrete wipes up from the ground over 0.60–0.92, the level and the percentage count (scroll-value) and the HUD bar fills. Not carried: the formwork ghost (0.52–0.60), the drawing fading to 7 % and its annotations stripping at the end, the wet laitance line on the pour, the HUD phase name changing (MISE EN PLAN → … → DÉCOFFRAGE; shown at its end) and turning rust only while curing.',
    'motion: every heading (manifesto quote, OUVRAGES, the work titles, MATIÈRE, MÉTHODE, STUDIO, COULÉ SUR PLACE) → the site slides a board-textured plank off the words (1.15 s); a wipe from the left stands in (no cover-strip effect).',
    'motion: hero annotations stamp in on steps(1) at 1.0–1.36 s (a fade here); the seams draw down on load (static here).',
    'motion: matiere chips lift 7 px on hover with a deeper shadow; spec rows, roster names and phase rules tint rust on hover (not carried).',
    'not carried: the live viewport width in the hero measuring line (shows 1440 PX), the crosshair cursor over the drawings.',
    'font: Archivo at the site\'s weights (850–900) and font-stretch (125 %, 110 % on the manifesto quote, 118 % on the phase names).',
    'look: the site debosses its display type with four text shadows (light below, dark above); one dark shadow above stands in.',
  ],


  finish(t, { draft, plan }) {
    const [home, works, studio] = t.pages
    for (const page of t.pages) {
      page.background = '#cbc9c3'
      // the page grain at the bottom, and the three formwork seams down the page
      // the grain at its own scale: one 1440 × 1600 picture after another down the page
      const grain = []
      for (let y = 0, n = 1; y < page.height; y += 1600, n++) {
        const tile = picture(
          'betonbrut-grain.webp',
          { id: `page-grain${n}`, x: 0, y, width: 1440, height: Math.min(1600, page.height - y) },
          { cropY: 0, opacity: 0.7 },
        )
        delete tile.role
        tile.deco = 'texture'
        grain.push(tile)
      }
      page.elements.unshift(
        ...grain,
        seam('page-seams-dark', page.height, 0, 'rgba(23, 24, 26, 0.15)'),
        seam('page-seams-light', page.height, 1, 'rgba(255, 255, 255, 0.3)'),
      )
    }
    // the footer: the site's near-black with white grain reads as a dark concrete grey
    everywhere(t, 'contact-b1', (el) => (el.fill = '#2a2b2d'))

    // hero: board-formed planks fading down the wall, as the site's hero::before
    const hero = get(home, 'hero')
    hero.children.unshift(planks('hero-planks-dark', 0, 'rgba(23, 24, 26, 0.09)'), planks('hero-planks-light', 2, 'rgba(255, 255, 255, 0.16)'))
    const title = byText(hero, /^BÉTON$/)
    title.role = 'title'
    title.shadow = { x: 0, y: -1, blur: 1, color: 'rgba(30, 31, 33, 0.42)' }
    byText(hero, /^BRUT$/).shadow = { ...title.shadow }
    // the crane-up: each line rises from behind its own baseline (1.1 s, slab ease)
    animate(title, 'text-rise', { duration: 1100, delay: 120, order: 1, easing: 'reveal' })
    animate(byText(hero, /^BRUT$/), 'text-rise', { duration: 1100, delay: 160, order: 2, easing: 'reveal' })
    animate(byText(hero, /^Studio d’architecture/), 'text-rise', { duration: 1100, delay: 300, order: 3, easing: 'reveal' })
    animate(byText(hero, /^We cast buildings/), 'text-rise', { duration: 1100, delay: 140, order: 4, easing: 'reveal' })
    const annot = wrap(hero, ['hero-t5', 'hero-t6', 'hero-t7', 'hero-t8'], { id: 'hero-annot' })
    animate(annot, 'fade', { duration: 400, delay: 280, order: 5 })
    animate(get(home, 'hero-p2'), 'wipe', { duration: 1050, delay: 120, order: 6, easing: 'glide' })

    // headings: a wipe from the left stands in for the formwork strip
    const strip = (el, order) => animate(el, 'wipe', { duration: 1150, order, easing: 'glide' })
    strip(byText(get(home, 'manifesto'), /^Le béton/), 10)
    animate(byText(get(home, 'manifesto'), /^Concrete is not/), 'rise', { duration: 900, order: 11 })
    animate(byText(get(home, 'manifesto'), /^The Mistral/), 'rise', { duration: 900, delay: 120, order: 12 })

    const intro = get(works, 'ouvrages')
    strip(byText(intro, /^OUVRAGES$/), 20)
    animate(byText(intro, /^Each building/), 'rise', { duration: 900, delay: 150, order: 21 })

    // the works: the cyanotype draws by draw order, then the concrete pours over it
    for (const [i, { key, cast }] of WORKS.entries()) {
      const g = get(works, key)
      const svg = draft.svgs.find((s) => s.section === key)
      const box = inSection(draft, plan, key, svg)
      strip(g.children.find((c) => c.type === 'text' && c.fontSize > 40), 30 + i * 10)
      // the site's draw order (data-o) of each blueprint shape and annotation
      const layerOf = new Map(
        draft.elements
          .filter((e) => e.section === key && e.meta?.data?.o !== undefined)
          .map((e) => [e.el.id, Number(e.meta.data.o)]),
      )
      // the site's scroll engine: the stage pins for two viewports (its 300vh track) and
      // the phases play in their windows of the pin: the cyanotype traces in six draw-order
      // windows over 0–0.55, the concrete pours up over 0.60–0.92, the HUD counts
      animate(g, 'pin-scrub', { trigger: 'scroll', duration: 1000, params: { length: 2 } })
      const scrub = (el, of, from, to, extra = {}) =>
        animate(el, 'scroll-scrub', { trigger: 'scroll', duration: 1000, params: { of, from, to, ...extra } })
      for (const c of g.children.filter((c) => c.type === 'shape' && c.path && layerOf.has(c.id))) {
        const [w0, w1] = WINDOWS[layerOf.get(c.id)]
        scrub(c, 'draw-on', r3(w0 * TRACE), r3(w1 * TRACE), { fill: 0 })
      }
      const labels = wrap(
        g,
        g.children.filter((c) => c.type === 'text' && layerOf.has(c.id)).map((c) => c.id),
        { id: `${key}-labels` },
      )
      scrub(labels, 'fade', r3(0.7 * TRACE), TRACE)
      // the cured concrete over the drawing, poured from the ground up
      const pic = picture(cast, { id: `${key}-cast`, ...box })
      g.children.splice(g.children.indexOf(labels), 0, pic)
      scrub(pic, 'wipe', 0.6, 0.92, { 'of.from': 'bottom' })
      // the HUD: the level and the percentage count with the pin, the bar fills
      animate(byText(g, /NIVEAU/), 'scroll-value', { trigger: 'scroll', duration: 1000, params: { from: 0 } })
      animate(byText(g, /^100%$/), 'scroll-value', { trigger: 'scroll', duration: 1000, params: { from: 0 } })
      const bar = g.children.find((c) => c.type === 'shape' && c.fill === '#96431e' && c.height <= 4)
      if (bar) scrub(bar, 'wipe', 0, 1)
    }

    // matière: each chip a sample slab with the page grain, lifting on hover
    const mat = get(studio, 'matiere')
    strip(byText(mat, /^MATIÈRE$/), 60)
    const chips = mat.children.filter((c) => c.type === 'shape' && c.width > 300 && c.height > 250)
    for (const [i, chip] of chips.entries()) {
      // the site's shadow has a −20 px spread, which shapes do not take: a tighter, lighter one
      chip.shadow = { x: 0, y: 22, blur: 28, color: 'rgba(23, 24, 26, 0.32)' }
      const grain = picture('betonbrut-grain.webp', { id: `matiere-chip${i + 1}-grain`, x: chip.x, y: chip.y, width: chip.width, height: chip.height }, { opacity: 0.6, cropScale: 3 })
      delete grain.role
      grain.deco = 'texture'
      mat.children.splice(mat.children.indexOf(chip) + 1, 0, grain)
    }
    // Nº 3, iron-oxide tinted: two rust blooms in the slab, as the site's radial gradients
    const oxide = chips.find((c) => c.fill === '#a79d93')
    const bloom = (id, cx, cy, rx, ry, alpha, edge) => ({
      id,
      deco: 'accent',
      type: 'shape',
      shapeId: 'circle',
      x: oxide.x + cx - rx,
      y: oxide.y + cy - ry,
      width: rx * 2,
      height: ry * 2,
      rotation: 0,
      opacity: 1,
      fill: {
        type: 'radial',
        angle: 0,
        stops: [
          { color: `rgba(150, 67, 30, ${alpha})`, offset: 0 },
          { color: 'rgba(150, 67, 30, 0)', offset: edge },
        ],
      },
      strokeWidth: 0,
    })
    mat.children.splice(
      mat.children.indexOf(oxide) + 2,
      0,
      bloom('matiere-oxide1', 277, 86, 130, 95, 0.5, 0.65),
      bloom('matiere-oxide2', 106, 226, 90, 70, 0.34, 0.7),
    )
    const meth = get(studio, 'methode')
    strip(byText(meth, /^MÉTHODE$/), 70)
    const st = get(studio, 'studio')
    strip(byText(st, /^STUDIO$/), 80)

    everywhere(t, 'contact', (g) => strip(g.children.find((c) => c.type === 'text' && c.fontSize > 100), 90))
    // contact details: the invented address and the mail link
    everywhere(t, 'contact', (g) => {
      for (const c of g.children)
        if (c.type === 'text' && c.link?.url?.startsWith('mailto:')) c.link = { url: 'mailto:studio@betonbrut.example' }
    })
    // nav: the cyanotype underline draws on hover
    everywhere(t, 'site-head', (g) => {
      for (const c of g.children)
        if (c.type === 'text' && c.link) animate(c, 'hover-underline', { trigger: 'hover', duration: 450 })
    })
  },
}

/** three vertical grooves at 25, 50 and 75 % of the 1310 px wrap, down the whole page */
function seam(id, height, dx, color) {
  const xs = [392.4, 720, 1047.6].map((x) => x + dx)
  const x0 = xs[0]
  const w = xs[2] - xs[0]
  const path = xs.map((x) => `M${(((x - x0) / w) * 100).toFixed(2)} 0 L${(((x - x0) / w) * 100).toFixed(2)} 100`).join(' ')
  return {
    id,
    deco: 'ornament',
    ornamentKind: 'edge',
    type: 'shape',
    shapeId: 'rect',
    path,
    x: x0,
    y: 0,
    width: w,
    height,
    rotation: 0,
    opacity: 1,
    fill: 'transparent',
    stroke: color,
    strokeWidth: 1,
    strokeStyle: 'solid',
  }
}

/** the hero's board marks: a line every 142 px, fading out below 55 % of the wall */
function planks(id, dy, color) {
  const H = 1030
  const ys = []
  for (let y = 138 + dy; y < H; y += 142) ys.push(y)
  const path = ys.map((y) => `M0 ${((y / H) * 100).toFixed(2)} L100 ${((y / H) * 100).toFixed(2)}`).join(' ')
  const solid = color
  const clear = color.replace(/[\d.]+\)$/, '0)')
  return {
    id,
    deco: 'texture',
    type: 'shape',
    shapeId: 'rect',
    path,
    x: 0,
    y: 0,
    width: 1440,
    height: H,
    rotation: 0,
    opacity: 1,
    fill: 'transparent',
    stroke: solid,
    strokeWidth: dy ? 1 : 2,
    strokeStyle: 'solid',
    strokeGradient: {
      type: 'linear',
      angle: 180,
      stops: [
        { color: solid, offset: 0 },
        { color: solid, offset: 0.55 },
        { color: clear, offset: 0.96 },
      ],
    },
  }
}
