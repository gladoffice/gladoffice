// SPDX-License-Identifier: MIT
// TheGallery/kessler → website-kessler-tg26: the import's decisions for this site
// (docs/spec/template-semantics.md, Imported website templates; README.md, The plan file).
import { animate, everywhere, get, picture, wrap } from '../kit.mjs'
import { accent, kids, renameSection, replaceIn, setText, shape, splitRects } from './_g4.mjs'

const reveal = (el, order, delay = 0) =>
  animate(el, 'rise', { duration: 900, delay, order, easing: 'reveal', params: { distance: 14 } })

export default {
  name: 'Cascade Watch',
  author: 'Opus 5.5 xhigh',
  description:
    'A civil orbital-debris observatory console: a night Earth inside a swarm of tracked objects, a HUD of mono telemetry, a debris census, a fragmentation ledger and a stewardship doctrine on deep space black.',
  tags: [
    'website',
    'space',
    'satellite',
    'orbit',
    'observatory',
    'hud',
    'data',
    'science',
    'dark',
    'dashboard',
    'technology',
  ],
  styles: ['fui-hud', 'space'],
  looks: ['dark-ground', 'full-bleed'],
  // display type the role inference takes for body or UI text (AUTHORING.md, Web type scale)
  roles: {
    'sky-t1-r3': 'brand',
    'doctrine-t3': 'quote',
  },
  // by Codex gpt-6.1-sol (xhigh), 2026-10-23
  i18n: {
    zh: {
      name: "连锁反应观测站",
      description: "深空黑底的民用轨道碎片观测站控制台：夜色地球置于追踪目标群中，平视界面以等宽字显示遥测，另有碎片统计、解体台账与管护准则。",
      tags: ["网站", "太空", "卫星", "轨道", "观测站", "平视显示", "数据", "科学", "暗色", "仪表盘", "科技"],
    },
    fr: {
      name: "Cascade Watch",
      description: "Une console d’observatoire civil des débris orbitaux sur fond noir spatial, avec la Terre nocturne au cœur d’un essaim d’objets suivis, un affichage tête haute de télémétrie en chasse fixe, un recensement des débris, un registre des fragmentations et une doctrine de gestion responsable.",
      tags: ["site web", "espace", "satellite", "orbite", "observatoire", "affichage tête haute", "données", "science", "sombre", "tableau de bord", "technologie"],
    },
  },

  header: null,
  footer: 'footer',
  pages: [
    { id: 'home', name: 'Sky', role: 'home', sections: ['sky', 'section'] },
    { id: 'record', name: 'Record', role: 'about', sections: ['section-2', 'section-3'] },
  ],
  links: {},
  crop: {},
  drop: ['sky-t35'],

  replace: [
    // the brand is a real person's surname: the observatory takes the cascade it watches
    { from: 'KESSLER', to: 'CASCADE' },
    { from: /\bKW([/-])/, to: 'CW$1' },
    {
      from: 'In 1978, Donald Kessler and Burton Cour-Palais worked out the arithmetic of crowding',
      to: 'In 1978, two orbital-debris researchers worked out the arithmetic of crowding',
    },
    // live data and live behaviour, as the page shows it
    { from: /^\d\d:\d\d:\d\d UTC$/, to: '04:12:09 UTC' },
    { from: 'RESUME', to: 'HOLD' },
    { from: 'HELD', to: '×60' },
    { from: 'T−00:00:00', to: 'T−01:10:35' },
    { from: ' T+000:01:25:00', to: 'T+000:01:25:00' },
    { from: 'CATALOG LOCKED · 576 OBJECTS', to: 'ACQUIRING CATALOG ··· 576 OBJECTS ··· TRACK LOCK' },
    { from: 'A live plot of', to: 'A plot of' },
    { from: 'circling at true scaled rates. Hover any point of light. It has a name.', to: 'on their true orbits. Every point of light has a name.' },
    { from: 'SOCORRO ARRAY', to: 'JORNADA ARRAY' },
  ],

  compare: [
    { at: 0, page: 'home', y: 0, label: 'the inhabited sky' },
    { at: 900, page: 'home', y: 900, label: 'census' },
    { at: 1855, page: 'record', y: 0, label: 'ledger' },
    { at: 2897, page: 'record', y: 1042, label: 'doctrine' },
    { at: 3740, page: 'record', y: 1885, label: 'doctrine end and footer' },
  ],

  notes: [
    'picture: home/sky-earth (kessler-sky) is the site’s three.js scene ported to raw WebGL at its reduced-motion frame (simT 5100 s); home/sky-swarm (kessler-swarm) is the low-orbit shell alone on a transparent ground, turned once in 20 s (rotate-loop, the longest loop period) in place of the 576 objects orbiting at scaled true rates.',
    'not carried: the live orbital simulation, hovering a point for its catalogue card, the time-warp scrubber and HOLD (shown at ×60), the conjunction countdown and its alert (frame, vignette and beacon turning red), the ticking UTC clock and SIM ELAPSED (fixed values), the camera drift with the pointer.',
    'not carried: the station lamps’ 3.2 s breathing in the footer (three loops a page at most; the tracking lamp keeps its own).',
    'motion: sky-boot → typewriter (the site types two characters every 28 ms, then dims the line after 1.6 s; it is drawn dim here).',
    'brand: KESSLER ✕ WATCH became CASCADE ✕ WATCH and the KW/ codes CW/ (Kessler is a real person’s surname); the 1978 paper’s authors are no longer named.',
      ],

  finish(t) {
    const [home, record] = t.pages
    for (const page of t.pages) page.background = '#05080f'
    renameSection(t, 'section-2', 'ledger')
    renameSection(t, 'section-3', 'doctrine')
    renameSection(t, 'section', 'census')

    // the sky: the WebGL scene as two pictures (the swarm turns about the Earth's centre)
    const sky = get(home, 'sky')
    const earth = picture('kessler-sky.webp', { id: 'sky-earth', x: 0, y: 0, width: 1440, height: 900 })
    const swarm = picture('kessler-swarm.webp', { id: 'sky-swarm', x: 460, y: 197.7, width: 520, height: 520 })
    sky.children.splice(1, 0, earth, swarm)
    get(home, 'sky-b1').deco = 'ground'

    // telemetry as the boot leaves it, and the time scrubber at ×60
    const values = { 'sky-t7': '576', 'sky-t9': '480', 'sky-t11': '30', 'sky-t13': '66', 'sky-t15': '62%' }
    for (const [id, v] of Object.entries(values)) {
      const el = setText(get(home, id), v)
      el.x = el.x + el.width - 60
      el.width = 60
      el.align = 'right'
    }
    const boot = get(home, 'sky-t24')
    boot.x = 980
    boot.width = 420
    boot.align = 'right'
    boot.color = '#3e4e62'
    boot.id = 'sky-boot'
    const at = sky.children.indexOf(get(home, 'sky-t27'))
    sky.children.splice(
      at + 1,
      0,
      shape('sky-track', { x: 131, y: 827, width: 1107, height: 2 }, { fill: 'rgba(79, 227, 163, 0.35)' }),
      shape('sky-knob', { x: 666, y: 821, width: 14, height: 14 }, { shapeId: 'circle', fill: '#05080f', stroke: '#4fe3a3', strokeWidth: 2 }),
    )

    // power-on: the scene fades up while the boot line types; the HUD arms panel by panel
    animate(boot, 'typewriter', { duration: 760, order: 0 })
    animate(earth, 'fade', { duration: 2400, delay: 250, order: 1, easing: 'reveal' })
    animate(swarm, 'fade', { duration: 1400, delay: 0, order: 2, easing: 'reveal' })
    animate(swarm, 'rotate-loop', { duration: 20000, trigger: 'loop', order: 3 })
    const arm = (el, order, delay) =>
      animate(el, 'rise', { duration: 900, delay, order, easing: 'reveal', params: { distance: 6 } })
    const top = wrap(sky, ['sky-b3', 'sky-b3-bottom', 'sky-t1', 'sky-t2', 'sky-b4', 'sky-t3', 'sky-t4'], { id: 'sky-top' })
    arm(top, 4, 100)
    const rail = wrap(sky, ['sky-b5', 'sky-b5-top', 'sky-b5-right', 'sky-b5-bottom', 'sky-t5', ...kids(sky, /^sky-(b[6-9]|b1[0-4]|t([6-9]|1\d|20))(-|$)/)], { id: 'sky-rail' })
    arm(rail, 5, 260)
    for (const [i, id] of ['sky-t7', 'sky-t9', 'sky-t11', 'sky-t13', 'sky-t15'].entries())
      animate(get(home, id), 'odometer', { duration: 1100, delay: i ? 0 : 10, order: 6 + i, easing: 'reveal' })
    get(home, 'sky-t22').role = 'title'
    get(home, 'sky-t22').width = 640
    const title = wrap(sky, ['sky-t21', 'sky-t22', 'sky-t23'], { id: 'sky-title' })
    arm(title, 11, 250)
    const consoleIds = ['sky-b15', 'sky-b15-top', 'sky-b16', 'sky-t25', 'sky-t26', 'sky-t27', 'sky-track', 'sky-knob', ...kids(sky, /^sky-t(2[89]|3[0-4])$/)]
    arm(wrap(sky, consoleIds, { id: 'sky-console' }), 12, 260)
    // the tracking lamp breathes (2.4 s)
    animate(get(home, 'sky-b4'), 'pulse', { duration: 2400, trigger: 'loop', order: 13 })

    // census: head, then the bars grow from the axis 55 ms apart and their counts fade in
    const census = get(home, 'census')
    reveal(wrap(census, ['census-p1', 'census-t1', 'census-t2', 'census-t3'], { id: 'census-head' }), 20)
    for (const id of ['census-s2', 'census-s4']) {
      const el = get(home, id)
      replaceIn(census, id, splitRects(el))
    }
    const bars = kids(census, /^census-s[234](-\d)?$/).map((id) => get(home, id)).sort((a, b) => a.y - b.y)
    const figure = wrap(census, ['census-s1', ...kids(census, /^census-x\d+$/), ...bars.map((b) => b.id), 'census-s5', 'census-t4'], { id: 'census-figure' })
    reveal(figure, 21, 120)
    bars.forEach((b, i) =>
      animate(b, 'wipe', { duration: 900, delay: i ? 55 : 200, order: 22 + i, easing: 'settle', params: { from: 'left' } }),
    )
    const counts = wrap(figure, [...Array(8)].map((_, i) => `census-x${16 + i}`).concat(['census-x24', 'census-x25']), { id: 'census-counts' })
    animate(counts, 'fade', { duration: 500, delay: 450, order: 31 })

    // the ledger: head, then the rows rise 60 ms apart
    const ledger = get(record, 'ledger')
    reveal(wrap(ledger, ['ledger-p1', 'ledger-t1', 'ledger-t2', 'ledger-t3'], { id: 'ledger-head' }), 40)
    const headRow = wrap(ledger, ['ledger-b1-top', 'ledger-b2-bottom', ...kids(ledger, /^ledger-t([4-9]|10)$/)], { id: 'ledger-columns' })
    reveal(headRow, 41, 100)
    const rowLines = ['b9', 'b16', 'b23', 'b30', 'b37', 'b44', 'b51']
    rowLines.forEach((b, i) => {
      const first = 11 + i * 7
      const ids = [`ledger-${b}-bottom`, ...[...Array(7)].map((_, k) => `ledger-t${first + k}`)]
      const row = wrap(ledger, ids, { id: `ledger-row${i + 1}`, role: 'item' })
      reveal(row, 42 + i, 60)
    })
    reveal(get(record, 'ledger-t60'), 49, 60)

    // the site's accents: strong phrases lighter, the manifesto's slashes amber
    accent(get(home, 'census-t3'), 'Below 600 kilometres the atmosphere still charges rent', { color: '#d9e4ee' })
    accent(get(record, 'ledger-t3'), '3,142 of the 5,065 fragments on the books — 62 percent', { color: '#d9e4ee' })
    accent(get(record, 'doctrine-t3'), '//', { color: '#ffb454' })
    accent(get(record, 'doctrine-t4'), 'At orbital speed, mass is beside the point.', { color: '#e9f0f7' })
    get(record, 'ledger-t60').color = '#6b8098'
    accent(get(record, 'ledger-t60'), 'CW/F-011 AND CW/F-014 ALONE PLACED 2,027 FRAGMENTS IN THE SUN-SYNCHRONOUS CORRIDOR.', { color: '#c98f4f' })
    setText(get(home, 'census-t2'), 'Where the\ndebris lives')
    setText(get(record, 'doctrine-t2'), 'The sky does\nnot clean itself')
    setText(get(record, 'ledger-t2'), 'Seven breakups,\none neighborhood')

    // the doctrine: head, the slashed manifesto line, the prose and the five tenets
    const doc = get(record, 'doctrine')
    reveal(wrap(doc, ['doctrine-p1', 'doctrine-t1', 'doctrine-t2'], { id: 'doctrine-head' }), 60)
    animate(get(record, 'doctrine-t3'), 'text-rise', { duration: 900, order: 61, easing: 'reveal' })
    reveal(wrap(doc, ['doctrine-t4', 'doctrine-t5', 'doctrine-t6', 'doctrine-t7'], { id: 'doctrine-prose' }), 62)
    const tenets = wrap(doc, kids(doc, /^doctrine-(b[1-6]-(top|bottom)|t([89]|1\d|2[0-2]))$/), { id: 'doctrine-tenets' })
    reveal(tenets, 63, 120)

    // the footer: the station network, every lamp breathing out of step
    everywhere(t, 'footer', (g) => {
      reveal(g.children.find((c) => c.id === 'footer-t1'), 80)
      const grid = wrap(g, kids(g, /^footer-(b[2-7]|t([2-9]|1[0-3]))$/), { id: 'footer-stations' })
      reveal(grid, 81, 100)
      const mark = g.children.find((c) => c.id === 'footer-t14')
      if (mark) mark.link = { page: 'home' }
    })
  },
}
