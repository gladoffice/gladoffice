// SPDX-License-Identifier: MIT
// TheGallery/grafik → website-grafik-tg19: the import's decisions for this site
// (docs/spec/template-semantics.md, Imported website templates; README.md, The plan file).
import { animate, everywhere, get, inSection, wrap } from '../kit.mjs'

const RED = '#da291c'
const WALL = '#edeff1'

export default {
  // lay the page out at the full 1440 (no scrollbar gutter), as the template's width
  prepare: `
    const s = document.createElement('style')
    s.textContent = 'html{scrollbar-width:none}'
    document.head.appendChild(s)`,

  name: 'Grafik',
  author: 'Opus 5.5 xhigh',
  description:
    'A Basel poster exhibition set on a strict twelve-column grid: one grotesque, red rules, eight Swiss Style posters drawn in flat geometry, and the grid itself drawn in red.',
  tags: [
    'website',
    'exhibition',
    'museum',
    'swiss style',
    'poster',
    'graphic design',
    'grid',
    'typography',
    'minimal',
    'red',
    'basel',
  ],
  styles: ['swiss'],
  looks: ['modular-grid', 'oversized-type'],
  // display type the role inference takes for body or UI text (AUTHORING.md, Web type scale)
  roles: {
    'wand-x33': 'heading',
  },
  // by Codex gpt-6.1-sol (xhigh), 2026-10-23
  i18n: {
    zh: {
      name: "Grafik海报展",
      description: "巴塞尔海报展采用严整十二栏网格：单款无衬线体、红色分隔线、八幅平面几何绘制的瑞士风格海报，网格亦以红线勾出。",
      tags: ["网站", "展览", "博物馆", "瑞士风格", "海报", "平面设计", "网格", "字体排印", "极简", "红色", "巴塞尔"],
    },
    fr: {
      name: "Grafik",
      description: "Une exposition d’affiches à Bâle sur une grille stricte de douze colonnes, avec une seule police grotesque, des filets rouges, huit affiches de style suisse en géométrie plane et la grille elle-même tracée en rouge.",
      tags: ["site web", "exposition", "musée", "style suisse", "affiche", "graphisme", "grille", "typographie", "minimaliste", "rouge", "Bâle"],
    },
  },

  header: 'top',
  footer: 'foot',
  pages: [
    { id: 'home', name: 'Exhibition', role: 'home', sections: ['mast', 'stil'] },
    { id: 'wall', name: 'Poster wall', role: 'work', sections: ['wand'] },
    { id: 'chronology', name: 'Chronology', role: 'about', sections: ['chronik', 'besuch'] },
  ],
  // the header is in the flow (sticky), so each page's first section leaves it room
  crop: { mast: [-57, 663], wand: [-57, 1576], chronik: [-57, 1389] },
  links: { stil: 'home', wand: 'wall', chronik: 'chronology', besuch: 'chronology' },
  drop: [
    // the "G" keys in the copy (the grid is shown on the page instead) and the posters'
    // feTurbulence grain rectangles, which no shape can draw
    'stil-b1',
    'stil-t8',
    'foot-b2',
    'foot-t3',
    { section: '^wand$', id: '^wand-s(16|31|46)$' },
  ],

  replace: [
    // the grid is drawn on the page; there is no key to press
    {
      from: 'Press , or the raster button above, to see it drawn in red.',
      to: 'On this page it is drawn in red, column by column.',
    },
    { from: 'Press  to check our work.', to: 'Its red grid is drawn under «der stil».' },
    // real organisations and trademarks become generic (historical figures stay)
    { from: 'the Kunstgewerbeschule Zürich', to: 'Zürich’s school of arts and crafts' },
    {
      from: 'Akzidenz-Grotesk at first, then the new grotesques of 1957',
      to: 'the old jobbing grotesques at first, then the new ones of 1957',
    },
    { from: /Geigy.s pharmaceutical graphics/, to: 'a Basel drug maker’s pharmaceutical graphics' },
    { from: 'the trilingual quarterly Neue Grafik', to: 'a trilingual quarterly from Zürich' },
    {
      from: 'The Hochschule für Gestaltung opens in Ulm.',
      to: 'A new school of design opens in Ulm.',
    },
    {
      from: /Neue Haas Grotesk \(Miedinger and Hoffmann, Basel\) and Univers \(Frutiger\) are released/,
      to: 'one cut in Basel, one in Paris — two new sans-serifs are released',
    },
    { from: 'launch the quarterly Neue Grafik in Zürich', to: 'launch a design quarterly in Zürich' },
    {
      from: 'The Stempel foundry renames Neue Haas Grotesk for export. The new name: Helvetica. Switzerland becomes a typeface.',
      to: 'A German foundry renames the Basel grotesque for export, after the Latin name of the country. Switzerland becomes a typeface.',
    },
    {
      from: 'Unimark International is founded',
      to: 'a new international design consultancy is founded',
    },
    // poster copy: real institutions become invented ones
    { from: 'kammerorchester basel · leitung erich brunner', to: 'kammerensemble am rhein · leitung erich brunner' },
    { from: 'filmklub im museum zürich', to: 'filmklub am limmatquai' },
    { from: 'allgemeine gewerbeschule basel', to: 'fachschule für grafik am rhein' },
    { from: 'kunsthalle winterthur', to: 'ausstellungshaus am stadtgarten' },
    { from: 'mustermesse basel · halle 14', to: 'messe am rhein · halle 14' },
    { from: 'verkehrsverein graubünden', to: 'gästebund graubünden' },
    { from: 'Select any sheet to open its catalogue entry at full size.', to: 'Each sheet hangs with its catalogue number.' },
    // an invented street and tram stop
    { from: 'rittergasse 21', to: 'plakatgasse 21' },
    { from: 'tram 2 und 15 bis kunstmuseum,', to: 'tram 2 und 15 bis plakatgasse,' },
  ],

  compare: [
    { at: 0, page: 'home', y: 0, label: 'masthead' },
    { at: 700, page: 'home', y: 700, label: 'der stil' },
    { at: 1693, page: 'wall', y: 57, label: 'poster wall' },
    { at: 2400, page: 'wall', y: 764, label: 'second row' },
    { at: 3270, page: 'chronology', y: 58, label: 'chronology' },
    { at: 4536, page: 'chronology', y: 1327, label: 'visit and footer' },
  ],

  notes: [
    'motion: the raster (home/stil-raster) → the site toggles a page-wide red 12-column grid with the raster button or the G key (columns grow down 22 ms apart, then the 24 px baseline fades in). There is no click trigger on websites: here the grid is drawn over the essay, the page the copy points to, with radial-stagger (origin left, of wipe from the top, spread 240) when it scrolls into view, and the raster button links there.',
    'not carried: the FLIP zoom of a poster into its catalogue dialog with prev/next (no modal on websites; each poster lifts on hover), the G key, the 3:4 dialog crop marks and dimension labels.',
    'look: the posters drop the SVG feTurbulence grain over «das neue kino», «im zweifel: halt!» and «winter in graubünden» (no shape draws noise).',
    'look: the giant «e» of «typographie» and the quarter rings of «musik unserer zeit» are cropped by the poster in the site; the rings are drawn as quarter arcs and the «e» is cropped by wall-coloured mats (wand-e-mat1, wand-e-mat2).',
    'motion: the site uses one sharp ease, cubic-bezier(0.32, 0, 0.06, 1); the named reveal ease (0.16, 1, 0.3, 1) is the nearest.',
  ],

  finish(t, { draft, plan }) {
    const [home, wall, chronology] = t.pages
    for (const page of t.pages) page.background = '#ffffff'

    // the header is sticky: it stays at the top of the window, every page
    everywhere(t, 'top', (g) =>
      animate(g, 'fixed-backdrop', { trigger: 'scroll', duration: 1000, params: { span: 'page' } }),
    )
    // nav: the site's 2 px red underline on hover; in-page links for sections below a page top
    for (const n of [2, 3, 4, 5])
      everywhere(t, `top-t${n}`, (el) => animate(el, 'hover-underline', { trigger: 'hover', duration: 160 }))
    everywhere(t, 'top-t2', (el) => (el.link = { page: 'home', element: 'stil' }))
    everywhere(t, 'top-t5', (el) => (el.link = { page: 'chronology', element: 'besuch' }))
    everywhere(t, 'top-t1', (el) => (el.link = { page: 'home' }))
    // the raster button: a red outline that fills on hover and leads to the drawn grid
    everywhere(t, 'top', (g) => {
      const btn = wrap(g, ['top-b2', 'top-b3', 'top-t6', 'top-t7'], { id: 'top-raster' })
      btn.link = { page: 'home', element: 'stil' }
      animate(btn.children.find((c) => c.id === 'top-b2'), 'hover-fill', {
        trigger: 'hover',
        duration: 120,
        params: { color: 'rgba(218, 41, 28, 0.14)' },
      })
    })

    // the masthead: "the sentence ends" (fonts ready → rule, title, languages, meta, full stop)
    const ease = 'reveal'
    get(home, 'mast-t1').role = 'title'
    animate(get(home, 'mast-b1'), 'wipe', { duration: 620, order: 1, easing: ease })
    animate(get(home, 'mast-t1'), 'text-rise', { duration: 560, delay: 100, order: 2, easing: ease })
    animate(get(home, 'mast-t2'), 'text-rise', { duration: 560, delay: 120, order: 3, easing: ease })
    animate(get(home, 'mast-t3'), 'text-rise', { duration: 560, delay: 60, order: 4, easing: ease })
    animate(get(home, 'mast-t4'), 'text-rise', { duration: 560, delay: 60, order: 5, easing: ease })
    const meta = wrap(get(home, 'mast'), ['mast-t5', 'mast-t6', 'mast-t7', 'mast-t8'], { id: 'mast-meta' })
    animate(meta, 'fade', { duration: 480, delay: 180, order: 6, easing: ease })
    animate(get(home, 'mast-b2'), 'scale-in', {
      duration: 200,
      delay: 160,
      order: 7,
      easing: ease,
      params: { from: 0 },
    })

    // der stil: the raster drawn over the essay (12 columns, 24 px gutters, 24 px baseline)
    const stil = get(home, 'stil')
    const x0 = 104.8
    const colW = (1230.4 - 11 * 24) / 12
    const cols = Array.from({ length: 12 }, (_, i) => ({
      id: `stil-raster-c${i + 1}`,
      deco: 'ornament',
      type: 'shape',
      shapeId: 'rect',
      x: Math.round((x0 + i * (colW + 24)) * 10) / 10,
      y: 0,
      width: Math.round(colW * 10) / 10,
      height: stil.height,
      rotation: 0,
      opacity: 1,
      fill: 'rgba(218, 41, 28, 0.03)',
      stroke: 'rgba(218, 41, 28, 0.55)',
      strokeWidth: 1,
      strokeStyle: 'solid',
    }))
    const rows = []
    for (let y = 24; y < stil.height; y += 24) rows.push(y)
    const baseline = {
      id: 'stil-raster-baseline',
      deco: 'ornament',
      type: 'shape',
      shapeId: 'rect',
      path: rows.map((y) => `M0 ${((y / stil.height) * 100).toFixed(3)} L100 ${((y / stil.height) * 100).toFixed(3)}`).join(' '),
      x: 0,
      y: 0,
      width: 1440,
      height: stil.height,
      rotation: 0,
      opacity: 1,
      fill: 'transparent',
      stroke: 'rgba(218, 41, 28, 0.14)',
      strokeWidth: 1,
      strokeStyle: 'solid',
    }
    const raster = {
      id: 'stil-raster',
      type: 'group',
      x: 0,
      y: 0,
      width: 1440,
      height: stil.height,
      rotation: 0,
      opacity: 1,
      children: [baseline, { id: 'stil-raster-columns', type: 'group', x: cols[0].x, y: 0, width: cols[11].x + cols[11].width - cols[0].x, height: stil.height, rotation: 0, opacity: 1, children: cols.map((c) => ({ ...c, x: Math.round((c.x - cols[0].x) * 10) / 10 })) }],
    }
    stil.children.push(raster)
    animate(raster.children[1], 'radial-stagger', {
      duration: 540,
      order: 10,
      easing: ease,
      params: { origin: 'left', of: 'wipe', dir: 'top', spread: 240, jitter: 0 },
    })
    animate(baseline, 'fade', { duration: 240, delay: 330, order: 11, easing: ease })

    // the poster wall: each sheet is a card (its shadow, its quarter rings cropped, its caption)
    const wand = get(wall, 'wand')
    const sheets = draft.svgs
      .filter((v) => v.section === 'wand')
      .map((v) => inSection(draft, plan, 'wand', v))
      .map((b) => [b.x, b.y])
    const W = 289.6
    const H = 409.6
    // «musik unserer zeit»: concentric rings round the sheet's corner → quarter arcs
    for (let n = 2; n <= 8; n++) {
      const ring = get(wall, `wand-s${n}`)
      const r = ring.width / 2
      Object.assign(ring, { width: r, height: r, path: 'M0 100 C0 44.77 44.77 0 100 0' })
    }
    // «typographie»: the letter is cropped by the sheet; wall-coloured mats crop it here
    const e = get(wall, 'wand-x11')
    // the validator's largest size is 600: the letter shrinks about its baseline
    e.y = Math.round((e.y + e.height * 0.78 * (1 - 600 / e.fontSize)) * 10) / 10
    e.height = Math.round(e.height * (600 / e.fontSize) * 10) / 10
    e.width = Math.round(e.width * (600 / e.fontSize) * 10) / 10
    e.fontSize = 600
    const mat = (id, x, y, w, h) => ({
      id,
      deco: 'ground',
      type: 'shape',
      shapeId: 'rect',
      x,
      y,
      width: w,
      height: h,
      rotation: 0,
      opacity: 1,
      fill: WALL,
      strokeWidth: 0,
    })
    wand.children.splice(
      wand.children.indexOf(e) + 1,
      0,
      mat('wand-e-mat1', sheets[2][0] + W, sheets[2][1] - 80, sheets[3][0] - sheets[2][0] - W, H + 120),
      mat('wand-e-mat2', sheets[2][0] - 24, sheets[2][1] + H, W + 220, 160),
    )
    for (const [i, [x, y]] of sheets.entries()) {
      const inside = (c) => {
        const cx = c.x + c.width / 2
        const cy = c.y + c.height / 2
        return cx >= x - 2 && cx <= x + W + 2 && cy >= y - 2 && cy <= y + H + 140
      }
      const ids = wand.children.filter((c) => c.id !== 'wand-b1' && inside(c)).map((c) => c.id)
      if (i === 2) ids.push('wand-x11', 'wand-e-mat1', 'wand-e-mat2')
      if (i === 3) {
        // «ballett 65»: the black disc runs past the sheet's right edge in the SVG's crop
        const m = mat('wand-moon-mat', x + W, y - 10, 1440 - x - W, H + 20)
        const last = Math.max(...ids.map((id) => wand.children.findIndex((c) => c.id === id)))
        wand.children.splice(last + 1, 0, m)
        ids.push(m.id)
      }
      // the sheet's paper and shadow under its drawing
      const paper = mat(`wand-sheet${i + 1}`, x, y, W, H)
      paper.fill = '#ffffff'
      paper.deco = 'card'
      paper.shadow = { x: 0, y: 14, blur: 36, color: 'rgba(20, 20, 20, 0.16)' }
      const first = Math.min(...ids.map((id) => wand.children.findIndex((c) => c.id === id)))
      wand.children.splice(first, 0, paper)
      const card = wrap(wand, [paper.id, ...new Set(ids)], { id: `wand-werk${i + 1}`, role: 'item' })
      animate(card, 'hover-lift', { trigger: 'hover', duration: 160 })
    }
    // the wall reads as one gallery
    wrap(wand, sheets.map((_, i) => `wand-werk${i + 1}`), { id: 'wand-wall', role: 'collection' })

    // the footer mark: one line with red separators (the draft split it into overlapping boxes)
    everywhere(t, 'foot', (g) => {
      const parts = g.children.filter((c) => /^foot-t1(-r\d)?$/.test(c.id))
      const [first] = parts
      const run = (text, color) => ({ text, color })
      Object.assign(first, {
        text: 'grafik · graphisme · graphic design',
        width: 640,
        paragraphs: [
          {
            runs: [
              run('grafik ', '#ffffff'),
              run('·', RED),
              run(' graphisme ', '#ffffff'),
              run('·', RED),
              run(' graphic design', '#ffffff'),
            ],
          },
        ],
      })
      g.children = g.children.filter((c) => !parts.slice(1).includes(c))
    })

    // chronology and visit stay still, as the site (it has no scroll reveals)
    void chronology
  },
}
