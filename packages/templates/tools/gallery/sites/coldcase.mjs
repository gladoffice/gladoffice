// SPDX-License-Identifier: MIT
// TheGallery/coldcase → website-coldcase-tg11: the import's decisions for this site
// (docs/spec/template-semantics.md, Imported website templates; README.md, The plan file).
import { animate, everywhere, get, picture, tilt, wrap } from '../kit.mjs'

export default {
  // the board as Quist left it: the strings settled into catenaries, then drawn as an
  // inline SVG over the cork (pins on top), so the extract takes them as native shapes
  prepare: `document.querySelector('.strings-snapshot') ? 0 : new Promise((ok) => setTimeout(ok, 4500)).then(() => {
    if (document.querySelector('.strings-snapshot')) return
    window.requestAnimationFrame = () => 0
    const B = window.CCBoard
    const NS = 'http://www.w3.org/2000/svg'
    const svg = document.createElementNS(NS, 'svg')
    svg.setAttribute('viewBox', '0 0 1280 820')
    svg.setAttribute('width', '1280')
    svg.setAttribute('height', '820')
    svg.setAttribute('class', 'strings-snapshot')
    svg.style.cssText = 'position:absolute;left:0;top:0;z-index:5;pointer-events:none'
    const d = (pts) => {
      let s = 'M' + pts[0].x.toFixed(1) + ' ' + pts[0].y.toFixed(1)
      for (let i = 1; i < pts.length - 1; i++) {
        const mx = (pts[i].x + pts[i + 1].x) / 2, my = (pts[i].y + pts[i + 1].y) / 2
        s += ' Q' + pts[i].x.toFixed(1) + ' ' + pts[i].y.toFixed(1) + ' ' + mx.toFixed(1) + ' ' + my.toFixed(1)
      }
      const l = pts[pts.length - 1]
      return s + ' L' + l.x.toFixed(1) + ' ' + l.y.toFixed(1)
    }
    const path = (pts, stroke, width, dx = 0, dy = 0) => {
      const p = document.createElementNS(NS, 'path')
      p.setAttribute('d', d(pts.map((q) => ({ x: q.x + dx, y: q.y + dy }))))
      p.setAttribute('fill', 'none')
      p.setAttribute('stroke', stroke)
      p.setAttribute('stroke-width', width)
      p.setAttribute('stroke-linecap', 'round')
      svg.append(p)
    }
    for (const r of B._ropes) path(r.pts, 'rgba(25,10,0,0.3)', 2.6, 3, 5)
    for (const r of B._ropes) path(r.pts, '#B3301F', 2)
    const pins = new Map()
    for (const r of B._ropes) for (const q of [r.pts[0], r.pts[r.pts.length - 1]]) pins.set(q.x.toFixed(1) + ',' + q.y.toFixed(1), q)
    const defs = document.createElementNS(NS, 'defs')
    defs.innerHTML = '<radialGradient id="pinhead" cx="0.33" cy="0.31" r="0.6"><stop offset="0" stop-color="#E2604A"/><stop offset="0.45" stop-color="#B3271A"/><stop offset="1" stop-color="#6E1109"/></radialGradient>'
    svg.append(defs)
    for (const q of pins.values()) {
      const sh = document.createElementNS(NS, 'ellipse')
      sh.setAttribute('cx', q.x + 2.5); sh.setAttribute('cy', q.y + 4); sh.setAttribute('rx', 6.5); sh.setAttribute('ry', 4)
      sh.setAttribute('fill', 'rgba(20,8,0,0.4)')
      svg.append(sh)
      const h = document.createElementNS(NS, 'circle')
      h.setAttribute('cx', q.x); h.setAttribute('cy', q.y); h.setAttribute('r', 7.2); h.setAttribute('fill', 'url(#pinhead)')
      svg.append(h)
      const g = document.createElementNS(NS, 'circle')
      g.setAttribute('cx', q.x - 2.6); g.setAttribute('cy', q.y - 2.8); g.setAttribute('r', 1.7); g.setAttribute('fill', 'rgba(255,235,225,0.85)')
      svg.append(g)
    }
    document.getElementById('stringCanvas').style.display = 'none'
    B._stage.append(svg)
  })`,

  name: 'Coldcase',
  author: 'Opus 5.5 xhigh',
  description:
    'A 1974 cold-case file on manila: stencil stamps, a cork evidence board with red string, typed statements, and an hour-by-hour timeline circled in grease pencil.',
  tags: ['website', 'mystery', 'detective', 'case file', 'evidence board', 'true crime', 'typewriter', 'vintage', '1970s', 'manila', 'stamps', 'archive'],
  styles: ['film-noir', 'lit-golden-age-detective'],
  looks: [],
  // by Codex gpt-6.1-sol (xhigh), 2026-10-23
  i18n: {
    zh: {
      name: "悬案档案",
      description: "1974年悬案以马尼拉纸归档：镂版印章、红线串联的软木证据板、打字证词，以及油性铅笔圈注的逐时时间线。",
      tags: ["网站", "悬疑", "侦探", "案卷", "证据板", "犯罪纪实", "打字机", "复古", "20世纪70年代", "马尼拉纸", "印章", "档案"],
    },
    fr: {
      name: "Coldcase",
      description: "Un dossier d’affaire non résolue de 1974 sur papier de Manille, avec des tampons au pochoir, un tableau de liège aux indices reliés par du fil rouge, des dépositions dactylographiées et une chronologie heure par heure entourée au crayon gras.",
      tags: ["site web", "mystère", "détective", "dossier d’enquête", "tableau d’indices", "affaires criminelles réelles", "machine à écrire", "rétro", "années 1970", "papier de Manille", "tampons", "archives"],
    },
  },

  // the site has no nav: the footer carries the three sheets of the file (below)
  header: null,
  footer: 'foot',
  pages: [
    { id: 'home', name: 'The File', role: 'home', sections: ['top', 'board'] },
    { id: 'night', name: 'The Night', role: 'other', sections: ['documents', 'timeline'] },
    { id: 'notes', name: 'What Quist Kept', role: 'about', sections: ['notes'] },
  ],
  links: { top: 'home', board: 'home', documents: 'night', timeline: 'night', notes: 'notes' },
  crop: {},
  // room in the footer for the sheet index
  heights: { foot: 380 },
  drop: [
    // the cork is a picture (assets/src/coldcase-cork.html) with the lamp gradient in it
    'board-b2',
    // the interaction hint names what the template does not do
    'board-t54',
    'board-t54-r2',
  ],

  replace: [
    // the colophon's credit goes, and its claims about the live page
    {
      from: / Built by Claude for the COLDCASE brief — no external requests, no stock photographs, the string is real physics\.$/,
      to: '',
    },
    // a real car make and model, and a real fraternal order
    { from: /Valiant/g, to: 'Vesper' },
    { from: /\bElks\b/g, to: 'Ospreys' },
    { from: /\bELKS\b/g, to: 'OSPREYS' },
    // the hosted Courier Prime has no Greek
    { from: 'Δ SEASON', to: 'SEASON GAP' },
    // what the board's own hint says once it is a printed board
    { from: 'The board below is exactly as Detective Quist left it in 1985. Drag an', to: 'The board below is exactly as Detective Quist left it in 1985. Follow an' },
  ],

  compare: [
    { at: 0, page: 'home', y: 0, label: 'the cover' },
    { at: 1000, page: 'home', y: 1000, label: 'the board' },
    { at: 2150, page: 'night', y: -15, label: 'document inventory' },
    { at: 4000, page: 'night', y: 1835, label: 'the night, 21:12' },
    { at: 5600, page: 'notes', y: 61, label: 'what Quist kept' },
  ],

  notes: [
    'motion: the board strings (board-strings) → string-sag when built (verlet ropes with 14 % slack that swing and settle after the items land, 3 s). Here they draw on along their catenaries after the last item is pinned.',
    'motion: board items → link-highlight on hover (an item lights its own strings and dims the rest), redact-resist on the redaction bars of the documents (a ±1.5 px jitter in steps(3)), popup-sheet for the documents (the site opens each inventory row and pinned item as a typed document in a dialog, paper-in .42 s cubic-bezier(.2,1.2,.3,1)). Not built; the inventory rows lift on hover.',
    'not carried: dragging items and plucking the strings, the document viewer and its nine typed statements, the body’s two soft radial light washes.',
    'page split: the site is one long file with no nav; the footer’s sheet index (foot-sheets) links the three pages.',
  ],

  finish(t, { draft }) {
    const [home, night, notes] = t.pages
    const R = (n) => Math.round(n * 10) / 10
    for (const page of t.pages) {
      page.background = '#dcc98f'
      // the page grain, one 1440 × 1600 picture after another down the page
      const grain = []
      for (let y = 0, n = 1; y < page.height; y += 1600, n++) {
        const tile = picture('coldcase-grain.webp', { id: `page-grain${n}`, x: 0, y, width: 1440, height: Math.min(1600, page.height - y) }, { cropY: 0 })
        delete tile.role
        tile.deco = 'texture'
        grain.push(tile)
      }
      page.elements.unshift(...grain)
    }
    const angle = (meta) => {
      const m = /matrix\(([-\d.e]+), ([-\d.e]+)/.exec(meta?.transform ?? '')
      return m ? R((Math.atan2(Number(m[2]), Number(m[1])) * 180) / Math.PI) : 0
    }
    const metaOf = new Map(draft.elements.map((e) => [e.el.id, e.meta]))
    const stampIn = (el, order, delay) => animate(el, 'stamp', { duration: 500, delay, order })

    // ---- the cover
    const top = get(home, 'top')
    const cover = (el, order, delay) => animate(el, 'rise', { duration: 700, delay, order, easing: 'settle', params: { distance: 14 } })
    get(home, 'top-t3').role = 'title'
    cover(wrap(top, ['top-b3-top', 'top-t1', 'top-b3-bottom'], { id: 'top-eyebrow' }), 1, 50)
    cover(wrap(top, ['top-b4', 'top-t2'], { id: 'top-tab' }), 2, 100)
    cover(get(home, 'top-t3'), 3, 100)
    cover(wrap(top, ['top-t4', 'top-t5'], { id: 'top-meta' }), 4, 150)
    const unresolved = plate(top, 'top-b5', 'top-t6', -7, 'top-unresolved')
    stampIn(unresolved, 5, 200)
    cover(wrap(top, ['top-t12', 'top-t13'], { id: 'top-abstract' }), 6, 0)
    const round = tilt(top, ['top-b6', 'top-t7', 'top-b7-top', 'top-t8', 'top-b7-bottom', 'top-t9'], 7, { id: 'top-received' })
    round.children[0].shapeId = 'circle'
    stampIn(round, 7, 350)
    const review = tilt(top, ['top-b8', 'top-t10'], angle(metaOf.get('top-b8')), { id: 'top-review' })
    stampIn(review, 8, 150)
    const hand = get(home, 'top-t11')
    hand.rotation = -3
    animate(hand, 'fade', { duration: 600, delay: 250, order: 9 })
    // the coffee ring and its splash, turned as the site's
    const ring = tilt(top, ['top-b9', 'top-p1'], -8, { id: 'top-coffee' })
    for (const c of ring.children) c.shapeId = 'circle'
    ring.deco = 'ornament'
    // the paperclip over the folder's top edge (the site's inline SVG background)
    const clip = (id, d, stroke, width) => ({
      id,
      deco: 'ornament',
      type: 'shape',
      shapeId: 'rect',
      path: d,
      x: 350,
      y: 14,
      width: 30,
      height: 84,
      rotation: 4,
      opacity: 0.9,
      fill: 'transparent',
      stroke,
      strokeWidth: width,
      strokeStyle: 'solid',
      lineCap: 'round',
      shadow: { x: 1, y: 2, blur: 1.5, color: 'rgba(60, 40, 10, 0.35)' },
    })
    // viewBox 0 0 30 84 → the 0-100 box
    const box = (d) => d.replace(/(-?[\d.]+) (-?[\d.]+)/g, (_, x, y) => `${R((x / 30) * 100)} ${R((y / 84) * 100)}`)
    top.children.push(
      clip('top-clip', box('M9 22 C9 12 21 12 21 22 L21 62 C21 72 7 72 7 62 L7 30 C7 24 15 24 15 30 L15 58'), '#837f74', 3.2),
      clip('top-clip-shine', box('M9 22 C9 12 21 12 21 22 L21 62'), '#a7a396', 1.2),
    )
    top.children.find((c) => c.id === 'top-clip-shine').shadow = undefined

    // ---- section heads: a stamped plate turned -1.6°, its line under it
    const heads = [
      [home, 'board'],
      [night, 'documents'],
      [night, 'timeline'],
      [notes, 'notes'],
    ]
    for (const [page, sec] of heads) {
      const g = get(page, sec)
      get(page, `${sec}-t1`).role = 'heading'
      const plate = tilt(g, [`${sec}-b1`, `${sec}-t1`], -1.6, { id: `${sec}-head` })
      stampIn(plate, 20, 0)
      animate(get(page, `${sec}-t2`), 'rise', { duration: 650, delay: 120, order: 21, easing: 'settle', params: { distance: 16 } })
    }

    // ---- the board: the cork, thirteen items pinned askew, the strings over them
    const board = get(home, 'board')
    const sec = draft.sections.find((x) => x.key === 'board')
    const frame = board.children.find((c) => c.id === 'board-b3')
    const cork = picture('coldcase-cork.webp', { id: 'board-cork', x: frame.x, y: frame.y, width: frame.width, height: frame.height }, { radius: 3 })
    cork.shadow = { x: 0, y: 18, blur: 50, color: 'rgba(35, 18, 2, 0.6)' }
    board.children.splice(board.children.indexOf(frame), 0, cork)
    // the five photographs, where the site's canvases are
    const scenes = ['overexposed', 'lot', 'kiosk', 'piling', 'kettle']
    draft.report.canvases
      .filter((c) => c.section === 'board')
      .forEach((c, i) => {
        const pic = picture(`coldcase-photo-${scenes[i]}.webp`, { id: `board-photo${i + 1}`, x: R(c.x), y: R(c.y - sec.y), width: R(c.width), height: R(c.height) })
        const skin = board.children.filter((k) => /^board-b\d+$/.test(k.id) && metaOf.get(k.id)?.cls === 'item-skin')[[0, 1, 2, 3, 4][i]]
        board.children.splice(board.children.indexOf(skin) + 1, 0, pic)
      })
    // the items in the site's manifest order, with their turns (js/board.js)
    const ITEMS = [
      ['p5', 1.5], ['p1', -3], ['p2', 2.2], ['p3', -2], ['p4', -1.8], ['brandt', 1.8], ['count', -1.5],
      ['elks', -2.2], ['ticket', -4], ['match', 3], ['map', 1.2], ['steno', -2.5], ['tide', 2],
    ]
    const ids = draft.elements.filter((e) => e.section === 'board').map((e) => e.el.id)
    const skins = ids.filter((id) => /^board-b\d+$/.test(id) && metaOf.get(id)?.cls === 'item-skin')
    const strings = ids.filter((id) => /^board-s\d+$/.test(id) && Number(id.slice(7)) >= Number(ids.find((x) => /^board-s\d+$/.test(x) && (metaOf.get(x)?.paths ?? 0) >= 11)?.slice(7) ?? 1e9))
    const itemGroups = {}
    skins.forEach((skin, i) => {
      const [key, rot] = ITEMS[i]
      const from = ids.indexOf(skin)
      const to = i + 1 < skins.length ? ids.indexOf(skins[i + 1]) : ids.indexOf(strings[0] ?? 'board-t54')
      let members = ids.slice(from, to).filter((id) => !strings.includes(id) && board.children.some((c) => c.id === id))
      if (key.startsWith('p')) members = [skin, `board-photo${['p5', 'p1', 'p2', 'p3', 'p4'].indexOf(key) + 1}`, ...members.slice(1)]
      const s = board.children.find((c) => c.id === skin)
      const own = {}
      for (const id of members) if (metaOf.get(id)?.cls === 'etag') own[id] = R(angle(metaOf.get(id)))
      for (const id of members) if (metaOf.get(id)?.cls === 'etag') own[id.replace(/-b(\d+)$/, (m, n) => `-t${n}`)] = 0
      const g = tilt(board, members, rot, { id: `board-${key}`, role: 'item' }, { box: { x: s.x, y: s.y, width: s.width, height: s.height }, own })
      // the evidence tags: their own turn, the label with them
      for (const c of g.children) if (metaOf.get(c.id)?.cls === 'etag') c.rotation = own[c.id] ?? 0
      g.children.find((c) => c.id === skin).shadow = { x: 2, y: 5, blur: 10, color: 'rgba(25, 12, 0, 0.45)' }
      itemGroups[key] = g
    })
    // the strings and pins above the items: shadows, threads, then each pin's head
    const sOf = (id) => board.children.find((c) => c.id === id)
    const ropeIds = strings.filter((id) => (metaOf.get(id)?.paths ?? 0) >= 11)
    const pinIds = strings.filter((id) => !ropeIds.includes(id))
    const ropes = wrap(board, ropeIds, { id: 'board-strings' })
    ropes.deco = 'ornament'
    const pins = wrap(board, pinIds, { id: 'board-pins' })
    void sOf
    // boot: the items pin on one by one in the site's order (+260 ms, then 85 ms apart),
    // falling 22 px; then the strings draw and the pins show
    const ORDER = ['p5', 'p1', 'count', 'brandt', 'steno', 'p2', 'elks', 'match', 'ticket', 'p4', 'map', 'p3', 'tide']
    ORDER.forEach((key, i) =>
      animate(itemGroups[key], 'drop', { duration: 500, delay: i ? 85 : 260, order: 30, params: { height: 22, rotate: 0 } }),
    )
    animate(pins, 'fade', { duration: 300, delay: 200, order: 31 })
    animate(ropes.children[1], 'draw-on', { duration: 1600, delay: 0, order: 32, params: { fill: 0 } })
    animate(ropes.children[0], 'fade', { duration: 600, delay: 900, order: 33 })
    for (const g of Object.values(itemGroups)) animate(g, 'hover-lift', { trigger: 'hover', duration: 200 })

    // ---- the inventory: a typed sheet turned -0.35°, its rows lifting on hover
    const docs = get(night, 'documents')
    const sheetIds = docs.children.filter((c) => c.y >= 195 && c.id !== 'documents-head').map((c) => c.id)
    const sheet = tilt(docs, sheetIds, -0.35, { id: 'documents-sheet' }, { box: (() => { const b = docs.children.find((c) => c.id === 'documents-b2'); return { x: b.x, y: b.y, width: b.width, height: b.height } })() })
    sheet.children.find((c) => c.id === 'documents-b2').shadow = { x: 0, y: 10, blur: 24, color: 'rgba(60, 40, 10, 0.3)' }
    animate(sheet, 'rise', { duration: 650, order: 22, easing: 'settle', params: { distance: 16 } })

    // ---- the night: each entry rises, its time settles from 1.25, the circles draw
    const tl = get(night, 'timeline')
    const dots = tl.children.filter((c) => c.type === 'shape' && c.shapeId === 'circle' && c.width < 12).sort((a, b) => a.y - b.y)
    dots.forEach((dot, i) => {
      const y0 = dot.y - 12
      const y1 = i + 1 < dots.length ? dots[i + 1].y - 12 : tl.height
      const members = tl.children.filter((c) => c !== dot && c.type !== 'group' && c.x >= 300 && c.y >= y0 && c.y < y1 && !/-p1-left$/.test(c.id)).map((c) => c.id)
      const entry = wrap(tl, [dot.id, ...members], { id: `timeline-entry${i + 1}`, role: 'item' })
      animate(entry, 'rise', { duration: 650, order: 40 + i, easing: 'settle', params: { distance: 16 } })
      const time = entry.children.find((c) => c.type === 'text' && c.fontFamily === 'Stardos Stencil')
      if (time) animate(time, 'scale-in', { duration: 450, delay: 60, order: 40 + i, easing: 'overshoot', params: { from: 1.25 } })
      // the grease-pencil circles round the three contradictions
      for (const c of entry.children)
        if (c.type === 'shape' && c.path) {
          c.strokeStyle = 'solid'
          animate(c, 'draw-on', { duration: 1100, delay: 350, order: 40 + i, params: { fill: 0 } })
        }
    })

    // ---- what Quist kept: four memo pages, each pinned askew with tape
    const memos = get(notes, 'notes')
    const pages = memos.children.filter((c) => c.type === 'shape' && c.width > 600).sort((a, b) => a.y - b.y)
    pages.forEach((p, i) => {
      const y1 = i + 1 < pages.length ? pages[i + 1].y - 15 : memos.height
      const members = memos.children.filter((c) => c.type !== 'group' && c.y >= p.y - 15 && c.y < y1).map((c) => c.id)
      const tape = members.find((id) => /-p\d+$/.test(id))
      const own = tape ? { [tape]: 1.5 } : {}
      const g = tilt(memos, members, angle(metaOf.get(p.id)), { id: `notes-memo${i + 1}`, role: 'item' }, { box: { x: p.x, y: p.y, width: p.width, height: p.height }, own })
      const paper = g.children.find((c) => c.id === p.id)
      paper.shadow = { x: 0, y: 8, blur: 20, color: 'rgba(60, 40, 10, 0.28)' }
      // the bond's grain at half strength, as the site lays it over each page
      const grain = picture('coldcase-grain.webp', { id: `${p.id}-grain`, x: paper.x, y: paper.y, width: paper.width, height: paper.height }, { opacity: 0.5, rotation: paper.rotation ?? 0 })
      delete grain.role
      grain.deco = 'texture'
      g.children.splice(g.children.indexOf(paper) + 1, 0, grain)
      animate(g, 'rise', { duration: 650, order: 60 + i, easing: 'settle', params: { distance: 16 } })
    })

    // ---- the footer: the open stamp, and the file's three sheets
    everywhere(t, 'foot', (g, page) => {
      const st = tilt(g, ['foot-b2', 'foot-t1'], -2, { id: 'foot-status' })
      stampIn(st, 70, 0)
      const line = g.children.find((c) => c.id === 'foot-t3')
      const sheets = t.pages.map((p, i) => ({
        id: `foot-sheet${i + 1}`,
        role: 'nav',
        type: 'text',
        x: 300 + i * 290,
        y: R(line.y + line.height + 22),
        width: 260,
        height: 20,
        rotation: 0,
        opacity: 1,
        text: `SHEET ${i + 1} · ${p.name.toUpperCase()}`,
        fontFamily: 'Courier Prime',
        fontSize: 12,
        fontWeight: 700,
        italic: false,
        underline: p.id === page.id,
        strike: false,
        align: 'center',
        lineHeight: 1.6,
        letterSpacing: 0.12,
        color: p.id === page.id ? '#a8241b' : '#4a4234',
        autoHeight: true,
        link: { page: p.id },
      }))
      g.children.push(...sheets)
      for (const s of sheets) animate(s, 'hover-underline', { trigger: 'hover', duration: 300 })
    })
  },
}

/**
 * A stamp the site turns itself (its own transform): the extract measures its border box
 * unturned; the word goes back to the box's middle and the two turn together.
 */
function plate(group, boxId, textId, deg, id) {
  const g = wrap(group, [boxId, textId], { id })
  const b = g.children.find((c) => c.id === boxId)
  const t = g.children.find((c) => c.id === textId)
  t.x = Math.round((b.x + (b.width - t.width) / 2) * 10) / 10
  t.y = Math.round((b.y + (b.height - t.height) / 2 + 2) * 10) / 10
  g.rotation = deg
  return g
}
