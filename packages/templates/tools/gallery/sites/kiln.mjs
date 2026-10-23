// SPDX-License-Identifier: MIT
// TheGallery/kiln → website-kiln-tg27: the import's decisions for this site
// (docs/spec/template-semantics.md, Imported website templates; README.md, The plan file).
import { animate, everywhere, get, picture, wrap } from '../kit.mjs'
import { kids, remove, setText, shape, text } from './_g4.mjs'

// the throw: the site's caption windows and morph segments over the pinned progress
const CAPTIONS = [
  { id: 'wheel-s1', ids: ['wheel-t4', 'wheel-t4-r2', 'wheel-t5'], at: 0.115 },
  { id: 'wheel-s2', ids: ['wheel-t6', 'wheel-t6-r2', 'wheel-t7'], at: 0.285 },
  { id: 'wheel-s3', ids: ['wheel-t8', 'wheel-t8-r2', 'wheel-t9'], at: 0.455 },
  { id: 'wheel-s4', ids: ['wheel-t10', 'wheel-t10-r2', 'wheel-t11'], at: 0.625 },
  { id: 'wheel-s5', ids: ['wheel-t12', 'wheel-t12-r2', 'wheel-t13'], at: 0.8 },
  { id: 'wheel-coda', ids: ['wheel-t14', 'wheel-t15', 'wheel-b1-bottom', 'wheel-t16', 'wheel-t17'], at: 0.925 },
]
// the captions' place: moved up 393 px, above the hero (the site has them where the hero
// was, which it covers)
const CAPTION_DY = -393
const FRAMES = [
  [0.12, 0.27],
  [0.29, 0.44],
  [0.46, 0.61],
  [0.63, 0.79],
  [0.81, 0.9],
]
const VESSELS = ['jar', 'bottle', 'moon-jar', 'tea-bowl', 'vase', 'pitcher']
const GLAZES = ['ash', 'celadon', 'tenmoku', 'shino']

const reveal = (el, order, delay = 0) =>
  animate(el, 'rise', { duration: 750, delay, order, easing: 'settle', params: { distance: 18 } })

export default {
  // the throwing stage as the site pins it (one viewport, captions stacked where they swap)
  prepare: `
    const s = document.createElement('style')
    s.textContent = \`
      body.reduced .throw{height:100vh!important}
      body.reduced .throw__sticky{position:relative!important;height:100vh!important;min-height:0!important}
      body.reduced .throw__overlay{position:absolute!important;inset:0!important;padding:0!important}
      body.reduced .seg{position:absolute!important;padding:0!important;max-width:26rem!important}
      body.reduced .hero{max-width:33rem!important}
      body.reduced .gauge{display:flex!important}
      body.reduced .cue{display:block!important}\`
    document.head.append(s)`,

  name: 'Kiln',
  author: 'Opus 5.5 xhigh',
  description:
    'A wood-fired stoneware studio in the Blue Ridge: a pot thrown on the wheel chapter by chapter as you scroll, ash-glazed vessels, glaze test tiles, a 72-hour firing chart and workshops, in serif and mono on pale slip.',
  tags: [
    'website',
    'pottery',
    'ceramics',
    'stoneware',
    'craft',
    'studio',
    'kiln',
    'workshop',
    'handmade',
    'portfolio',
    'minimal',
  ],
  styles: ['wabi-sabi', 'japandi'],
  looks: ['negative-space', 'material-study'],
  // display type the role inference takes for body or UI text (AUTHORING.md, Web type scale)
  roles: {
    'why-t5': 'stat',
  },
  // by Codex gpt-6.1-sol (xhigh), 2026-10-23
  i18n: {
    zh: {
      name: "窑火陶艺",
      description: "蓝岭柴烧炻器工坊：陶罐随滚动逐章拉坯成形，另有灰釉器皿、试釉片、72小时烧成曲线和工作坊，浅色化妆土底配衬线与等宽字。",
      tags: ["网站", "陶艺", "陶瓷", "炻器", "手工艺", "工作室", "陶窑", "工作坊", "手工制作", "作品集", "极简"],
    },
    fr: {
      name: "Kiln",
      description: "Un atelier de grès cuit au feu de bois dans le massif des Blue Ridge : un pot tourné chapitre après chapitre au fil du défilement, des pièces à glaçure de cendre, des plaquettes d’essai d’émail, une courbe de cuisson de 72 heures et des stages, en caractères à empattements et à chasse fixe sur un engobe pâle.",
      tags: ["site web", "poterie", "céramique", "grès", "artisanat", "studio", "four", "atelier pratique", "fait main", "portfolio", "minimaliste"],
    },
  },

  header: 'site-head',
  footer: 'visit',
  pages: [
    { id: 'home', name: 'The wheel', role: 'home', sections: ['wheel', 'why'] },
    { id: 'vessels', name: 'Vessels', role: 'work', sections: ['work', 'glazes'] },
    { id: 'firing', name: 'The firing', role: 'services', sections: ['firing', 'workshops'] },
  ],
  links: { top: 'home', work: 'vessels', glazes: 'vessels', firing: 'firing', workshops: 'firing', visit: 'home', why: 'home' },
  crop: {},
  drop: [
    'page-b1',
    'page-t1',
    // the hover underlines (background-image at 0 % size) came out as filled boxes
    ...[1, 2, 3, 4, 5].map((n) => `site-head-b${n}`),
    'workshops-b3',
    'workshops-b6',
    'workshops-b9',
    'workshops-b12',
    // the vessels and glaze tiles are pictures (assets/src/kiln-*.html): their partial shapes go
    { section: '^work$', type: '^shape$', svg: 'true' },
    { section: '^glazes$', id: '^glazes-b\\d+$' },
  ],

  replace: [
    { from: 'studio@kiln-bakersville.com', to: 'studio@kiln.example' },
    { from: '1480 Flat Rock Road', to: '40 Kilnsmoke Hollow Road' },
    { from: 'Bakersville, North Carolina 28705', to: 'Bakersville, North Carolina' },
    { from: 'Field & Fen in Asheville', to: 'the Laurel Fork craft shop in Asheville' },
    // trade names in the glaze recipes become the generic materials
    { from: 'custer feldspar 35', to: 'potash feldspar 35' },
    { from: 'alberta slip 85', to: 'iron-rich slip clay 85' },
    { from: 'epk 15', to: 'kaolin 15' },
    // the hosted Spline Sans Mono has no Greek: the cone mark is written out
    { from: 'Δ10', to: 'C10' },
  ],

  compare: [
    { at: 0, page: 'home', y: 0, label: 'the lump on the wheel' },
    { at: 2525, page: 'home', y: 0, label: 'pulled (61 %; ours: the end of the throw)' },
    { at: 5040, page: 'home', y: 900, label: 'philosophy' },
    { at: 5900, page: 'vessels', y: 60, label: 'the work' },
    { at: 7300, page: 'vessels', y: 1461, label: 'glazes' },
    { at: 8400, page: 'firing', y: 140, label: 'the firing' },
    { at: 9990, page: 'firing', y: 1725, label: 'workshops' },
    { at: 11084, page: 'firing', y: 2819, label: 'visit' },
  ],

  notes: [
    'motion: home/wheel → pin-scrub, 4.6 viewports (the site’s 560vh track): the hero home/wheel-hero fades as the pin starts (scroll-fade), the pot frames home/wheel-pot1..5 cross-fade in the site’s morph segments (0.12–0.27, 0.29–0.44, 0.46–0.61, 0.63–0.79, 0.81–0.90) and cover the cue, each caption wheel-s1..s5 and wheel-coda rises in at its window on a backing cut from its frame that hides the caption before, the rail ticks wheel-tick1..5 light in turn and the rpm reads 25 → 2 (scroll-value).',
    'pictures: kiln-pot-0..5 are the site’s three.js lathe (six profiles blended by progress, throwing rings, wobble, matcap clay, slip-marked wheel head) ported to raw WebGL at p = 0, 0.27, 0.44, 0.61, 0.79 and 1, the wheel at rest; the in-between morph is a cross-fade.',
    'not carried: the wheel spinning and the pot leaning with the pointer, the throwing-ring shimmer, the cue line’s 2.4 s drop loop and the cue hiding at 2 % (it goes under the second frame), the header turning dark over the firing band, the firing chart’s crosshair tooltip.',
    'motion: site-head → fixed-backdrop with the site’s scrolled backing (rgba(227,225,219,.88)) always on.',
    'static: exports and thumbnails show the end of the throw (the finished pot, the coda caption, every rail tick lit) under the hero, which is not faded at rest; the captions sit above the hero’s place (the site has them where the hero was).',
    'content: the glaze recipes name generic materials (potash feldspar, iron-rich slip clay, kaolin) instead of the trade names; the shop in Asheville, the street and the e-mail are invented.',
  ],

  finish(t, { draft }) {
    const [home, vessels, firing] = t.pages
    for (const page of t.pages) page.background = '#e3e1db'

    // ---- header: fixed, on the site's scrolled backing; nav underlines on hover
    everywhere(t, 'site-head', (g, page) => {
      g.children.unshift(shape('site-head-bg', { x: 0, y: 0, width: 1440, height: 75 }, { fill: 'rgba(227, 225, 219, 0.88)', deco: 'ground' }))
      g.children.splice(1, 0, shape('site-head-rule', { x: 0, y: 74, width: 1440, height: 1 }, { fill: 'rgba(38, 34, 28, 0.09)', deco: 'divider' }))
      animate(g, 'fixed-backdrop', { trigger: 'scroll', duration: 1000, order: 0, params: { span: 'page' } })
      for (const c of g.children) if (c.type === 'text' && c.link && c.id !== 'site-head-t1') animate(c, 'hover-underline', { trigger: 'hover', duration: 300 })
      // nav items whose section is not at the top of its page link to the section
      const to = { 'site-head-t3': ['vessels', 'glazes'], 'site-head-t5': ['firing', 'workshops'], 'site-head-t6': [page.id, 'visit'] }
      for (const c of g.children) if (to[c.id]) c.link = { page: to[c.id][0], element: to[c.id][1] }
    })

    // ---- the throwing stage
    const wheel = get(home, 'wheel')
    remove(home, 'wheel-p1')
    const frames = [0, 1, 2, 3, 4, 5].map((i) =>
      picture(`kiln-pot-${i}.webp`, { id: `wheel-pot${i}`, x: 0, y: 0, width: 1440, height: 900 }),
    )
    frames[0].role = 'picture'
    const cue = wrap(wheel, ['wheel-p2', 'wheel-t24'], { id: 'wheel-cue' })
    wheel.children = wheel.children.filter((c) => c !== cue)
    const gaugeIds = [...kids(wheel, /^wheel-b[2-6]-right$/), ...kids(wheel, /^wheel-t(1[89]|2[0-3])(-r2)?$/)]
    const gauge = wrap(wheel, gaugeIds, { id: 'wheel-gauge' })
    wheel.children = wheel.children.filter((c) => c !== gauge)
    get(home, 'wheel-t2').role = 'title'
    get(home, 'wheel-t2').width = 600
    // the accent word as its own text (a template run takes no colour or italic); in the
    // hosted Sorts Mill Goudy "Finished by " is 366.8 px wide at 70.6 px
    const h1 = setText(get(home, 'wheel-t2'), 'Thrown by hand.\nFinished by')
    const lineBox = h1.lineHeight * h1.fontSize
    const fireWord = { ...structuredClone(h1), id: 'wheel-t2-fire', role: 'title', text: 'fire.', italic: true, color: '#77351d' }
    Object.assign(fireWord, { x: h1.x + 366.8, y: h1.y + lineBox, width: 240, height: Math.round(lineBox * 10) / 10 })
    wheel.children.splice(wheel.children.indexOf(h1) + 1, 0, fireWord)
    const hero = wrap(wheel, ['wheel-t1', 'wheel-t2', 'wheel-t2-fire', 'wheel-t3'], { id: 'wheel-hero' })
    wheel.children = wheel.children.filter((c) => c !== hero)
    // each caption on a backing cut from the frame it settles on (the same pixels), which
    // hides the caption before it
    // (above the hero's place, not below it as on the site, so both read at rest)
    const BOX = { x: 56, y: 7, width: 560, height: 400 }
    const caps = CAPTIONS.map(({ id, ids }, i) => {
      const g = wrap(wheel, ids, { id })
      for (const c of g.children) {
        c.x += g.x - BOX.x
        c.y += g.y - BOX.y + CAPTION_DY
      }
      Object.assign(g, BOX)
      const ground = picture(`kiln-pot-${Math.min(i + 1, 5)}.webp`, { id: `${id}-ground`, x: 0, y: 0, width: BOX.width, height: BOX.height }, {
        stretch: { l: BOX.x / 1440, t: BOX.y / 900, r: 1 - (BOX.x + BOX.width) / 1440, b: 1 - (BOX.y + BOX.height) / 900 },
      })
      delete ground.role
      ground.deco = 'ground'
      g.children.unshift(ground)
      wheel.children = wheel.children.filter((c) => c !== g)
      return g
    })
    const lit = [0, 1, 2, 3, 4].map((i) => {
      const tick = gauge.children.find((c) => c.id === `wheel-t${18 + i}`)
      const rule = gauge.children.find((c) => c.id === `wheel-b${2 + i}-right`)
      const g = {
        id: `wheel-tick${i + 1}`,
        type: 'group',
        x: Math.min(tick.x, rule.x),
        y: Math.min(tick.y, rule.y),
        width: Math.max(tick.x + tick.width, rule.x + rule.width) - Math.min(tick.x, rule.x),
        height: Math.max(tick.y + tick.height, rule.y + rule.height) - Math.min(tick.y, rule.y),
        rotation: 0,
        opacity: 1,
        children: [],
      }
      for (const src of [rule, tick]) g.children.push({ ...structuredClone(src), id: `${src.id}-on`, x: src.x - g.x, y: src.y - g.y, opacity: 1, ...(src.type === 'text' ? { color: '#77351d' } : { stroke: '#77351d' }) })
      return g
    })
    for (const c of gauge.children) if (/^wheel-(t(1[89]|2[0-2])|b[2-6]-right)$/.test(c.id)) c.opacity = 0.55
    gauge.children.push(...lit)
    const rpm = gauge.children.find((c) => c.id === 'wheel-t23')
    setText(rpm, '2')
    Object.assign(rpm, { align: 'right', x: rpm.x - 20, width: 40 })
    const unit = gauge.children.find((c) => c.id === 'wheel-t23-r2')
    unit.x = rpm.x + rpm.width + 4
    // the hero over the throw: it fades as the pin starts (the site covers it with the
    // frames), so a still shows the finished pot under the headline
    wheel.children = [frames[0], cue, ...frames.slice(1), gauge, ...caps, hero, ...wheel.children]

    animate(wheel, 'pin-scrub', { trigger: 'scroll', duration: 1000, order: 1, params: { length: 4.6 } })
    const scrub = (el, of, from, to, order, extra = {}) =>
      animate(el, 'scroll-scrub', { trigger: 'scroll', duration: 1000, order, params: { of, from, to, ...extra } })
    FRAMES.forEach(([a, b], i) => scrub(frames[i + 1], 'fade', a, b, 2 + i))
    CAPTIONS.forEach(({ at }, i) => scrub(caps[i], 'rise', at, at + 0.03, 8 + i, { 'of.distance': 16 }))
    lit.forEach((g, i) => scrub(gauge.children.find((c) => c.id === g.id), 'fade', CAPTIONS[i].at, CAPTIONS[i].at + 0.02, 14 + i))
    animate(hero, 'scroll-fade', { trigger: 'scroll', duration: 1000, order: 7, params: { opacity: 0, scale: 1, y: -40, over: 0.5 } })
    animate(rpm, 'scroll-value', { trigger: 'scroll', duration: 1000, order: 19, params: { from: 25 } })
    // the load: the canvas fades up, the hero rises in three steps
    animate(frames[0], 'fade', { duration: 1200, delay: 200, order: 20, easing: 'settle' })
    const rise = (id, dur, delay, order) => animate(get(home, id), 'rise', { duration: dur, delay, order, easing: 'settle', params: { distance: 14 } })
    rise('wheel-t1', 900, 150, 21)
    rise('wheel-t2', 1000, 200, 22)
    rise('wheel-t2-fire', 1000, 200, 22)
    rise('wheel-t3', 1000, 250, 23)
    animate(cue, 'fade', { duration: 600, delay: 400, order: 24 })

    // ---- philosophy
    const why = get(home, 'why')
    reveal(get(home, 'why-t1'), 30)
    // the accent word after its space in our metrics: "The kiln has " is 354.2 px in the
    // hosted face at 64 px (the site's ends 6 px sooner)
    const whyAccent = get(home, 'why-t2-r2')
    Object.assign(whyAccent, { x: get(home, 'why-t2').x + 354.2, italic: true, color: '#77351d' })
    reveal(wrap(why, ['why-t2', 'why-t2-r2'], { id: 'why-title' }), 31)
    reveal(get(home, 'why-t3'), 32)
    reveal(get(home, 'why-t4'), 33)
    reveal(wrap(why, kids(why, /^why-(b[1-3]-top|t([5-9]|10))$/), { id: 'why-facts' }), 34)

    // ---- the work: the vessels are pictures; captions as the site's, collected flags native
    const work = get(vessels, 'work')
    reveal(get(vessels, 'work-t1'), 40)
    reveal(get(vessels, 'work-t2'), 41)
    reveal(get(vessels, 'work-t3'), 42)
    const sec = draft.sections.find((s) => s.key === 'work')
    const svgs = draft.svgs.filter((s) => s.section === 'work')
    const caption = [
      ['work-t4', 'work-t5', 'work-t6'],
      ['work-t7', 'work-t8', 'work-t9'],
      ['work-t10', 'work-t11', 'work-t12', 'work-b1'],
      ['work-t13', 'work-t14', 'work-t15'],
      ['work-t16', 'work-t17', 'work-t18'],
      ['work-t19', 'work-t20', 'work-t21', 'work-b2'],
    ]
    for (const [i, name] of VESSELS.entries()) {
      const s = svgs[i]
      const pic = picture(`kiln-${name}.webp`, { id: `work-${name}`, x: s.x, y: s.y - sec.y, width: s.width, height: s.height })
      work.children.push(pic)
      // a collected piece: its name in the caption serif, the flag as its own label
      if (caption[i].includes('work-b1') || caption[i].includes('work-b2')) {
        const nameEl = setText(get(vessels, caption[i][0]), i === 2 ? 'Moon jar' : 'Pitcher')
        const like = get(vessels, 'work-t4')
        Object.assign(nameEl, { fontFamily: like.fontFamily, fontSize: like.fontSize, fontWeight: like.fontWeight, color: like.color, height: like.height, lineHeight: like.lineHeight, letterSpacing: like.letterSpacing, align: 'right', width: 140, x: nameEl.x + 160 - 140 - 4 })
        delete nameEl.textTransform
        const flag = get(vessels, caption[i][3])
        nameEl.x = flag.x - 150
        nameEl.y = flag.y - 9
        nameEl.width = 144
        work.children.push(
          text(`${flag.id}-label`, { x: flag.x, y: flag.y + 2, width: flag.width, height: 14 }, 'collected', {
            fontFamily: 'Hanken Grotesk',
            fontSize: 9.3,
            fontWeight: 600,
            color: '#e3e1db',
            align: 'center',
            letterSpacing: 0.12,
            textTransform: 'uppercase',
            lineHeight: 1.5,
          }),
        )
        caption[i].push(`${flag.id}-label`)
      }
      const piece = wrap(work, [`work-${name}`, ...caption[i]], { id: `work-piece${i + 1}`, role: 'item' })
      reveal(piece, 43 + i, i % 3 ? 60 : 0)
      animate(get(vessels, `work-${name}`), 'hover-lift', { trigger: 'hover', duration: 350 })
    }
    reveal(get(vessels, 'work-t22'), 49)

    // ---- the glazes: the test tiles are pictures, lifting on hover
    const gl = get(vessels, 'glazes')
    reveal(get(vessels, 'glazes-t1'), 50)
    reveal(get(vessels, 'glazes-t2'), 51)
    reveal(get(vessels, 'glazes-t3'), 52)
    const tileText = [
      ['glazes-t4', 'glazes-t5', 'glazes-t6', 'glazes-t7'],
      ['glazes-t8', 'glazes-t9', 'glazes-t10', 'glazes-t11'],
      ['glazes-t12', 'glazes-t13', 'glazes-t14', 'glazes-t15'],
      ['glazes-t16', 'glazes-t17', 'glazes-t18', 'glazes-t19'],
    ]
    // the recipes that now take two lines push their notes down, as the others
    get(vessels, 'glazes-t15').y = get(vessels, 'glazes-t11').y
    for (const [i, k] of GLAZES.entries()) {
      const name = get(vessels, tileText[i][0])
      const pic = picture(`kiln-glaze-${k}.webp`, { id: `glazes-${k}`, x: name.x, y: name.y - 308, width: 235, height: 294 }, { shadow: { x: 0, y: 10, blur: 22, color: 'rgba(38, 34, 28, 0.28)' }, radius: 6 })
      gl.children.push(pic)
      get(vessels, tileText[i][2]).width = 235
      const tile = wrap(gl, [`glazes-${k}`, ...tileText[i]], { id: `glazes-tile${i + 1}`, role: 'item' })
      reveal(tile, 53 + i, i ? 60 : 0)
      animate(pic, 'hover-lift', { trigger: 'hover', duration: 350 })
    }

    // ---- the firing: dark band, the line draws and the witness cones bend as it passes
    const fire = get(firing, 'firing')
    reveal(get(firing, 'firing-t1'), 60)
    reveal(get(firing, 'firing-t2'), 61)
    reveal(get(firing, 'firing-t3'), 62)
    const line = get(firing, 'firing-s19')
    line.strokeWidth = 2.5
    line.strokeGradient = {
      type: 'linear',
      angle: 180,
      stops: [
        { color: '#f4d08a', offset: 0 },
        { color: '#e09a4e', offset: 0.45 },
        { color: '#8c2f1b', offset: 1 },
      ],
    }
    const chartIds = kids(fire, /^firing-(x\d+|s\d+)$/)
    const chart = wrap(fire, chartIds, { id: 'firing-chart' })
    reveal(chart, 63)
    animate(line, 'draw-on', { duration: 2600, delay: 100, order: 64, easing: 'settle', params: { fill: 0 } })
    animate(get(firing, 'firing-s18'), 'fade', { duration: 1600, delay: 0, order: 65 })
    const hours = [29, 36, 45, 57, 67]
    let prev = 0
    hours.forEach((h, i) => {
      const at = 400 + (h / 72) * 2200
      animate(get(firing, `firing-s${20 + i}`), 'needle-sweep', { duration: 700, delay: Math.round(at - prev), order: 66 + i, params: { from: -40, pivot: 'bottom', damping: 0.9 } })
      prev = at
    })
    reveal(get(firing, 'firing-t4'), 71)
    const log = kids(fire, /^firing-t([5-9]|1[0-8])$/)
    // each entry beside its hour, as the site's two-column list
    for (let i = 1; i < log.length; i += 2) Object.assign(get(firing, log[i]), { x: 291, width: 637 })
    for (let i = 0; i < 7; i++) {
      const rule = kids(fire, new RegExp(`^firing-b${3 + i}-top$`))
      const row = wrap(fire, [...rule, log[i * 2], log[i * 2 + 1]], { id: `firing-log${i + 1}`, role: 'item' })
      reveal(row, 72 + i, i ? 40 : 0)
    }

    // ---- workshops
    const shops = get(firing, 'workshops')
    reveal(get(firing, 'workshops-t1'), 80)
    reveal(get(firing, 'workshops-t2'), 81)
    reveal(get(firing, 'workshops-t3'), 82)
    const rows = [
      ['workshops-b2-top', 'workshops-t4', 'workshops-t5', 'workshops-t6', 'workshops-t7', 'workshops-t8', 'workshops-b4', 'workshops-t9'],
      ['workshops-b5-top', 'workshops-t10', 'workshops-t11', 'workshops-t12', 'workshops-t13', 'workshops-t14', 'workshops-b7', 'workshops-t15'],
      ['workshops-b8-top', 'workshops-t16', 'workshops-t17', 'workshops-t18', 'workshops-t19', 'workshops-t20', 'workshops-b10', 'workshops-t21'],
      ['workshops-b11-top', 'workshops-t22', 'workshops-t23', 'workshops-t24', 'workshops-t25', 'workshops-t26', 'workshops-b13', 'workshops-t27'],
    ]
    rows.forEach((ids, i) => {
      // the class name sits on its own line above the description
      const title = get(firing, ids[4])
      title.text = title.text.trim()
      delete title.paragraphs
      title.height = 34
      animate(title, 'hover-underline', { trigger: 'hover', duration: 300 })
      reveal(wrap(shops, ids, { id: `workshops-row${i + 1}`, role: 'item' }), 83 + i, i ? 50 : 0)
    })
    reveal(get(firing, 'workshops-t28'), 87)

    // ---- the visit footer, on every page
    everywhere(t, 'visit', (g) => {
      const at = (id) => g.children.find((c) => c.id === id)
      reveal(at('visit-t1'), 90)
      reveal(at('visit-t2'), 91)
      const cols = [
        ['visit-t3', 'visit-t4'],
        ['visit-t5', 'visit-t6'],
        ['visit-b2-bottom', 'visit-b3-bottom', 'visit-t7', 'visit-t8'],
      ]
      cols.forEach((ids, i) => reveal(wrap(g, ids, { id: `visit-col${i + 1}` }), 92 + i, i ? 60 : 0))
      const mail = g.children.find((c) => c.id === 'visit-col3').children.find((c) => c.id === 'visit-t7')
      mail.link = { url: 'mailto:studio@kiln.example' }
    })
    for (const page of t.pages)
      for (const { id } of [{ id: 'workshops-t28' }])
        try {
          const n = get(page, id)
          if (n.link?.url?.startsWith('mailto:')) n.link = { url: 'mailto:studio@kiln.example' }
        } catch {
          /* only the firing page has the note */
        }
  },
}
