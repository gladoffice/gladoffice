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
  i18n: null, // written by the translator (see TODO.md); build fills a placeholder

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
    'motion: home/himmel-sky → fixed-backdrop (the site keeps one sky fixed behind every section; panels slide over it and the Forecast clearing shows it again). Until then each page that shows the sky has its own copy.',
    'motion: himmel-core (eyebrow, wordmark, line, cue) → scroll-fade (rises 0.12 × the scroll and fades to 0.1 over the first 70 % of the viewport).',
    'motion: site-head → scroll-theme (after 60 px of scroll a solid rgba(6,13,26,0.9) backing with a hairline replaces the gradient).',
    'motion: varsel-needle (varsel-s8, s9, s10) → a ±0.55° quiver about the dial centre, 6.5 s alternate (a rotate loop with a pivot); the needle swings 6° further on hover.',
    'motion: himmel-cue line → a 2.6 s drop loop (the green tick falls through its slot); site-head-b2 status dot → a 3.2 s opacity pulse.',
    'motion: expedition rows (expeditions/ekspedisjoner-row1..3) → hover: the green top rule draws from the left (0.7 s) and the name turns green; the rows open and close on click on the site (shown open here).',
    'motion: varsel-bar1..3 → scroll-value once it lands (the bars fill to their Kp on entry; wipe until then).',
    'not carried: the pointer-driven aurora intensity and ridge drift, the meteor every ~19 s, the aurora surge on entering the clearing, the live yard clock (a fixed time here), the manifest check boxes.',
    'font: Fragment Mono → Geist Mono on every mono label (fetch Fragment Mono with fonts:fetch, then swap the family).',
    'font: Archivo at font-stretch 118–125 % on the wordmark, headings, figures and prices (site-head-t1, himmel-t2, himmel-t6/8/10/12, protokoll-t2/6/8/10/12, ekspedisjoner-t2/4/8/20/24/36/40, varsel-t2, utstyr-t2, kontakt-t1) → fontStretch when the text field lands; normal width until then.',
    'new style: none fits a generative night-sky shader; photo-longexposure is the nearest (star trails, long-exposure aurora).',
  ],

  finish(t) {
    const [home, expeditions, forecast] = t.pages
    for (const page of t.pages) page.background = '#0b1626'

    // the sky behind the hero and the clearing (one picture, reused)
    const hero = get(home, 'himmel')
    hero.children.unshift(
      picture('nordlys-sky.webp', { id: 'himmel-sky', x: 0, y: 0, width: 1440, height: 900 }),
    )
    animate(get(home, 'himmel-sky'), 'scroll-parallax', { trigger: 'scroll', duration: 1000 })
    get(home, 'himmel-sky').depth = -1
    const clearing = get(forecast, 'varsel')
    clearing.children.unshift(
      picture(
        'nordlys-sky.webp',
        { id: 'varsel-sky', x: 0, y: 0, width: 1440, height: clearing.height },
        { cropY: 1 },
      ),
    )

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

    // the header fades in over the sky on every page; nav links underline on hover
    everywhere(t, 'site-head', (g) => animate(g, 'fade', { duration: 900, delay: 300, order: 0 }))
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
    // the instrument: panel, screws, dial and readings reveal as one
    const instrumentIds = clearing.children
      .filter((c) => c.y >= 440 && c.id !== 'varsel-sky' && !c.id.startsWith('varsel-head'))
      .map((c) => c.id)
    const instrument = wrap(clearing, instrumentIds, { id: 'varsel-instrument' })
    reveal(instrument, 30)
    // forecast bars fill from the left, as the site's scaleX(kp / 9)
    for (const [i, id] of ['varsel-b14', 'varsel-b16', 'varsel-b18'].entries())
      animate(get(forecast, id), 'wipe', { duration: 1400, delay: 300 + i * 80, order: 31 + i, easing: 'settle' })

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
