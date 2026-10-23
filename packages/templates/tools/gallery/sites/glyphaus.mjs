// SPDX-License-Identifier: MIT
// TheGallery/glyphaus → website-glyphaus-tg18: the import's decisions for this site
// (docs/spec/template-semantics.md, Imported website templates; README.md, The plan file).
import { animate, everywhere, get, walk, wrap } from '../kit.mjs'

const ULTRA = '#2b1fe0'

// the site's faces are real OFL families renamed (docs/spec/fonts.md, TheGallery families)
const FACES = { Archivo: 'Anybody', 'IBM Plex Mono': 'Recursive', Playfair: 'Playfair' }

/** the axes the prepare script wrote into a class: `fv--wght-170--wdth-68` */
function axesOf(cls = '') {
  const m = /fv--(\S+)/.exec(cls)
  if (!m) return null
  const out = {}
  for (const part of m[1].split('--')) {
    const [tag, v] = part.split('-')
    out[tag] = Number(v.replace('n', '-').replace('p', '.'))
  }
  return out
}

/** a text's family, weight, width and other axes as the site set them */
function applyAxes(el, axes) {
  const family = FACES[el.fontFamily]
  if (family) el.fontFamily = family
  for (const r of el.paragraphs?.flatMap((p) => p.runs) ?? [])
    if (r.fontFamily && FACES[r.fontFamily]) r.fontFamily = FACES[r.fontFamily]
  if (!axes) return
  if (axes.wght) el.fontWeight = axes.wght
  if (axes.wdth && axes.wdth !== 100) {
    const [lo, hi] = el.fontFamily === 'Playfair' ? [87.5, 112.5] : [50, 150]
    if (el.fontFamily !== 'Recursive') el.fontStretch = Math.min(hi, Math.max(lo, axes.wdth))
  }
  const variation = {}
  for (const tag of ['opsz', 'MONO', 'CASL', 'slnt', 'CRSV'])
    if (axes[tag] !== undefined) variation[tag] = axes[tag]
  if (el.fontFamily === 'Playfair' && variation.opsz !== undefined)
    variation.opsz = Math.min(1200, Math.max(5, variation.opsz))
  if (el.fontFamily !== 'Recursive') for (const t of ['MONO', 'CASL', 'slnt', 'CRSV']) delete variation[t]
  if (el.fontFamily !== 'Playfair') delete variation.opsz
  if (Object.keys(variation).length) el.fontVariation = variation
}

/** CSS color(srgb r g b / a), which the draft keeps as is, → rgba() */
function srgbColours(node) {
  for (const [k, v] of Object.entries(node)) {
    if (typeof v === 'string') {
      const m = /^color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)(?: \/ ([\d.]+))?\)$/.exec(v)
      if (m) {
        const [r, g, b] = [m[1], m[2], m[3]].map((x) => Math.round(Number(x) * 255))
        const a = m[4] === undefined ? 1 : Number(m[4])
        node[k] = a === 1 ? `#${[r, g, b].map((x) => x.toString(16).padStart(2, '0')).join('')}` : `rgba(${r}, ${g}, ${b}, ${a})`
      }
    } else if (v && typeof v === 'object') srgbColours(v)
  }
}

export default {
  // the full 1440 width, and each element's font-variation-settings kept as a class
  // (the draft records classes, not variation settings) for finish to apply
  prepare: `
    const s = document.createElement('style')
    s.textContent = 'html{scrollbar-width:none}'
    document.head.appendChild(s)
    for (const el of document.querySelectorAll('body *')) {
      const v = getComputedStyle(el).fontVariationSettings
      if (!v || v === 'normal') continue
      const enc = [...v.matchAll(/"(\\w{4})"\\s+(-?[\\d.]+)/g)].map(([, t, n]) => t + '-' + n.replace('-', 'n').replace('.', 'p'))
      el.classList.add('fv--' + enc.join('--'))
    }`,

  name: 'Glyphaus',
  author: 'Opus 5.5 xhigh',
  description:
    'A Berlin type foundry whose site is a live variable-font specimen: hairline capitals that swell under a drifting lens, three faces with waterfalls and spec rows, on bone paper with one ultramarine.',
  tags: [
    'website',
    'type foundry',
    'typography',
    'font',
    'specimen',
    'variable font',
    'design studio',
    'berlin',
    'minimal',
    'editorial',
    'blue',
  ],
  styles: ['swiss'],
  looks: ['typographic', 'oversized-type'],
  // display type the role inference takes for body or UI text (AUTHORING.md, Web type scale)
  roles: {
    'falter-t45': 'heading',
    'kolosse-wf1': 'heading',
    'kolosse-wf2': 'heading',
    'kolosse-wf3': 'heading',
    'kolosse-wf4': 'heading',
    'kolosse-wf5': 'heading',
    'kolosse-wf6': 'heading',
    'falter-wf1': 'heading',
    'falter-wf2': 'heading',
    'falter-wf3': 'heading',
    'falter-wf4': 'heading',
    'falter-wf5': 'heading',
    'falter-wf6': 'heading',
    'betrieb-wf1': 'heading',
    'betrieb-wf2': 'heading',
    'betrieb-wf3': 'heading',
    'betrieb-wf4': 'heading',
    'betrieb-wf5': 'heading',
    'betrieb-wf6': 'heading',
  },
  // by Codex gpt-6.1-sol (xhigh), 2026-10-23
  i18n: {
    zh: {
      name: "Glyphaus字体工坊",
      description: "柏林字体工坊的动态可变字体样张：游移透镜使纤细大写字母变粗，三款字体附字号递进样张与规格行，骨白纸底以群青点缀。",
      tags: ["网站", "字体工坊", "字体排印", "字体", "字体样张", "可变字体", "设计工作室", "柏林", "极简", "刊物排版", "蓝色"],
    },
    fr: {
      name: "Glyphaus",
      description: "Une fonderie berlinoise dont le site est un spécimen animé de polices variables : des capitales filiformes qui s’épaississent sous une lentille mobile, trois polices avec échelles de corps et lignes de caractéristiques, sur papier blanc os relevé d’un seul bleu outremer.",
      tags: ["site web", "fonderie typographique", "typographie", "police de caractères", "spécimen typographique", "police variable", "studio de design", "Berlin", "minimaliste", "éditorial", "bleu"],
    },
  },

  header: 'top',
  footer: 'colophon',
  pages: [
    { id: 'home', name: 'Foundry', role: 'home', sections: ['hero', 'catalog', 'kolosse'] },
    { id: 'faces', name: 'Falter & Betrieb', role: 'work', sections: ['falter', 'betrieb'] },
    { id: 'licensing', name: 'Licensing', role: 'pricing', sections: ['trials', 'licensing'] },
  ],
  links: {
    catalog: 'home',
    kolosse: 'home',
    falter: 'faces',
    betrieb: 'faces',
    licensing: 'licensing',
    trials: 'licensing',
    colophon: 'licensing',
  },
  // the bar is sticky (in the flow): each page's first section leaves it room; each
  // release keeps its masthead, story, axis playground, waterfall and test line (the
  // character-set inspector and the OpenType switches are interactive and go)
  crop: {
    hero: [-56, 844],
    kolosse: [0, 1890],
    falter: [-56, 1818],
    betrieb: [0, 1755],
    trials: [-56, 907],
  },
  drop: [
    // Copy CSS and the tester's size slider are controls
    { cls: 'copy-css' },
    { cls: 'test-size' },
    { cls: 'size-ctl' },
    'kolosse-t40',
    'falter-t43',
    'betrieb-t46',
  ],

  replace: [
    { from: 'move your pointer across the line', to: 'watch the lens cross the line' },
    { from: 'Axis playground — drag the field', to: 'Axis playground' },
    { from: 'Test text — click and type', to: 'Test text' },
    {
      from: /built on open-source designs — Anybody by .* under the SIL Open Font License\./,
      to: 'built on the open-source Anybody, Playfair and Recursive, under the SIL Open Font License.',
    },
    // the hosted Recursive has no Greek
    { from: 'Σ 889', to: 'Total 889' },
    { from: 'Ritterstraße 12A, Hof II', to: 'Setzerhof 12A, Hof II' },
    { from: 'hallo@glyphaus.de', to: 'hallo@glyphaus.example' },
    { from: /© 2026 Glyphaus GmbH · USt-ID.*$/, to: '© 2026 Glyphaus' },
  ],

  compare: [
    { at: 0, page: 'home', y: 0, label: 'the lens hero' },
    { at: 900, page: 'home', y: 900, label: 'catalog' },
    { at: 1548, page: 'home', y: 1548, label: 'Kolosse masthead' },
    { at: 2400, page: 'home', y: 2400, label: 'Kolosse waterfall' },
    { at: 4360, page: 'faces', y: 56, label: 'Falter' },
    { at: 7101, page: 'faces', y: 1874, label: 'Betrieb' },
    { at: 9779, page: 'licensing', y: 56, label: 'trials' },
    { at: 11642, page: 'licensing', y: 2019, label: 'colophon' },
  ],

  notes: [
    'motion: home/hero-title2 → axis-lens as a loop (hero-title1 and hero-title3 on hover) (the site moves the lens with the pointer and drifts it on a Lissajous path when idle; here it drifts, one circuit in 8 s). The site’s crosshair and live readout (U+ code, wght, wdth) that ride the lens are not carried.',
    'motion: waterfall rows (home/kolosse-wf*, faces/falter-wf*, faces/betrieb-wf*) → axis-wave when it lands (a sine of wght, MONO or CASL across all six rows with a phase step); until then the largest row breathes with axis-morph as a loop (a page takes at most three loops).',
    'motion: release mastheads → axis-morph from thin and narrow to their axes as they scroll in (1.25 s); the meta rows fade in 0.35 s later, as the site.',
    'not carried: the axis playground pads, sliders and Copy CSS (the pads show their knob where the site leaves it), the type tester’s editing and size slider, the character-set inspector, the OpenType switches, the trial download (the button stays for the owner’s own link), the charset grids (dropped for length).',
    'font: Kolosse VF, Falter VF and Betrieb VF are Anybody, Playfair and Recursive (fonts.md); every axis the site sets is kept as fontWeight, fontStretch and fontVariation.',
  ],

  finish(t, { draft }) {
    const [home, faces, licensing] = t.pages
    for (const page of t.pages) page.background = '#f3efe5'
    srgbColours(t.pages)

    // fonts: the site's own families and axes, from the classes the prepare script wrote
    const meta = new Map(draft.elements.map((e) => [e.el.id, e.meta]))
    for (const page of t.pages)
      for (const { el } of walk(page.elements))
        if (el.type === 'text') applyAxes(el, axesOf(meta.get(el.id)?.cls))

    // the bar stays at the top of the window; nav underlines; the trials button fills
    everywhere(t, 'top', (g) => {
      animate(g, 'fade', { duration: 500, order: 0, easing: 'reveal' })
      animate(g, 'fixed-backdrop', { trigger: 'scroll', duration: 1000, params: { span: 'page' } })
    })
    const navTo = {
      't2': { page: 'home', element: 'catalog' },
      't3': { page: 'home', element: 'kolosse' },
      't4': { page: 'faces' },
      't5': { page: 'faces', element: 'betrieb' },
      't6': { page: 'licensing', element: 'licensing' },
      't7': { page: 'licensing', element: 'colophon' },
    }
    for (const [n, link] of Object.entries(navTo))
      everywhere(t, `top-${n}`, (el) => {
        el.link = link
        animate(el, 'hover-underline', { trigger: 'hover', duration: 180 })
      })
    everywhere(t, 'top-t1', (el) => (el.link = { page: 'home' }))
    everywhere(t, 'top-t8', (el) => (el.link = { page: 'licensing' }))

    // the hero: three justified lines, one text each (a template run takes no letter
    // spacing), rising in turn; the lens drifts over the middle line and swells the others
    // under the pointer (a page takes at most three loops)
    const hero = get(home, 'hero')
    const letters = hero.children.filter((c) => /^hero-t(\d|1\d)$/.test(c.id))
    const lines = [letters.slice(0, 7), letters.slice(7, 12), letters.slice(12, 19)]
    // the lines' natural widths at wght 170, wdth 68 (measured in the site): spaced so
    // the first letter starts and the last ends on the 65 px margins
    const natural = [359, 290, 369]
    const size = letters[0].fontSize
    const titles = lines.map((l, i) => {
      const line = {
        ...letters[0],
        id: `hero-title${i + 1}`,
        role: 'title',
        x: 65,
        y: l[0].y,
        width: 1440,
        height: letters[0].height,
        text: l.map((c) => c.text).join(''),
        fontFamily: 'Anybody',
        fontWeight: 170,
        fontStretch: 68,
        letterSpacing: Math.round(((1340 - natural[i]) / (l.length - 1) / size) * 1000) / 1000,
        wrap: false,
      }
      delete line.fontVariation
      delete line.paragraphs
      return line
    })
    hero.children.splice(hero.children.indexOf(letters[0]), 0, ...titles)
    hero.children = hero.children.filter((c) => !letters.includes(c))
    titles.forEach((line, i) => {
      animate(line, 'text-rise', { duration: 900, delay: 120 + i * 80, order: 1, easing: 'reveal' })
      line.animation.split = 'grapheme'
      animate(line, 'axis-lens', {
        trigger: i === 1 ? 'loop' : 'hover',
        duration: i === 1 ? 8000 : 600,
        params: { axes: 'wght 900, wdth 140', radius: 0.105, lift: 0.055, color: ULTRA },
      })
    })
    const foot = wrap(hero, ['hero-t20', 'hero-b1-bottom', 'hero-t21', 'hero-t22'], { id: 'hero-foot' })
    animate(foot, 'rise', { duration: 700, delay: 150, order: 2, easing: 'reveal', params: { distance: 14 } })
    get(home, 'hero-t22').link = { page: 'home', element: 'catalog' }
    animate(get(home, 'hero-t21'), 'float', { trigger: 'loop', duration: 2400 })

    // the releases: the masthead fattens into its axes, the meta row follows
    const from = { kolosse: 'wght 110, wdth 55', falter: 'opsz 8, wght 320', betrieb: 'MONO 0, CASL 1, wght 320' }
    for (const [page, key] of [
      [home, 'kolosse'],
      [faces, 'falter'],
      [faces, 'betrieb'],
    ]) {
      const sec = get(page, key)
      const mast = get(page, `${key}-t2`)
      mast.role = 'heading'
      animate(mast, 'axis-morph', { duration: 1250, order: 20, easing: 'reveal', params: { from: from[key] } })
      const metaIds = sec.children
        .filter((c) => c.y > mast.y + mast.height && c.y < mast.y + mast.height + 140)
        .map((c) => c.id)
      if (metaIds.length) {
        const row = wrap(sec, metaIds, { id: `${key}-meta` })
        animate(row, 'fade', { duration: 800, delay: 350, order: 21, easing: 'reveal' })
      }
      // the waterfall: the largest row breathes through its axes (the site waves every row,
      // a phase apart; a page takes at most three loops)
      const rows = sec.children.filter((c) => c.type === 'text' && /wf-text/.test(meta.get(c.id)?.cls ?? ''))
      rows.forEach((row, i) => {
        row.id = `${key}-wf${i + 1}`
        row.width = 1440 - row.x - 40
        row.wrap = false
      })
      const wave =
        key === 'betrieb' ? 'MONO 0, CASL 1' : `wght ${Math.max(key === 'falter' ? 300 : 100, rows[0].fontWeight - 190)}`
      animate(rows[0], 'axis-morph', { trigger: 'loop', duration: 6900, params: { from: wave } })
    }

    // the Kolosse waterfall at one moment of the site's wave (its axes() at t = 2 s: heavy
    // and condensed on top, thin in the middle); the reduced-motion cascade, wght 880 and
    // wdth 128 at the top, runs past the page in the hosted Anybody
    const kw = [802, 526, 233, 121, 267, 571]
    const kd = [87, 72, 66, 72, 88, 108]
    kw.forEach((w, i) => {
      const row = get(home, `kolosse-wf${i + 1}`)
      row.fontWeight = w
      row.fontStretch = kd[i]
    })
    // the catalog's face names (their axes sit on an inner span the draft did not keep)
    Object.assign(get(home, 'catalog-t11'), { fontWeight: 760, fontStretch: 108 })
    Object.assign(get(home, 'catalog-t18'), { fontWeight: 540, fontVariation: { opsz: 210 } })
    Object.assign(get(home, 'catalog-t25'), { fontWeight: 620, fontVariation: { MONO: 1, CASL: 0 } })

    // layout: boxes the hosted metrics need a little wider or lower
    get(home, 'hero-t20').width = 380
    for (const id of ['catalog-t11', 'catalog-t18', 'catalog-t25']) get(home, id).width = 260
    get(faces, 'betrieb-t18').y += 14

    // sections cropped shorter than the site keep their ground inside them
    for (const page of t.pages)
      for (const sec of page.elements)
        if (sec.type === 'group')
          for (const c of sec.children)
            if (c.type === 'shape' && c.width >= 1400 && c.y + c.height > sec.height) c.height = Math.max(1, sec.height - c.y)

    // the axis pads: the site's faint 8 × 8 field (a CSS gradient the draft could not keep)
    for (const page of t.pages)
      for (const sec of page.elements)
        if (sec.type === 'group')
          for (const pad of sec.children.filter((c) => meta.get(c.id)?.cls === 'pad')) {
            const steps = [1, 2, 3, 4, 5, 6, 7].map((k) => ((k / 8) * 100).toFixed(2))
            sec.children.splice(sec.children.indexOf(pad) + 1, 0, {
              id: `${pad.id}-field`,
              deco: 'ornament',
              type: 'shape',
              shapeId: 'rect',
              path: [...steps.map((v) => `M${v} 0 L${v} 100`), ...steps.map((v) => `M0 ${v} L100 ${v}`)].join(' '),
              x: pad.x,
              y: pad.y,
              width: pad.width,
              height: pad.height,
              rotation: 0,
              opacity: 1,
              fill: 'transparent',
              stroke: 'rgba(22, 20, 14, 0.09)',
              strokeWidth: 1,
              strokeStyle: 'solid',
            })
          }

    // buttons and cards
    for (const page of t.pages)
      for (const { el } of walk(page.elements)) {
        const cls = meta.get(el.id)?.cls ?? ''
        if (el.type === 'shape' && /\bbtn/.test(cls))
          animate(el, 'hover-fill', { trigger: 'hover', duration: 200, params: { color: 'rgba(43, 31, 224, 0.18)' } })
      }
    // the trial zip is the site's own file: the button stays for the owner's link
    for (const { el } of walk(licensing.elements)) if (el.link?.url && !/^(https:|mailto:|tel:)/.test(el.link.url)) delete el.link
  },
}
