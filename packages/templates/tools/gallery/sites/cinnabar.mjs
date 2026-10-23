// SPDX-License-Identifier: MIT
// TheGallery/cinnabar → website-cinnabar-tg10: the import's decisions for this site
// (docs/spec/template-semantics.md, Imported website templates; README.md, The plan file).
import { animate, everywhere, get, picture, wrap } from '../kit.mjs'

// the six worlds of the site's css/main.css (html[data-room]); the template paints each
// room in its own, as the site shows it once the room fills the viewport
const WORLDS = {
  vault: { bg: '#17151A', deep: '#100E12', ink: '#E9E4D8', muted: '#A79F8E', accent: '#B79D62', accentInk: '#C9B078', line: 'rgba(233, 228, 216, .16)', panel: 'rgba(233, 228, 216, .045)' },
  ultramarine: { bg: '#0E1B4D', deep: '#0A1338', ink: '#E8ECFF', muted: '#A9B4E4', accent: '#5D7DFF', accentInk: '#8FA5FF', line: 'rgba(232, 236, 255, .17)', panel: 'rgba(232, 236, 255, .05)' },
  vermilion: { bg: '#3E0D08', deep: '#2C0805', ink: '#FFE9DC', muted: '#DCA893', accent: '#FF4B26', accentInk: '#FF8259', line: 'rgba(255, 233, 220, .17)', panel: 'rgba(255, 233, 220, .05)' },
  tyrian: { bg: '#2F0E2C', deep: '#22081F', ink: '#F4E5F0', muted: '#C9A0BE', accent: '#D2639F', accentInk: '#E88FC0', line: 'rgba(244, 229, 240, .17)', panel: 'rgba(244, 229, 240, .05)' },
  orpiment: { bg: '#E5A912', deep: '#D69C0D', ink: '#271A02', muted: '#4E3805', accent: '#7A2E0A', accentInk: '#6E2906', line: 'rgba(39, 26, 2, .28)', panel: 'rgba(39, 26, 2, .06)' },
  prussian: { bg: '#081726', deep: '#050F1A', ink: '#DCEBF7', muted: '#93AEC6', accent: '#4C93D8', accentInk: '#74ADE4', line: 'rgba(220, 235, 247, .16)', panel: 'rgba(220, 235, 247, .05)' },
}
const ROOMS = ['ultramarine', 'vermilion', 'tyrian', 'orpiment', 'prussian']

export default {
  // each room in its own world (the site swaps them on html as the room crosses the
  // viewport's centre); the transitions off so the colours are final when read
  prepare: `
    const W = ${JSON.stringify(WORLDS)}
    const st = document.createElement('style')
    st.textContent = '*,*::before,*::after{transition:none!important}'
    document.head.append(st)
    for (const s of document.querySelectorAll('[data-theme]')) {
      const w = W[s.dataset.theme]
      for (const [k, v] of Object.entries({ '--bg': w.bg, '--bg-deep': w.deep, '--ink': w.ink, '--muted': w.muted, '--accent': w.accent, '--accent-ink': w.accentInk, '--line': w.line, '--panel': w.panel }))
        s.style.setProperty(k, v)
      s.style.color = 'var(--ink)'
    }
    document.querySelectorAll('.rv').forEach((e) => e.classList.add('in'))`,

  name: 'Cinnabar & Smalt',
  author: 'Opus 5.5 xhigh',
  description:
    'A museum vault of five historic pigments: Bodoni display type, poured pigment mounds on velvet plates, specimen tables and ledgers, each room drenched in its own colour.',
  tags: ['website', 'museum', 'pigment', 'colour', 'history', 'collection', 'archive', 'art history', 'dark', 'editorial', 'serif'],
  styles: ['prof-museum', 'quiet-luxury'],
  looks: ['dark-ground', 'oversized-type'],
  // display type the role inference takes for body or UI text (AUTHORING.md, Web type scale)
  roles: {
    'room-ultramarine-t3': 'subtitle',
    'room-vermilion-t3': 'subtitle',
    'room-tyrian-t3': 'subtitle',
    'room-orpiment-t3': 'subtitle',
    'room-prussian-t3': 'subtitle',
    'room-ultramarine-t19': 'subtitle',
    'room-vermilion-t19': 'subtitle',
    'room-tyrian-t19': 'subtitle',
    'room-orpiment-t19': 'subtitle',
    'room-prussian-t19': 'subtitle',
  },
  // by Codex gpt-6.1-sol (xhigh), 2026-10-23
  i18n: {
    zh: {
      name: "朱砂与钴蓝",
      description: "收藏五种历史颜料的博物馆藏库：Bodoni标题字、绒面托盘上倾倒成堆的颜料、标本表与账册，每间展室浸染一色。",
      tags: ["网站", "博物馆", "颜料", "色彩", "历史", "馆藏", "档案", "艺术史", "暗色", "刊物排版", "衬线字体"],
    },
    fr: {
      name: "Cinnabar & Smalt",
      description: "Une réserve muséale de cinq pigments historiques, avec des titres en Bodoni, des tas de pigments versés sur des plateaux de velours, des tableaux de spécimens et des registres, chaque salle baignant dans sa propre couleur.",
      tags: ["site web", "musée", "pigment", "couleur", "histoire", "collection", "archives", "histoire de l’art", "sombre", "éditorial", "caractères à empattements"],
    },
  },

  header: 'masthead',
  footer: 'colophon',
  pages: [
    { id: 'home', name: 'Vestibule', role: 'home', sections: ['vestibule', 'room-ultramarine'] },
    { id: 'reds', name: 'Vermilion & Tyrian', role: 'other', sections: ['room-vermilion', 'room-tyrian'] },
    { id: 'orpiment', name: 'Orpiment', role: 'other', sections: ['room-orpiment'] },
    { id: 'prussian', name: 'Prussian Blue', role: 'other', sections: ['room-prussian', 'register'] },
  ],
  links: {
    vestibule: 'home',
    'room-ultramarine': 'home',
    'room-vermilion': 'reds',
    'room-tyrian': 'reds',
    'room-orpiment': 'orpiment',
    'room-prussian': 'prussian',
    register: 'prussian',
  },
  crop: {},
  drop: [{ section: '^lights$' }],

  replace: [
    // the colophon credit goes; the drawings are pictures here, not a live canvas
    { from: / · DESIGNED & BUILT BY CLAUDE$/, to: '' },
    { from: 'GRAIN BY GRAIN, IN CANVAS', to: 'GRAIN BY GRAIN' },
    // a real museum: the painting is placed by its city instead
    { from: 'sits unfinished in the National Gallery', to: 'sits unfinished in London' },
    // an invented shelfmark of the vault itself, not a real manuscript's
    { from: 'BOLOGNESE MS. 214', to: 'VAULT MS. 214' },
    // the hosted Spectral and Fragment Mono have no Greek: the alpha is written out
    { from: 'α-HgS', to: 'alpha-HgS' },
    { from: 'α-cinnabar', to: 'alpha-cinnabar' },
  ],

  // original scroll depth (each room drenched once it fills the viewport) → our page and y
  compare: [
    { at: 0, page: 'home', y: 0, label: 'vestibule, lights up' },
    { at: 1000, page: 'home', y: 1000, label: 'room I, the mound' },
    { at: 2600, page: 'home', y: 2600, label: 'room I, quote and cards' },
    { at: 3500, page: 'reds', y: 29, label: 'room II' },
    { at: 8560, page: 'orpiment', y: 23, label: 'room IV, the light room' },
    { at: 13500, page: 'prussian', y: 2528, label: 'register' },
  ],

  notes: [
    'motion: every room (room-*) → scroll-theme for the drench once it can recolour fixed chrome and text (the site swaps the whole palette, page, ink, accent, lines, the masthead and the rail, over 1.1 s cubic-bezier(.55,.06,.28,.99) when a room crosses the viewport centre). Here each room is a band in its own world and the band blends from the room before over its first 130 px; the masthead takes the world of its page’s first room.',
    'motion: masthead and rail → fixed-backdrop (fixed on the site). The masthead room label swaps with the room (VAULT B3 → ROOM I · ULTRAMARINE …, 230 ms fade): label-swap is not built; it reads VAULT B3.',
    'motion: *-mound and vestibule-mini* → pour-grains when built (the grains fall from a spout cone and land base first, apex last, 1.7 s, then a spill apron). A wipe from the bottom stands in.',
    'motion: the lights-up overlay (black, fading 1.4 s cubic-bezier(.33,.12,.18,1) +0.15 s) is not carried; the vestibule rises in its order (.25/.40/.58/.74/.95 s).',
    'hover: rail chips scale to 1.35 and show the room name; specimens lift 6 px with a glow in their pigment; cards and ledger rows tint their border to the accent; register rows brighten. Specimens lift (hover-lift); the rest is not carried.',
    'not carried: the per-grain physics, the room label swap, the theme-color meta.',
  ],

  finish(t, { draft }) {
    const [home, reds, orpiment, prussian] = t.pages
    for (const page of t.pages) page.background = WORLDS.vault.bg.toLowerCase()
    const roomOfPage = { home: 'vault', reds: 'vermilion', orpiment: 'orpiment', prussian: 'prussian' }
    const pageOfRoom = { ultramarine: home, vermilion: reds, tyrian: reds, orpiment, prussian }

    // the rooms: a band in each world, blending from the one before; head, stage, prose,
    // marginalia, quote, cards and the corridor reveal as the site's .rv (12 px, .65 s)
    ROOMS.forEach((room, i) => {
      const page = pageOfRoom[room]
      const g = get(page, `room-${room}`)
      const w = WORLDS[room]
      const ghost = get(page, `room-${room}-t4`)
      // the italic numeral overhangs its box: room to its right so nothing clips it
      ghost.wrap = false
      ghost.width = Math.round((1400 - ghost.x) * 10) / 10
      ghost.align = 'left'
      const before = WORLDS[i ? ROOMS[i - 1] : 'vault']
      // a room that opens its page starts in its own world; one below another blends from it
      const first = page.elements[0] === g
      const blend = first ? 0 : 130 / g.height
      g.children.unshift({
        id: `room-${room}-band`,
        deco: 'ground',
        type: 'shape',
        shapeId: 'rect',
        x: 0,
        y: 0,
        width: 1440,
        height: g.height,
        rotation: 0,
        opacity: 1,
        fill: { type: 'linear', angle: 180, stops: [{ color: before.bg.toLowerCase(), offset: 0 }, { color: w.bg.toLowerCase(), offset: Math.round(blend * 1000) / 1000 }, { color: w.bg.toLowerCase(), offset: 1 }] },
        strokeWidth: 0,
      })
      const kids = () => g.children.filter((c) => c.type !== 'group' && c.id !== `room-${room}-band`)
      const inBox = (b, pad = 2) => kids().filter((c) => c.x >= b.x - pad && c.y >= b.y - pad && c.x + c.width <= b.x + b.width + pad && c.y + c.height <= b.y + b.height + pad).map((c) => c.id)
      const text = (n) => get(page, `room-${room}-t${n}`)
      // the room head: number, name, epithet, the ghosted numeral behind
      text(2).role = 'title'
      text(4).deco = 'ornament'
      // the stage: the velvet plate and the mound on its shelf, the specimen plate beside it
      const can = draft.report.canvases.find((c) => c.section === `room-${room}`)
      const sec = draft.sections.find((s) => s.key === `room-${room}`)
      const box = { x: can.x, y: Math.round((can.y - sec.y) * 10) / 10, width: can.width, height: can.height }
      const at = g.children.findIndex((c) => c.id === `room-${room}-b1-bottom`)
      g.children.splice(at, 0, ...velvet(`room-${room}-plate`, box, room), picture(`cinnabar-mound-${room}.webp`, { id: `room-${room}-mound`, ...box }))
      const mound = get(page, `room-${room}-mound`)
      animate(mound, 'wipe', { duration: 1700, delay: 150, order: 1, easing: 'settle', params: { from: 'bottom' } })
      // the formula's subscripts as runs of one text, which fits one line of the plate
      const formula = joinSubscripts(g, `room-${room}-t12`)
      formula.x = Math.round((formula.x + formula.width - 300) * 10) / 10
      formula.width = 300
      formula.height = 17
      formula.align = 'right'
      const plate = g.children.find((c) => c.type === 'shape' && Math.round(c.width) === 414)
      const spec = wrap(g, inBox(plate), { id: `room-${room}-spec` })
      reveal(spec, 2, 120)
      // prose and its margin notes, the quote, the three cards
      const lede = text(19)
      reveal(lede, 3)
      const quote = kids().find((c) => c.type === 'text' && c.fontSize === 28.8)
      const prose = kids().filter((c) => c.type === 'text' && c.x === 208 && c.y > lede.y && c.y < quote.y)
      prose.forEach((p, k) => reveal(p, 4, k * 60))
      const margin = kids().filter((c) => c.x >= 860 && c.y > lede.y + lede.height && c.y < quote.y).map((c) => c.id)
      reveal(wrap(g, margin, { id: `room-${room}-notes` }), 4, 120)
      const cite = kids().find((c) => c.type === 'text' && c.y > quote.y + quote.height - 4 && c.y < quote.y + quote.height + 40)
      reveal(wrap(g, [quote.id, cite.id], { id: `room-${room}-pull`, role: 'quote' }), 5)
      const cards = kids().filter((c) => c.type === 'shape' && Math.round(c.width) === 326)
      const row = cards.map((c, k) => wrap(g, inBox(c), { id: `room-${room}-card${k + 1}`, role: 'item' }))
      const set = wrap(g, row.map((c) => c.id), { id: `room-${room}-cards`, role: 'collection' })
      set.children.forEach((c, k) => reveal(c, 6, k * 90))
      // the corridor to the next room
      const rest = kids().filter((c) => c.y > set.y + set.height).map((c) => c.id)
      if (rest.length) reveal(wrap(g, rest, { id: `room-${room}-corridor` }), 7)
    })

    // the vestibule: lights up, then the eyebrow, the name, the lede, the tray and the hint
    // rise 14 px in turn (.25 / .40 / .58 / .74 / .95 s, .8 s, the site's ease-out)
    const vest = get(home, 'vestibule')
    get(home, 'vestibule-t2').role = 'title'
    const rise = (el, order, delay) => animate(el, 'rise', { duration: 800, delay, order, easing: 'settle', params: { distance: 14 } })
    rise(get(home, 'vestibule-t1'), 1, 250)
    rise(wrap(vest, ['vestibule-t2'], { id: 'vestibule-name' }), 2, 150)
    const lede = get(home, 'vestibule-t3')
    lede.x -= 14
    lede.width += 28
    rise(lede, 3, 180)
    // the tray: five specimen plates with their minis, a tag under each, on one shelf
    const tray = []
    draft.report.canvases.filter((c) => c.section === 'vestibule').forEach((c, i) => {
      const room = ROOMS[i]
      const box = { x: c.x, y: c.y, width: c.width, height: c.height }
      vest.children.push(...velvet(`vestibule-mini${i + 1}-plate`, box, room), picture(`cinnabar-mini-${room}.webp`, { id: `vestibule-mini${i + 1}`, ...box }))
      const tags = [4, 5, 6].map((n) => `vestibule-t${n + i * 3}`)
      const s = wrap(vest, [`vestibule-mini${i + 1}-plate-bg`, `vestibule-mini${i + 1}-plate-vignette`, `vestibule-mini${i + 1}-plate-shelf`, `vestibule-mini${i + 1}-plate-edge`, `vestibule-mini${i + 1}-plate-shadow1`, `vestibule-mini${i + 1}-plate-shadow2`, `vestibule-mini${i + 1}-plate-shadow3`, ...(room === 'tyrian' ? [`vestibule-mini${i + 1}-plate-glass`] : []), `vestibule-mini${i + 1}`, ...tags], { id: `vestibule-specimen${i + 1}`, role: 'item' })
      s.link = { page: pageOfRoom[room].id, ...(room === 'ultramarine' || room === 'tyrian' ? { element: `room-${room}` } : {}) }
      animate(s, 'hover-lift', { trigger: 'hover', duration: 300 })
      tray.push(s.id)
    })
    const shelf = wrap(vest, [...tray, 'vestibule-b1-bottom'], { id: 'vestibule-tray', role: 'collection' })
    rise(shelf, 4, 160)
    shelf.children.filter((c) => c.type === 'group').forEach((s, i) => {
      const mini = s.children.find((c) => c.type === 'image')
      animate(mini, 'wipe', { duration: 1700, delay: 450 + i * 190, order: 5, easing: 'settle', params: { from: 'bottom' } })
    })
    rise(wrap(vest, ['vestibule-t19', 'vestibule-t20'], { id: 'vestibule-hint' }), 6, 210)

    // the written-out alpha needs a wider cell
    const alpha = get(reds, 'room-vermilion-t10')
    alpha.x -= 48
    alpha.width += 48

    // the register and its notes
    const reg = get(prussian, 'register')
    for (const c of [...reg.children]) if (reg.children.includes(c) && /^register-t\d+$/.test(c.id)) joinSubscripts(reg, c.id)
    get(prussian, 'register-t2').role = 'heading'
    const tableIds = reg.children.filter((c) => c.y >= 285 && c.y < 525).map((c) => c.id)
    reveal(wrap(reg, tableIds, { id: 'register-table' }), 20)

    // masthead and rail stay on the screen; each page's masthead takes its first room's world
    for (const page of t.pages) {
      const w = WORLDS[roomOfPage[page.id]]
      const head = get(page, 'masthead')
      const col = (id, c) => (get(page, id).color = c.toLowerCase())
      get(page, 'masthead-b1').fill = rgba(w.bg, 0.78)
      get(page, 'masthead-b1-bottom').stroke = w.line
      col('masthead-t1', w.ink)
      col('masthead-t1-r3', w.ink)
      col('masthead-t1-r2', w.accentInk)
      col('masthead-t2', w.accentInk)
      col('masthead-t2-r2', w.muted)
      animate(head, 'fixed-backdrop', { trigger: 'scroll', duration: 1000, params: { span: 'page' } })
      // the rail of five chips, fixed at the left edge halfway down the screen
      const sec = draft.sections.find((s) => s.key === 'rail')
      const chips = draft.elements.filter((e) => e.section === 'rail').map((e) => structuredClone(e.el))
      const x0 = Math.min(...chips.map((c) => c.x)) - 4
      const y0 = Math.min(...chips.map((c) => c.y)) - 4
      const rail = {
        id: 'rail',
        role: 'nav',
        type: 'group',
        x: x0,
        y: y0,
        width: Math.max(...chips.map((c) => c.x + c.width)) - x0 + 4,
        height: Math.max(...chips.map((c) => c.y + c.height)) - y0 + 4,
        rotation: 0,
        opacity: 1,
        children: chips.map((c, i) => ({
          ...c,
          // the room the page opens with is the current one: larger, ringed in the ink
          ...(ROOMS[i] === roomOfPage[page.id]
            ? { x: c.x - x0 - 3.4, y: c.y - y0 - 3.4, width: 21.8, height: 21.8, shadow: { x: 0, y: 0, blur: 0, spread: 5, color: rgba(w.ink, 0.22) } }
            : { x: c.x - x0, y: c.y - y0, shadow: { x: 0, y: 0, blur: 0, spread: 1, color: 'rgba(0, 0, 0, 0.3)' } }),
          link: { page: pageOfRoom[ROOMS[i]].id, ...(['ultramarine', 'tyrian'].includes(ROOMS[i]) ? { element: `room-${ROOMS[i]}` } : {}) },
        })),
      }
      void sec
      animate(rail, 'fixed-backdrop', { trigger: 'scroll', duration: 1000, params: { span: 'page' } })
      page.elements.splice(page.elements.indexOf(head), 0, rail)
    }
    // the brand goes home; the corridor doorplates to the next room
    everywhere(t, 'masthead-t1', (el) => (el.link = { page: 'home' }))
    // the footer
    everywhere(t, 'colophon', (g) => reveal(wrap(g, g.children.filter((c) => c.type === 'text').map((c) => c.id), { id: 'colophon-lines' }), 40))
  },
}

/**
 * A chemical formula the extract split into runs (its <sub> digits are smaller): one text
 * again, with subscript digits.
 */
function joinSubscripts(group, id) {
  const base = group.children.find((c) => c.id === id)
  const parts = group.children.filter((c) => c.id === id || c.id.startsWith(`${id}-r`)).sort((a, b) => a.x - b.x)
  if (parts.length < 2) return base
  const x1 = Math.max(...parts.map((p) => p.x + p.width))
  // the small runs' digits as subscript digits (a template run takes no baseline)
  const sub = (text) => text.replace(/[0-9]/g, (d) => String.fromCharCode(0x2080 + Number(d)))
  base.text = parts.map((p) => (p.fontSize < base.fontSize ? sub(p.text) : p.text)).join('')
  delete base.paragraphs
  base.x = Math.min(...parts.map((p) => p.x))
  base.width = Math.round((x1 - base.x) * 10) / 10
  group.children = group.children.filter((c) => c === base || !parts.includes(c))
  return base
}

/** the site's .rv: rise 12 px and fade in, .65 s, ease-out */
function reveal(el, order, delay = 0) {
  return animate(el, 'rise', { duration: 650, delay, order, easing: 'settle', params: { distance: 12 } })
}

function rgba(hex, a) {
  const n = parseInt(hex.slice(1), 16)
  return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${a})`
}

/**
 * The velvet specimen plate under a mound (the site's Mound.paintPlate): a dark gradient
 * with a vignette, the shelf floor and its lit edge, the cast shadow, and Tyrian's watch glass.
 */
function velvet(id, box, room) {
  const { x, y, width: W, height: H } = box
  const spec = { ultramarine: [0.165, 0.42], vermilion: [0.195, 0.48], tyrian: [0.052, 0.095], orpiment: [0.175, 0.44], prussian: [0.225, 0.55] }[room]
  let halfW = spec[0] * W * 2
  if (room === 'tyrian') halfW = Math.max(halfW, 18)
  const y0 = H * 0.86
  const cx = W / 2
  const r = (n) => Math.round(n * 10) / 10
  const shape = (sid, b, extra) => ({ id: `${id}-${sid}`, deco: 'card', type: 'shape', shapeId: 'rect', x: r(x + b.x), y: r(y + b.y), width: r(b.width), height: r(b.height), rotation: 0, opacity: 1, strokeWidth: 0, ...extra })
  const out = [
    shape('bg', { x: 0, y: 0, width: W, height: H }, { fill: { type: 'linear', angle: 180, stops: [{ color: '#1c191e', offset: 0 }, { color: '#0f0d11', offset: 1 }] } }),
    shape('vignette', { x: 0, y: 0, width: W, height: H }, { fill: { type: 'radial', angle: 0, stops: [{ color: 'rgba(0, 0, 0, 0)', offset: 0.3 }, { color: 'rgba(0, 0, 0, 0.42)', offset: 1 }] } }),
    shape('shelf', { x: 0, y: y0, width: W, height: H - y0 }, { fill: 'rgba(0, 0, 0, 0.22)' }),
    shape('edge', { x: 0, y: y0, width: W, height: 1 }, { fill: 'rgba(255, 255, 255, 0.055)' }),
  ]
  ;[[1.5, 0.16], [1.2, 0.2], [0.95, 0.26]].forEach(([rx, a], i) => {
    const w = halfW * rx + 6
    const h = 5.5 + rx * 2
    // the canvas clips its shadows at the plate's edges
    const left = Math.max(0, cx + halfW * 0.18 - w)
    const right = Math.min(W, cx + halfW * 0.18 + w)
    out.push(shape(`shadow${i + 1}`, { x: left, y: y0 + 2 - h, width: right - left, height: h * 2 }, { shapeId: 'circle', fill: `rgba(0, 0, 0, ${a})` }))
  })
  if (room === 'tyrian') {
    const rx = Math.max(halfW * 3.4, W * 0.13)
    out.push(shape('glass', { x: cx - rx, y: y0 - rx * 0.16, width: rx * 2, height: rx * 0.32 }, { shapeId: 'circle', fill: 'transparent', stroke: 'rgba(255, 255, 255, 0.13)', strokeWidth: 1.2, strokeStyle: 'solid' }))
  }
  return out
}
