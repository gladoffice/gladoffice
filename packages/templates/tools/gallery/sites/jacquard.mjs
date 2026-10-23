// SPDX-License-Identifier: MIT
// TheGallery/jacquard → website-jacquard-tg25: the import's decisions for this site
// (docs/spec/template-semantics.md, Imported website templates; README.md, The plan file).
import { animate, byText, everywhere, get, inSection, picture, walk, wrap } from '../kit.mjs'

const SWATCHES = ['plain', 'twill', 'satin', 'herringbone', 'gooseeye']

export default {
  // the full 1440 width; every reveal shown at once (the template's static state)
  prepare: `
    const s = document.createElement('style')
    s.textContent = 'html{scrollbar-width:none} .rv{transition:none!important}'
    document.head.appendChild(s)
    document.querySelectorAll('.rv').forEach((e) => e.classList.add('in'))`,

  name: 'Jacquard & Daughters',
  author: 'Opus 5.5 xhigh',
  description:
    'A handweaving atelier on linen paper: a working loom weaving indigo and madder twill, five woven swatches with spec tables, a weaving draft, punched cards and a five-step commission.',
  tags: [
    'website',
    'weaving',
    'textile',
    'craft',
    'atelier',
    'handmade',
    'loom',
    'fabric',
    'workshop',
    'warm',
    'serif',
  ],
  styles: ['prof-craftsperson'],
  looks: ['textile', 'editorial-layout'],
  // display type the role inference takes for body or UI text (AUTHORING.md, Web type scale)
  roles: {
    'commissions-t3': 'stat',
    'commissions-t7': 'stat',
    'commissions-t11': 'stat',
    'commissions-t15': 'stat',
    'commissions-t19': 'stat',
  },
  // by Codex gpt-6.1-sol (xhigh), 2026-10-23
  i18n: {
    zh: {
      name: "Jacquard与女儿们",
      description: "亚麻纸上的手织工坊：织机正织靛蓝与茜红斜纹，五块织样附规格表，另有织造图、打孔卡和五步定制流程。",
      tags: ["网站", "织造", "纺织", "手工艺", "工坊", "手工制作", "织机", "织物", "工作坊", "暖调", "衬线字体"],
    },
    fr: {
      name: "Jacquard & Daughters",
      description: "Un atelier de tissage à la main sur papier de lin, avec un métier en action tissant un sergé indigo et garance, cinq échantillons tissés accompagnés de tableaux techniques, un schéma de tissage, des cartes perforées et une commande sur mesure en cinq étapes.",
      tags: ["site web", "tissage", "textile", "artisanat", "atelier", "fait main", "métier à tisser", "tissu", "atelier pratique", "chaleureux", "caractères à empattements"],
    },
  },

  header: 'site-head',
  footer: 'footer',
  pages: [
    { id: 'home', name: 'The loom', role: 'home', sections: ['loom-sec', 'cloth'] },
    { id: 'draft', name: 'Draft room', role: 'services', sections: ['draft-room', 'punched'] },
    { id: 'commissions', name: 'Commissions', role: 'contact', sections: ['commissions'] },
  ],
  links: {
    'loom-sec': 'home',
    cloth: 'home',
    'draft-room': 'draft',
    punched: 'draft',
    commissions: 'commissions',
  },
  // the header is in the flow: each page's first section leaves it room
  crop: { 'loom-sec': [-74, 903], 'draft-room': [-74, 1048], commissions: [-74, 1080] },

  // the nav's running-stitch underline is a repeating gradient; finish draws it as a line
  drop: [{ section: '^site-head$', id: '^site-head-b[2-6]$' }],

  replace: [
    // live behaviour the template does not carry
    {
      from: 'choose a structure and watch the cloth take it, or draft your own',
      to: 'watch the cloth take the twill, or draft your own',
    },
    { from: /\s*Press set the loom and the big loom re-warps in that cloth.s yarns\./, to: '' },
    {
      from: /Toggle any cell — the drawdown weaves your pattern at once, and the card chain in the 1801 room is repunched to match\./,
      to: 'Every filled cell is a decision — the drawdown is the cloth it makes, and the card chain in the 1801 room is punched to match.',
    },
    {
      from: /These cards are compiled, live, from your draft in the room above\. If you toggled a single cell up there, you have already programmed a machine today\./,
      to: 'These cards are punched from the goose-eye draft in the room above: one card per pick, one hole for every raised shaft.',
    },
    { from: 'woven in your browser', to: 'woven thread by thread' },
    { from: 'woven in-browser', to: 'woven by hand' },
    { from: /^0000$/, to: '0030' },
    // an invented street and the reserved domain
    { from: 'Willow Vale', to: 'Shuttle Yard' },
    { from: /Frome, Somerset BA11 1BG/, to: 'Frome, Somerset' },
    { from: 'jacquardanddaughters.co.uk', to: 'jacquardanddaughters.example' },
  ],

  compare: [
    { at: 0, page: 'home', y: 0, label: 'the loom' },
    { at: 977, page: 'home', y: 977, label: 'five cloths' },
    { at: 1972, page: 'draft', y: 0, label: 'draft room' },
    { at: 3020, page: 'draft', y: 1122, label: '1801' },
    { at: 3812, page: 'commissions', y: 0, label: 'commissions' },
    { at: 4400, page: 'commissions', y: 588, label: 'steps and footer' },
  ],

  notes: [
    'motion: home/loom-sec-cloth → a shuttle-loop when it lands (the site weaves pick by pick for ever: the shed opens, the shuttle crosses, the reed beats and the cloth scrolls onto the beam). Here the cloth weaves in once, row by row (row-build, 7 s), over the loom drawn at pick 30 (jacquard-loom, jacquard-loom-cloth from the site’s loom.js).',
    'motion: the swatches and the drawdown weave in row by row (row-build), as the site’s weaveIn(0.7) and weaveIn(0.32).',
    'not carried: re-threading the loom from the structure chips and the "Set the loom" links (they link back to the loom), the draft editor’s cell toggles, preset loading and yarn pegs (the draft shows the goose-eye draft it opens with), the live card compiler, the pick counter (pick 0030, as the picture), the agitation ripple under the pointer.',
    'new style: none fits a handloom atelier; prof-craftsperson is the nearest (a craft business); look textile.',
  ],

  finish(t, { draft, plan }) {
    const [home, draftPage, commissions] = t.pages
    for (const page of t.pages) page.background = '#e7dfcc'

    // nav: the site's madder underline on hover
    for (let n = 2; n <= 6; n++)
      everywhere(t, `site-head-t${n}`, (el) => animate(el, 'hover-underline', { trigger: 'hover', duration: 200 }))
    everywhere(t, 'site-head-t2', (el) => (el.link = { page: 'home' }))
    everywhere(t, 'site-head-t3', (el) => (el.link = { page: 'home', element: 'cloth' }))
    everywhere(t, 'site-head-t5', (el) => (el.link = { page: 'draft', element: 'punched' }))
    everywhere(t, 'site-head-t1', (el) => (el.link = { page: 'home' }))
    for (const id of ['site-head-t1', 'site-head-t1-r2', 'site-head-t1-r3']) everywhere(t, id, (el) => (el.role = 'brand'))
    // the nav items in one colour (the site's current item, The Loom, was extracted dark);
    // the current page is the nav state's (AUTHORING.md, Nav states)
    for (const n of [2, 3, 4, 5, 6]) everywhere(t, `site-head-t${n}`, (el) => (el.color = '#5f5340'))

    // the hero: the headline's words rise like heddles, then the copy and the loom
    const hero = get(home, 'loom-sec')
    const words = hero.children.filter((c) => /^loom-sec-t[2-9]$/.test(c.id))
    const headline = {
      ...words[0],
      id: 'loom-sec-title',
      role: 'title',
      width: 560,
      height: Math.round((words.at(-1).y + words.at(-1).height - words[0].y) * 10) / 10,
      text: 'Thread over,\nthread under.\nEverything\nelse is\narithmetic.',
    }
    hero.children.splice(hero.children.indexOf(words[0]), 0, headline)
    hero.children = hero.children.filter((c) => !words.includes(c))
    const rise = animate(headline, 'text-rise', { duration: 900, delay: 100, order: 1, easing: 'settle' })
    rise.animation.split = 'word'
    const up = (el, order, delay = 0, distance = 16) =>
      animate(el, 'rise', { duration: 850, delay, order, easing: 'settle', params: { distance } })
    up(get(home, 'loom-sec-t1'), 0)
    up(get(home, 'loom-sec-t10'), 2, 300)
    up(get(home, 'loom-sec-t11'), 3, 120)

    // the loom: the panel rises; its cloth weaves in under the fell
    const canvas = draft.report.canvases.find((c) => c.id === 'loom')
    const box = inSection(draft, plan, 'loom-sec', canvas)
    const panel = get(home, 'loom-sec-b1')
    const loomPic = picture('jacquard-loom.webp', { ...box, id: 'loom-sec-loom' }, { radius: 12 })
    const clothPic = picture('jacquard-loom-cloth.webp', { ...box, id: 'loom-sec-cloth' })
    hero.children.splice(hero.children.indexOf(panel) + 1, 0, loomPic, clothPic)
    const loom = wrap(hero, [panel.id, loomPic.id, clothPic.id], { id: 'loom-sec-panel' })
    up(loom, 4, 150, 12)
    animate(clothPic, 'row-build', { duration: 7000, delay: 700, order: 5, params: { row: 11, from: 'top' } })
    const counter = wrap(
      hero,
      hero.children.filter((c) => c.y > box.y + box.height && c.y < box.y + box.height + 40 && c.type === 'text').map((c) => c.id),
      { id: 'loom-sec-counter' },
    )
    up(counter, 6, 200)
    const chipIds = hero.children.filter((c) => c.y > counter.y + counter.height).map((c) => c.id)
    const chips = wrap(hero, chipIds, { id: 'loom-sec-chips' })
    up(chips, 7, 100)

    // five cloths: the head, then the cards 70 ms apart, each swatch weaving in
    const cloth = get(home, 'cloth')
    up(wrap(cloth, cloth.children.filter((c) => c.type === 'text' && c.y < 330).map((c) => c.id), { id: 'cloth-head' }), 10)
    const cards = cloth.children.filter((c) => c.type === 'shape' && /card/.test(draft.elements.find((e) => e.el.id === c.id)?.meta.cls ?? ''))
    const swatchBoxes = draft.report.canvases.filter((c) => c.section === 'cloth')
    cards.forEach((card, i) => {
      const sw = inSection(draft, plan, 'cloth', swatchBoxes[i])
      const pic = picture(`jacquard-swatch-${SWATCHES[i]}.webp`, { ...sw, id: `cloth-swatch${i + 1}` })
      cloth.children.splice(cloth.children.indexOf(card) + 1, 0, pic)
      const inside = cloth.children
        .filter((c) => c !== card && c.x >= card.x - 20 && c.x < card.x + card.width && c.y >= card.y - 2 && c.y < card.y + card.height)
        .map((c) => c.id)
      const g = wrap(cloth, [card.id, ...inside], { id: `cloth-card${i + 1}`, role: 'item' })
      up(g, 11 + i, i ? 70 : 150)
      animate(pic, 'row-build', { duration: 700, delay: 300, order: 20 + i, params: { row: 8, from: 'top' } })
      animate(g, 'hover-lift', { trigger: 'hover', duration: 300 })
      for (const c of g.children)
        if (c.type === 'text' && /^Set the loom/.test(c.text)) {
          c.link = { page: 'home', element: 'loom-sec' }
          animate(c, 'hover-underline', { trigger: 'hover', duration: 200 })
        }
    })
    wrap(cloth, cards.map((_, i) => `cloth-card${i + 1}`), { id: 'cloth-cards', role: 'collection' })

    // the draft room: the drawdown is the site's canvas, woven in
    const room = get(draftPage, 'draft-room')
    const dd = inSection(draft, plan, 'draft-room', draft.report.canvases.find((c) => c.id === 'drawdown'))
    room.children.push(picture('jacquard-drawdown.webp', { ...dd, id: 'draft-room-drawdown' }))
    up(wrap(room, ['draft-room-t1', 'draft-room-t2', 'draft-room-t3'], { id: 'draft-room-head' }), 30)
    animate(get(draftPage, 'draft-room-drawdown'), 'row-build', { duration: 900, delay: 300, order: 31, params: { row: 23, from: 'top' } })
    const bench = room.children.filter((c) => c.x >= 930 && c.y >= 420).map((c) => c.id)
    up(wrap(room, bench, { id: 'draft-room-bench', role: 'item' }), 32, 150)
    const hang = byText(get(draftPage, 'draft-room-bench'), /^Hang this draft/)
    hang.link = { page: 'home', element: 'loom-sec' }

    // 1801: copy rises; the two punched cards are stamped out in turn
    const punched = get(draftPage, 'punched')
    up(wrap(punched, ['punched-t1', 'punched-t2'], { id: 'punched-head' }), 40)
    up(get(draftPage, 'punched-t3'), 41, 100)
    up(get(draftPage, 'punched-t4'), 42, 100)
    up(wrap(punched, ['punched-b2-left', 'punched-t5', 'punched-t6'], { id: 'punched-quote', role: 'quote' }), 43, 100)
    for (const [i, [a, b]] of [
      [0, 1060],
      [1040, 1440],
    ].entries()) {
      const ids = punched.children.filter((c) => /^punched-[sx]\d+$/.test(c.id) && c.x >= a && c.x < b).map((c) => c.id)
      const card = wrap(punched, ids, { id: `punched-card${i + 1}` })
      animate(card, 'stamp', { duration: 600, delay: i ? 160 : 300, order: 44 + i })
    }

    // commissions: the steps rise one after another, the terms card beside them
    const com = get(commissions, 'commissions')
    up(wrap(com, ['commissions-t1', 'commissions-t2'], { id: 'commissions-head' }), 50)
    for (let s = 0; s < 5; s++) {
      const ids = com.children
        .filter((c) => c.x < 990 && c.y >= 255 + s * 153.3 - 2 && c.y < 255 + (s + 1) * 153.3 - 4 && c.id !== 'commissions-b5-bottom')
        .map((c) => c.id)
      up(wrap(com, ids, { id: `commissions-step${s + 1}`, role: 'item' }), 51 + s, s ? 90 : 120)
    }
    const terms = com.children.filter((c) => c.x >= 990).map((c) => c.id)
    up(wrap(com, terms, { id: 'commissions-terms', role: 'item' }), 57, 120)
    for (const { el } of walk(com.children))
      if (el.type === 'text' && /commissions@/.test(el.text)) el.link = { url: 'mailto:commissions@jacquardanddaughters.example' }
  },
}
