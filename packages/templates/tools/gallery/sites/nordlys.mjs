// SPDX-License-Identifier: MIT
// TheGallery/nordlys → website-nordlys-tg38: the import's decisions for this site
// (docs/spec/template-semantics.md, Imported website templates; README.md, The plan file).
import { animate, everywhere, get, picture, wrap } from '../kit.mjs'

export default {
  // the template shows the expedition rows open, as a reader who clicked them
  prepare: `document.querySelectorAll('.exp').forEach((e) => e.classList.add('open'))`,

  name: 'Nordlys',
  author: 'Opus 5.5 xhigh',
  description:
    'An Arctic outfitter under a polar-night aurora: wide airy type, a brass Kp gauge and an expedition manifest on deep night blue.',
  tags: [
    'website',
    'aurora',
    'northern lights',
    'arctic',
    'expedition',
    'travel',
    'night sky',
    'outdoor',
    'dark',
    'minimal',
    'norway',
  ],
  styles: ['photo-longexposure'],
  looks: ['dark-ground', 'full-bleed'],
  // display type the role inference takes for body or UI text (AUTHORING.md, Web type scale)
  roles: {
    'varsel-x13': 'stat',
  },
  // by Codex gpt-6.1-sol (xhigh), 2026-10-23
  i18n: {
    zh: {
      name: "北极光探险",
      description: "极夜极光下的北极探险公司，以深夜蓝为底，搭配宽阔疏朗的字体、黄铜Kp指数仪和远征清单。",
      tags: ["网站", "极光", "北极光", "北极", "远征", "旅行", "夜空", "户外", "暗色", "极简", "挪威"],
    },
    fr: {
      name: "Nordlys",
      description: "Un organisateur d’expéditions arctiques sous une aurore de nuit polaire, avec une typographie ample et aérée, un indicateur Kp en laiton et un manifeste d’expédition sur un bleu nuit profond.",
      tags: ["site web", "aurore polaire", "aurore boréale", "Arctique", "expédition", "voyage", "ciel nocturne", "plein air", "sombre", "minimaliste", "Norvège"],
    },
  }, // written by the translator (see TODO.md); build fills a placeholder

  header: 'site-head',
  footer: 'kontakt',
  pages: [
    { id: 'home', name: 'Sky', role: 'home', sections: ['himmel', 'protokoll'] },
    { id: 'expeditions', name: 'Expeditions', role: 'services', sections: ['ekspedisjoner'] },
    { id: 'forecast', name: 'Forecast', role: 'other', sections: ['varsel', 'utstyr'] },
  ],
  // the site's #anchors → pages (a nav item goes to the page holding its section)
  links: {
    himmel: 'home',
    protokoll: 'home',
    ekspedisjoner: 'expeditions',
    varsel: 'forecast',
    utstyr: 'forecast',
    kontakt: 'forecast',
  },
  // the header sits over the first section of every page; pages 2 and 3 leave it room
  crop: {},

  replace: [
    { from: 'Scroll — the sky is live', to: 'Scroll — read tonight’s sky' },
    { from: 'Camp Tamok', to: 'Camp Nordlys' },
    { from: /^\d\d:\d\d Tromsø$/, to: '22:15 Tromsø' },
    { from: 'Ventile cotton', to: 'Tight-weave cotton' },
    { from: 'Storgata 88, 9008 Tromsø', to: 'Nordlysbrygga 4, 9008 Tromsø' },
    { from: 'Org.nr NO 911 693 442 MVA', to: 'Outfitters since 1911' },
    { from: '+47 776 90 111', to: '+47 000 00 000' },
    { from: 'callsign LN-NRD', to: 'callsign Nordlys Base' },
    {
      from: 'The aurora above is computed live — like the real one, it never repeats.',
      to: 'The aurora above is one night of it, held still — the real one never repeats.',
    },
  ],

  // original scroll depth (with the rows open) → our page and y
  compare: [
    { at: 0, page: 'home', y: 0, label: 'first screen' },
    { at: 1800, page: 'expeditions', y: 100, label: 'expeditions' },
    { at: 3700, page: 'forecast', y: 110, label: 'the clearing and the gauge' },
    { at: 5826, page: 'forecast', y: 2235, label: 'manifest end and footer' },
  ],

  notes: [
    'motion: the sky (home and forecast, *-sky) is the shader-bg aurora live over the captured frame, which every static export shows; it and the ridgelines are fixed-backdrops for the page, as the site\'s fixed canvas.',
    'motion: site-head is a fixed-backdrop for the page (the site\'s fixed header). Not carried: its solid backing after 60 px of scroll (scroll-theme colours the page, not chrome).',
    'motion: varsel-needle swings to its reading (needle-sweep) and quivers ±0.55° (needle-sweep loop); the site also swings it 6° further on hover (not carried).',
    'motion: expedition rows → on hover the site draws the green top rule from the left and turns the name green (not carried: hover effects act on the element itself); the rows open and close on click on the site (shown open here).',
    'not carried: the pointer-driven aurora intensity and ridge drift, the meteor, the surge on entering the clearing, the cue line\'s drop loop and the status dot\'s pulse, the live yard clock (a fixed time), the manifest check boxes.',
    'font: Archivo at the site\'s light weights (180–230) and widths (fontStretch 118–125 %).',
    'new style: none fits a generative night-sky shader; photo-longexposure is the nearest (star trails, long-exposure aurora).',
  ],


  finish(t) {
    const [home, expeditions, forecast] = t.pages
    for (const page of t.pages) page.background = '#0b1626'

    // the sky: one fixed backdrop behind each page that shows it (the hero, the Forecast
    // clearing), as the site's fixed canvas. Live it is the aurora shader over the captured
    // frame; at rest (every static export) it is the captured frame. The ridgelines lie over
    // it, fixed too.
    const hero = get(home, 'himmel')
    const clearing = get(forecast, 'varsel')
    for (const [page, key] of [
      [home, 'himmel'],
      [forecast, 'varsel'],
    ]) {
      const sky = picture('nordlys-sky.webp', { id: `${key}-sky`, x: 0, y: 0, width: 1440, height: 900 })
      animate(sky, 'shader-bg', {
        trigger: 'loop',
        duration: 20000,
        params: { preset: 'aurora', colors: '#0b1626,#5cf0a6,#d96bc8,#1d3b4f', intensity: 0.7 },
      })
      animate(sky, 'fixed-backdrop', { trigger: 'scroll', duration: 1000, params: { span: 'page' } })
      const ridges = picture('nordlys-ridges.webp', { id: `${key}-ridges`, x: 0, y: 0, width: 1440, height: 900 })
      animate(ridges, 'fixed-backdrop', { trigger: 'scroll', duration: 1000, params: { span: 'page' } })
      page.elements.unshift(sky, ridges)
    }

    // the hero's words fade and rise away as the page scrolls (heroCore: −0.12 × the
    // scroll, to 0.1 over 70 % of the viewport; the strip to 0.2)
    // the hero: eyebrow, wordmark, line and cue rise in turn after the header (site: load
    // sequence 0.55-1.3 s); the wordmark closes its tracking as it un-stretches
    get(home, 'himmel-t2').role = 'title'
    animate(get(home, 'himmel-t1'), 'rise', { duration: 1100, delay: 550, order: 1, easing: 'settle' })
    animate(get(home, 'himmel-t2'), 'track-in', {
      duration: 1400,
      delay: 170,
      order: 2,
      params: { from: 0.06 },
    })
    animate(get(home, 'himmel-t3'), 'rise', { duration: 1100, delay: 200, order: 3, easing: 'settle' })
    const cue = wrap(hero, ['himmel-b1', 'himmel-t4'], { id: 'himmel-cue' })
    animate(cue, 'rise', { duration: 1100, delay: 200, order: 4, easing: 'settle' })
    const strip = wrap(
      hero,
      ['himmel-b2-top', ...[5, 6, 7, 8, 9, 10, 11, 12].map((n) => `himmel-t${n}`)],
      { id: 'himmel-strip', role: 'collection' },
    )
    for (const [i, n] of [5, 7, 9, 11].entries())
      wrap(strip, [`himmel-t${n}`, `himmel-t${n + 1}`], { id: `himmel-tele${i + 1}`, role: 'item' })
    animate(strip, 'rise', { duration: 1100, delay: 180, order: 5, easing: 'settle' })
    animate(strip, 'scroll-fade', { trigger: 'scroll', params: { opacity: 0.2, scale: 1, y: 0, over: 0.7 } })
    const core = wrap(hero, ['himmel-t1', 'himmel-t2', 'himmel-t3', 'himmel-cue'], { id: 'himmel-core' })
    animate(core, 'scroll-fade', { trigger: 'scroll', params: { opacity: 0.1, scale: 1, y: -108, over: 0.7 } })

    // the header fades in over the sky on every page; nav links underline on hover
    // the header stays at the top of the window, as the site's fixed header
    everywhere(t, 'site-head', (g) => {
      animate(g, 'fade', { duration: 900, delay: 300, order: 0 })
      animate(g, 'fixed-backdrop', { trigger: 'scroll', duration: 1000, params: { span: 'page' } })
    })
    for (const n of [2, 3, 4, 5])
      everywhere(t, `site-head-t${n}`, (el) =>
        animate(el, 'hover-underline', { trigger: 'hover', duration: 300 }),
      )

    // sections reveal as the site's [data-reveal] blocks: opacity and 26 px, 1 s
    const reveal = (el, order, delay = 0) =>
      animate(el, 'rise', { duration: 1000, delay, order, easing: 'settle', params: { distance: 26 } })
    const head = (page, sec, ids) => reveal(wrap(get(page, sec), ids, { id: `${sec}-head` }), 10)
    head(home, 'protokoll', ['protokoll-p1', 'protokoll-t1', 'protokoll-t2'])
    reveal(get(home, 'protokoll-t3'), 11)
    reveal(get(home, 'protokoll-t4'), 12, 120)
    const stats = wrap(
      get(home, 'protokoll'),
      ['protokoll-b2-top', ...[5, 6, 7, 8, 9, 10, 11, 12].map((n) => `protokoll-t${n}`)],
      { id: 'protokoll-stats', role: 'collection' },
    )
    for (const [i, n] of [5, 7, 9, 11].entries())
      wrap(stats, [`protokoll-t${n}`, `protokoll-t${n + 1}`], { id: `protokoll-stat${i + 1}`, role: 'item' })
    reveal(stats, 13)

    const eks = get(expeditions, 'ekspedisjoner')
    head(expeditions, 'ekspedisjoner', ['ekspedisjoner-p1', 'ekspedisjoner-t1', 'ekspedisjoner-t2', 'ekspedisjoner-t3'])
    const rows = [
      [2, 3, 4, 19, 'ekspedisjoner-p4-bottom'],
      [4, 20, 20, 35, 'ekspedisjoner-p7-bottom'],
      [6, 36, 36, 51, 'ekspedisjoner-p10-bottom'],
    ]
    const ruleIds = [
      ['ekspedisjoner-b2-top', 'ekspedisjoner-p2-top', 'ekspedisjoner-p3', 'ekspedisjoner-b3-top'],
      ['ekspedisjoner-b4-top', 'ekspedisjoner-p5-top', 'ekspedisjoner-p6', 'ekspedisjoner-b5-top'],
      ['ekspedisjoner-b6-top', 'ekspedisjoner-p8-top', 'ekspedisjoner-p9', 'ekspedisjoner-b7-top', 'ekspedisjoner-b6-bottom'],
    ]
    rows.forEach(([, from, , to, underline], i) => {
      const ids = [...ruleIds[i]]
      for (let n = from; n <= to; n++) ids.push(`ekspedisjoner-t${n}`)
      ids.push(underline)
      const row = wrap(eks, ids.filter((id) => eks.children.some((c) => c.id === id)), {
        id: `ekspedisjoner-row${i + 1}`,
        role: 'item',
      })
      reveal(row, 20 + i, i * 120)
    })

    head(forecast, 'varsel', ['varsel-p1', 'varsel-t1', 'varsel-t2', 'varsel-t3'])
    // the Kp needle: it swings to its reading about the dial's hub, then quivers ±0.55°
    const needle = wrap(clearing, ['varsel-s8', 'varsel-s9', 'varsel-s10'], { id: 'varsel-needle' })
    needle.deco = 'drawing'
    animate(needle, 'needle-sweep', { duration: 1600, delay: 400, order: 32, params: { from: -40, pivot: '32,71' } })
    animate(needle, 'needle-sweep', { trigger: 'loop', duration: 13000, params: { quiver: 0.55, pivot: '32,71' } })
    // the instrument: panel, screws, dial and readings reveal as one
    const instrumentIds = clearing.children
      .filter((c) => c.y >= 440 && !c.id.startsWith('varsel-head'))
      .map((c) => c.id)
    const instrument = wrap(clearing, instrumentIds, { id: 'varsel-instrument' })
    reveal(instrument, 30)
    // forecast bars fill from the left, as the site's scaleX(kp / 9)
    for (const [i, id] of ['varsel-b14', 'varsel-b16', 'varsel-b18'].entries())
      animate(get(forecast, id), 'progress-fill', {
        duration: 1400,
        delay: 300 + i * 80,
        order: 33 + i,
        params: { shape: 'bar', from: 'left' },
      })

    head(forecast, 'utstyr', ['utstyr-p1', 'utstyr-t1', 'utstyr-t2', 'utstyr-t3'])
    const kit = get(forecast, 'utstyr')
    const tableIds = kit.children.filter((c) => c.y >= 340 && c.y < 1290).map((c) => c.id)
    reveal(wrap(kit, tableIds, { id: 'utstyr-manifest' }), 41)

    // the footer, on every page
    everywhere(t, 'kontakt', (g) => {
      const sign = g.children.filter((c) => /^kontakt-t[12](-r\d)?$/.test(c.id))
      for (const [i, el] of sign.entries()) reveal(el, 50 + i, i * 100)
    })
  },
}
