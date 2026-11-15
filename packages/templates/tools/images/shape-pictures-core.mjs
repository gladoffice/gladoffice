// SPDX-License-Identifier: MIT
/**
 * Shape retrofit: which existing rectangular pictures could be cut to a shape, and which
 * shape (AUTHORING.md, shaped pictures; TASTE.md §11). Pure: the CLI
 * (tools/images/shape-pictures.mjs) supplies the templates and the asset manifest.
 *
 *   findCandidates(t, { assets }) → { candidates: [{ pageIndex, pageId, el, box, … }], rejects }
 *   templateMood(t)               → 'playful' | 'organic' | 'elegant'
 *   selectByRatio(candidates, r)  → the share r of the candidates, spread over categories
 *   chooseShapes(t, picks)        → Map<'pageId/elementId', { shape, mood, ground }>
 *   applyChoices(t, choices)      → a copy with those pictures cut (mask or radius, ring)
 *
 * Conservative on purpose: a picture is a candidate only when cutting it cannot hide
 * text, break a grid, or turn a background into a blob.
 */
import { createHash } from 'node:crypto'

/**
 * The masks the tool may write, all from the Crop to shape menu
 * (packages/artboard/src/utils/mask.ts). Not flower-5: its petal clefts reach a third of
 * the way in and cut the subject in the middle of most pictures (seen in the 2026-10-19
 * sample renders).
 */
export const TOOL_MASKS = [
  'squircle',
  'pill',
  'arch',
  'blob-1',
  'blob-2',
  'blob-3',
  'cloud',
  'droplet',
  'leaf',
  'heart',
  'star-5',
  'seal',
]

export const RULES = {
  /** box aspect (width / height) a candidate may have: 3:4 to 4:3, both included */
  minAspect: 0.745,
  maxAspect: 1.34,
  /** a candidate covers less than this share of the page */
  maxPageShare: 0.45,
  /** px within which a box "touches" a page edge */
  edgeTolerance: 2,
  /** degrees a candidate may be rotated */
  maxRotation: 3,
  /** this many same-size pictures on a page make a grid */
  gridCount: 3,
  /** mobile-app screens: only pictures up to this share of the screen width (avatars, thumbs) */
  appMaxWidthShare: 0.5,
  /** accent shapes (ACCENT_ONLY) only on pictures under this share of the page */
  maxAccentShare: 0.12,
}

/**
 * Categories where the rectangle is the norm, and why. Decided per category (2026-10-19):
 * - logo: the picture is the mark itself; cutting it changes the logo.
 * - photo-collage: the tiled frames are the design.
 * - infographic: pictures sit in data layouts and keys; a blob there reads as an error.
 * - youtube-thumbnail: full-frame shots and cut-outs, read at thumbnail size.
 * - banner: strips; their pictures are wide, and a shaped one looks lost.
 * - website: heroes and galleries stay rectangular; pictures further down (about,
 *   features, team) may be shaped (see websitePicture).
 * - mobile-app: screens and cards stay rectangular; small pictures (avatars,
 *   thumbnails) may be shaped (RULES.appMaxWidthShare).
 * Every other category is allowed and left to the geometric rules.
 */
export const SKIP_CATEGORIES = new Set([
  'logo',
  'photo-collage',
  'infographic',
  'youtube-thumbnail',
  'banner',
])

/**
 * Templates the tool never touches, with the reason:
 * - card-moon-study-eid-g9000: the owner's choice (2026-10-19), the moon stays in its square.
 * - presentation-okinawa-festival-compass-g4030, website-amman-night-games-g8214: so-so in the
 *   sample renders (2026-10-19); the leaf and the star cut too much of the scene.
 */
export const EXCLUDED_TEMPLATES = new Set([
  'card-moon-study-eid-g9000',
  'presentation-okinawa-festival-compass-g4030',
  'website-amman-night-games-g8214',
])

const near = (a, b, tol) => Math.abs(a - b) <= tol

export function hash(s) {
  return createHash('sha256').update(s).digest().readUInt32BE(0)
}

/**
 * Every element of a page with its absolute box (group offsets applied, nested groups too),
 * and the website section / collection it sits in.
 */
export function pageBoxes(elements) {
  const out = []
  const visit = (els, ox, oy, ctx) => {
    for (const el of els) {
      const box = { x: ox + el.x, y: oy + el.y, w: el.width, h: el.height }
      out.push({ el, box, ...ctx })
      if (el.type === 'group') {
        const inner = { ...ctx }
        if (el.role === 'section' && el.section) inner.section = el.section
        if (el.role === 'collection' || el.role === 'item') inner.inCollection = true
        const turn = (((el.rotation ?? 0) % 360) + 360) % 360
        if (Math.min(turn, 360 - turn) > 0.5) inner.rotatedGroup = true
        visit(el.children ?? [], box.x, box.y, inner)
      }
    }
  }
  visit(elements, 0, 0, {})
  return out
}

export function overlaps(a, b, tol = 1) {
  return (
    Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > tol &&
    Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > tol
  )
}

/** a shape that frames the picture: the same box, a mat around it, or an offset block */
export function framesPicture(s, p) {
  const tolW = Math.max(6, p.w * 0.04)
  const tolH = Math.max(6, p.h * 0.04)
  const sameSize = near(s.w, p.w, tolW) && near(s.h, p.h, tolH)
  // the same box, or a "shadow block" of the same size moved a little
  if (sameSize && near(s.x, p.x, p.w * 0.12) && near(s.y, p.y, p.h * 0.12)) return true
  // a mat or frame: contains the picture with a narrow margin on every side
  const mx = p.w * 0.1
  const my = p.h * 0.1
  return (
    s.x <= p.x + 1 &&
    s.y <= p.y + 1 &&
    s.x + s.w >= p.x + p.w - 1 &&
    s.y + s.h >= p.y + p.h - 1 &&
    p.x - s.x <= mx &&
    p.y - s.y <= my &&
    s.x + s.w - (p.x + p.w) <= mx &&
    s.y + s.h - (p.y + p.h) <= my
  )
}

/** the picture spans a panel (a column, a band) from side to side or top to bottom */
export function fillsPanel(s, p, W) {
  const tol = Math.max(2, W * 0.004)
  const inside =
    s.x <= p.x + tol &&
    s.y <= p.y + tol &&
    s.x + s.w >= p.x + p.w - tol &&
    s.y + s.h >= p.y + p.h - tol
  if (!inside) return false
  const left = near(s.x, p.x, tol)
  const right = near(s.x + s.w, p.x + p.w, tol)
  const top = near(s.y, p.y, tol)
  const bottom = near(s.y + s.h, p.y + p.h, tol)
  return (
    (left && right) ||
    (top && bottom) ||
    Number(left) + Number(right) + Number(top) + Number(bottom) >= 2
  )
}

/**
 * The picture is one half of a pair of tiles: a block of the same height beside it, or of
 * the same width above or below it, a narrow gutter apart. Cut to a shape, the pair breaks.
 */
export function besideBlock(s, p, W, H) {
  const gapX = W * 0.04
  const gapY = H * 0.04
  const tolH = Math.max(3, p.h * 0.04)
  const tolW = Math.max(3, p.w * 0.04)
  const rowMate =
    near(s.y, p.y, tolH) &&
    near(s.y + s.h, p.y + p.h, tolH) &&
    ((s.x >= p.x + p.w - 1 && s.x - (p.x + p.w) <= gapX) ||
      (s.x + s.w <= p.x + 1 && p.x - (s.x + s.w) <= gapX))
  const columnMate =
    near(s.x, p.x, tolW) &&
    near(s.x + s.w, p.x + p.w, tolW) &&
    ((s.y >= p.y + p.h - 1 && s.y - (p.y + p.h) <= gapY) ||
      (s.y + s.h <= p.y + 1 && p.y - (s.y + s.h) <= gapY))
  return rowMate || columnMate
}

/**
 * Another picture (an empty frame too) in the same row: it overlaps most of the picture's
 * height, a narrow gutter beside it. A row of pictures reads as a set of frames.
 */
export function rowMate(o, p, W) {
  const shared = Math.min(o.y + o.h, p.y + p.h) - Math.max(o.y, p.y)
  if (shared < 0.8 * Math.min(o.h, p.h)) return false
  const gap = o.x >= p.x + p.w - 1 ? o.x - (p.x + p.w) : p.x - (o.x + o.w)
  return gap >= -1 && gap <= W * 0.06
}

/** prompt text with the "no text, no people" clauses and "blank label" phrases removed */
const positive = (text) =>
  text
    .toLowerCase()
    .replace(/\b(no|without|avoid|not|never|free of)\b[^.;:]*/g, ' ')
    .replace(/\b(blank|unlettered|unmarked|unlabelled|unlabeled|wordless)\s+\w+/g, ' ')

/** the colour behind a picture: the last filled shape under its centre, else the page */
export function groundBehind(all, entry, page) {
  const cx = entry.box.x + entry.box.w / 2
  const cy = entry.box.y + entry.box.h / 2
  let ground = typeof page.background === 'string' ? page.background : null
  for (const e of all) {
    if (e === entry) break
    const { el, box } = e
    // only solid fills count: 'transparent', gradients and pictures do not hide the ground
    if (el.type !== 'shape' || !/^#[0-9a-f]{6}$/i.test(el.fill ?? '') || (el.opacity ?? 1) < 0.5)
      continue
    if (cx >= box.x && cx <= box.x + box.w && cy >= box.y && cy <= box.y + box.h) ground = el.fill
  }
  return ground
}

/** the subject words of an asset prompt, with the negated clauses removed */
export function subjectText(asset) {
  const raw = `${asset?.description ?? ''} ${asset?.prompt ?? ''}`.toLowerCase()
  const subject = raw.match(/subject[^:]*:([^]*?)(?:composition|light|palette|medium|$)/)
  return positive(subject ? `${asset?.description ?? ''} ${subject[1]}` : raw)
}

const TEXT_LIKE =
  /\b(map|maps|chart|charts|diagram|infographic|screenshot|interface|dashboard|signage|signboard|lettering|typography|calligraphy|newspaper|poster|menu board|book cover|scoreboard|timetable)\b/
const FIGURE =
  /\b(portrait|face|faces|person|people|woman|women|man|men|girl|boy|child|children|kid|kids|baby|chef|musician|dancer|baker|couple|family|student|students|teacher|worker|workers|crowd|figure|figures|character|bride|groom|athlete|player|singer|headshot|selfie|cook|farmer|artist)\b/

/** artwork that draws its own edge (a window frame, a wreath, a vignette): a mask cuts it */
const OWN_EDGE =
  /\b(wreath|garland|window frame|through an? (?:\w+ ){0,3}window|framed|frame of|borders?|bordered|porthole|vignette|isolated on|plain background|postage stamp|keepsake stamp|stamp-edged|perforated|deckled?|torn[- ]edges?|die-cut|scalloped edge)\b/

/** what the picture shows, as far as its asset record tells */
export function pictureSubject(asset) {
  const s = subjectText(asset)
  const all = positive(`${asset?.description ?? ''} ${asset?.prompt ?? ''}`)
  return {
    textLike: TEXT_LIKE.test(s),
    figure: FIGURE.test(s),
    ownEdge: OWN_EDGE.test(all),
    photo: asset?.kind === 'photo',
  }
}

const ASSET_KINDS = new Set(['photo', 'illustration'])

/** a website picture on the first screen or in a hero/gallery band stays a rectangle */
function websitePicture(t, entry) {
  if (entry.section === 'hero' || entry.section === 'gallery') return 'website hero/gallery'
  if (entry.box.y < t.height) return 'website first screen'
  return null
}

/**
 * The pictures of a template that could be cut to a shape, and why the others are not.
 * `assets` maps an asset file name to its manifest entry (with `alpha` when the file has
 * transparency).
 */
export function findCandidates(t, { assets = {} } = {}) {
  const candidates = []
  const rejects = []
  const reject = (reason, pageIndex, el) => rejects.push({ reason, pageIndex, id: el.id })
  t.pages.forEach((page, pageIndex) => {
    const W = t.width
    const H = page.height ?? t.height
    const all = pageBoxes(page.elements ?? [])
    const images = all.filter((e) => e.el.type === 'image')
    const texts = all.filter((e) => e.el.type === 'text')
    const shapes = all.filter((e) => e.el.type === 'shape')
    const sizeKey = (b) => `${Math.round(b.w / 4)}x${Math.round(b.h / 4)}`
    const sizes = new Map()
    for (const e of images) sizes.set(sizeKey(e.box), (sizes.get(sizeKey(e.box)) ?? 0) + 1)
    for (const entry of images) {
      const { el, box } = entry
      const why = (() => {
        if (!el.src) return 'empty frame'
        if (el.role && el.role !== 'picture') return `role ${el.role}`
        if (el.stretch || el.zoom || el.equation || el.generated) return 'special picture'
        if (el.mask || (el.radius ?? 0) !== 0) return 'already shaped'
        if (EXCLUDED_TEMPLATES.has(t.id)) return 'excluded template'
        if (SKIP_CATEGORIES.has(t.category)) return `category ${t.category}`
        if (t.category === 'website') {
          const w = websitePicture(t, entry)
          if (w) return w
        }
        if (t.category === 'mobile-app' && box.w > W * RULES.appMaxWidthShare)
          return 'app screen picture'
        const name = el.src.startsWith('asset:') ? el.src.slice(6) : null
        const asset = name ? assets[name] : null
        if (!asset) return 'not a catalogue asset'
        if (!ASSET_KINDS.has(asset.kind)) return `asset ${asset.kind}`
        if (name.endsWith('.svg')) return 'svg artwork'
        if (asset.alpha) return 'transparent cut-out'
        const rot = (((el.rotation ?? 0) % 360) + 360) % 360
        if (Math.min(rot, 360 - rot) > RULES.maxRotation || entry.rotatedGroup) return 'rotated'
        if ((el.opacity ?? 1) < 0.95) return 'faded'
        if ((box.w * box.h) / (W * H) >= RULES.maxPageShare) return 'background (area)'
        const tol = RULES.edgeTolerance
        const edges =
          (box.x <= tol ? 1 : 0) +
          (box.y <= tol ? 1 : 0) +
          (box.x + box.w >= W - tol ? 1 : 0) +
          (box.y + box.h >= H - tol ? 1 : 0)
        if (edges >= 2) return 'background (bleed)'
        // a shape cut against the page edge looks clipped, not designed
        if (edges === 1) return 'touches page edge'
        if (entry.inCollection) return 'in a collection'
        if (sizes.get(sizeKey(box)) >= RULES.gridCount) return 'grid'
        if (texts.some((x) => overlaps(x.box, box))) return 'under text'
        if (images.some((x) => x !== entry && overlaps(x.box, box, Math.min(box.w, box.h) * 0.1)))
          return 'overlaps a picture'
        if (shapes.some((s) => framesPicture(s.box, box))) return 'framed'
        if (shapes.some((s) => fillsPanel(s.box, box, W))) return 'fills a panel'
        if (shapes.some((s) => besideBlock(s.box, box, W, H))) return 'paired with a block'
        if (
          images.some(
            (x) => x !== entry && (besideBlock(x.box, box, W, H) || rowMate(x.box, box, W)),
          )
        )
          return 'paired with a picture'
        const aspect = box.w / box.h
        if (aspect < RULES.minAspect || aspect > RULES.maxAspect) return 'aspect'
        const subject = pictureSubject(asset)
        if (subject.textLike) return 'text-like artwork'
        if (subject.ownEdge) return 'artwork draws its own edge'
        entry.subject = subject
        entry.ground = groundBehind(all, entry, page)
        return null
      })()
      if (why) reject(why, pageIndex, el)
      else
        candidates.push({
          templateId: t.id,
          category: t.category,
          pageIndex,
          pageId: page.id ?? `p${pageIndex + 1}`,
          el,
          box,
          subject: entry.subject,
          ground: entry.ground,
          // against the screen, not a long web page: what the viewer sees at once
          pageShare: (box.w * box.h) / (W * Math.min(H, t.height)),
        })
    }
  })
  return { candidates, rejects }
}

const PLAYFUL_STYLES = new Set([
  'kawaii',
  'kidcore',
  'naive-doodle',
  'bold-cartoon',
  'crayon-book',
  'finger-paint',
  'balloon',
  'tv-cartoon',
  'rubberhose',
  'web-vector-cartoon',
  'sticker-bomb',
  'pattern-doodle',
  'casual-game',
  'picturebook-modern',
  'storybook-classic',
  'fuse-beads',
  'toy-bricks',
  'felt',
  'memphis',
  'y2k',
  'blobject',
  'acrylic-pop',
  'cutout-animation',
  'shaped-pictures',
  'clay',
  'toy-diorama',
])
const ORGANIC_STYLES = new Set([
  'botanical',
  'watercolor',
  'cottagecore',
  'pressed-flowers',
  'nature-print',
  'still-life',
  'boho',
  'goblincore',
  'fairycore',
  'landscape-illustration',
  'wabi-sabi',
  'ink-wash',
  'gouache-flat',
  'oil-pastel',
  'colored-pencil',
  'paper-layers',
  'embroidery',
])
const ELEGANT_STYLES = new Set([
  'editorial-layout',
  'typographic',
  'photo-editorial',
  'photo-studio',
  'art-deco',
  'art-nouveau',
  'bauhaus',
  'dark-academia',
  'light-academia',
  'japandi',
  'letterpress',
  'foil-stamp',
  'guilloche',
  'negative-space',
  'oversized-type',
  'modular-grid',
  'split-layout',
  'swiss',
  'film-noir',
  'hollywood-regency',
  'danish-modern',
  'wood-engraving',
  'etching',
])
const WORDS = {
  playful:
    /\b(kids?|children|child|birthday|party|parties|baby|babies|pets?|dogs?|cats?|puppy|kitten|toys?|school|playful|fun|funny|cute|kawaii|doodle|cartoon|carnival|candy|ice cream|picnic|camp|games?|balloons?|sticker|nursery|kindergarten|preschool|comic|silly|play|playground|zoo|bubbles|sweets|summer fair)\b/,
  organic:
    /\b(food|garden|gardening|nature|botanical|botany|flowers?|floral|plants?|cafe|café|coffee|tea|matcha|bakery|kitchen|recipe|cooking|restaurant|market|produce|harvest|farm|wellness|yoga|spa|skincare|organic|vegan|eco|forest|outdoors|river|herbal|florist|spring|autumn|pottery|honey|wine|dinner|brunch|picnic|fruit|vegetables?|bread|meal)\b/,
  elegant:
    /\b(wedding|resume|cv|certificate|award|letterhead|gala|luxury|elegant|editorial|minimal|fashion|jazz|theatre|theater|exhibition|museum|gallery|real estate|finance|annual report|consulting|architecture|formal|anniversary|conference|thesis|portfolio|law|bank|corporate|investor|report)\b/,
}
/** a category's own lean, added to the template's words */
const CATEGORY_MOOD = {
  resume: 'elegant',
  certificate: 'elegant',
  letterhead: 'elegant',
  newsletter: 'elegant',
  doc: 'elegant',
  presentation: 'elegant',
  brochure: 'elegant',
  'business-card': 'elegant',
  menu: 'organic',
}

/** the template's mood from its styles and looks, tags, name and category; elegant when unsure */
export function templateMood(t) {
  const score = { playful: 0, organic: 0, elegant: 0 }
  for (const s of [...(t.styles ?? []), ...(t.looks ?? [])]) {
    if (PLAYFUL_STYLES.has(s)) score.playful += 3
    if (ORGANIC_STYLES.has(s)) score.organic += 3
    if (ELEGANT_STYLES.has(s)) score.elegant += 3
  }
  const words = [...(t.tags ?? []), t.name ?? ''].join(' | ').toLowerCase()
  for (const [mood, re] of Object.entries(WORDS)) {
    const g = new RegExp(re.source, 'g')
    score[mood] += 2 * Math.min(3, (words.match(g) ?? []).length)
  }
  if (CATEGORY_MOOD[t.category]) score[CATEGORY_MOOD[t.category]] += 2
  // ties go to the calmer family: elegant, then organic
  let best = 'elegant'
  for (const mood of ['organic', 'playful']) if (score[mood] > score[best]) best = mood
  return best
}

/**
 * Each mood's sets of related shapes: a template takes one set (by its id), and the
 * pictures of a page take shapes from that set (by element id), so two shaped pictures on
 * a page are related, not random. 'circle' is written as `radius: 'circle'`.
 */
export const FAMILIES = {
  playful: [
    ['blob-1', 'blob-2', 'blob-3'],
    ['cloud', 'blob-2'],
    ['seal', 'blob-1'],
    ['heart', 'star-5'],
  ],
  organic: [
    ['blob-1', 'blob-2', 'blob-3'],
    ['leaf', 'blob-2'],
    ['blob-3', 'droplet'],
  ],
  elegant: [
    ['circle', 'arch'],
    ['arch', 'pill'],
    ['squircle', 'circle'],
  ],
}

/**
 * Shapes that only work in a near-square box: they distort when stretched (a squircle
 * stretched reads as an old television, a droplet or a leaf as a smear).
 */
const SQUARE_ONLY = new Set(['circle', 'heart', 'star-5', 'seal', 'squircle', 'leaf', 'droplet'])
/** shapes that tolerate a slightly stretched box */
const SOFT_STRETCH = new Set(['blob-1', 'blob-2', 'blob-3', 'cloud'])
/** shapes that cut a figure's head or limbs */
const CUTS_FIGURES = new Set(['heart', 'star-5', 'seal', 'cloud', 'droplet', 'leaf'])
/** shapes that cut deep into the middle of the picture: for drawn artwork, not photos */
const DEEP_CUTS = new Set(['heart', 'star-5'])

/**
 * Shapes for small accent pictures only: on a large picture they cut away too much of the
 * scene (the leaf and the star in the 2026-10-19 samples, a droplet's point in the
 * catalogue renders), on a small one they read as a sticker (the leaf on the mint-tea menu).
 */
const ACCENT_ONLY = new Set(['leaf', 'star-5', 'heart', 'droplet'])

/** whether a shape suits a box of this aspect and page share, and this subject */
export function shapeFits(shape, aspect, subject = {}, pageShare = 0) {
  if (ACCENT_ONLY.has(shape) && pageShare >= RULES.maxAccentShare) return false
  if (subject.figure && CUTS_FIGURES.has(shape)) return false
  if (subject.photo && DEEP_CUTS.has(shape)) return false
  const square = aspect >= 0.9 && aspect <= 1.11
  const soft = aspect >= 0.85 && aspect <= 1.18
  if (SQUARE_ONLY.has(shape)) return square
  if (SOFT_STRETCH.has(shape)) return soft
  if (shape === 'arch') return aspect <= 1.05
  return true // squircle, pill
}

/** the shape for a box no family shape suits: an arch when tall, a pill when wide */
function fallbackShape(aspect) {
  return aspect < 0.95 ? 'arch' : 'pill'
}

/**
 * Shapes for the chosen pictures of one template: Map<"pageId/elementId", { shape, mood }>.
 * `picks` are candidates of this template; pictures on the same page get related shapes.
 */
export function chooseShapes(t, picks, mood = templateMood(t)) {
  const sets = FAMILIES[mood]
  const first = hash(t.id) % sets.length
  // the template's own set, then the next sets of the family when none of it fits
  const order = sets.map((_, i) => sets[(first + i) % sets.length])
  const out = new Map()
  const byPage = new Map()
  for (const c of picks) byPage.set(c.pageIndex, [...(byPage.get(c.pageIndex) ?? []), c])
  for (const list of byPage.values()) {
    const used = new Set()
    for (const c of list) {
      const aspect = c.box.w / c.box.h
      const fit = (set) => set.filter((s) => shapeFits(s, aspect, c.subject, c.pageShare ?? 0))
      const fits = order.map(fit).find((f) => f.length) ?? []
      const fresh = fits.filter((s) => !used.has(s))
      const pool = fresh.length ? fresh : fits
      const shape = pool.length
        ? pool[hash(`${t.id}/${c.el.id}`) % pool.length]
        : fallbackShape(aspect)
      used.add(shape)
      out.set(`${c.pageId}/${c.el.id}`, { shape, mood, ground: c.ground })
    }
  }
  return out
}

/**
 * The share `ratio` of the candidates, spread so that every category gets its share and a
 * page gets one shaped picture before any page gets a second.
 */
export function selectByRatio(candidates, ratio) {
  const byCategory = new Map()
  for (const c of candidates) byCategory.set(c.category, [...(byCategory.get(c.category) ?? []), c])
  const chosen = []
  for (const list of byCategory.values()) {
    const quota = Math.round(list.length * ratio)
    // rank inside a page: the largest picture first
    const pages = new Map()
    for (const c of list) {
      const k = `${c.templateId}/${c.pageIndex}`
      pages.set(k, [...(pages.get(k) ?? []), c])
    }
    const tiers = []
    for (const [k, cs] of pages) {
      cs.sort((a, b) => b.box.w * b.box.h - a.box.w * a.box.h || (a.el.id < b.el.id ? -1 : 1))
      cs.forEach((c, i) => (tiers[i] ??= []).push({ c, key: hash(`${k}/${c.el.id}`) }))
    }
    const ordered = tiers.flatMap((tier) => tier.sort((a, b) => a.key - b.key).map((x) => x.c))
    chosen.push(...ordered.slice(0, quota))
  }
  return chosen
}

const luminance = (hex) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex ?? '').trim())
  if (!m) return null
  const n = parseInt(m[1], 16)
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2]
}
const contrast = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)

/**
 * The border colour for a shaped picture. Chosen from the sample renders (2026-10-19): a
 * thin ring makes the shape read as designed rather than cut out, and it rescues pictures
 * whose ground melts into the page.
 * - 'palette': the template's palette colour that stands out most from the ground behind
 *   the picture (the filled shape under it, else the page); a cream ring on a rust
 *   page, a dark green ring on a pale one;
 * - 'white': a white sticker ring, on any ground that is not near white;
 * - 'auto' (the default): 'palette', else 'white';
 * - 'none': no border.
 */
export function borderColor(t, groundColor, mode) {
  const ground = luminance(groundColor) ?? 1
  const white = ground < 0.8 ? '#FFFFFF' : null
  if (mode === 'white') return white
  if (mode === 'palette' || mode === 'auto') {
    let best = null
    for (const c of t.palette ?? []) {
      const l = luminance(c)
      if (l === null) continue
      const k = contrast(l, ground)
      if (k >= 2 && (!best || k > best.k)) best = { c, k }
    }
    return best?.c ?? (mode === 'auto' ? white : null)
  }
  return null
}

/** the picture cut to `choice.shape`, with a thin border when asked and it has none */
export function applyShape(el, choice, { border = null } = {}) {
  // keep the key order of the file: the mask goes right after the radius
  const out = {}
  for (const [k, v] of Object.entries(el)) {
    if (k === 'mask') continue
    if (k !== 'radius') out[k] = v
    else if (choice.shape === 'circle') out.radius = 'circle'
    else Object.assign(out, { radius: 0, mask: choice.shape })
  }
  if (!('radius' in out))
    Object.assign(
      out,
      choice.shape === 'circle' ? { radius: 'circle' } : { radius: 0, mask: choice.shape },
    )
  if (border && !el.borderWidth) {
    out.borderColor = border
    out.borderWidth = Math.max(3, Math.round(Math.min(el.width, el.height) * 0.018))
  }
  return out
}

/** a copy of the template with the given pictures shaped: choices as chooseShapes returns */
export function applyChoices(t, choices, { borderMode = 'auto' } = {}) {
  const copy = structuredClone(t)
  for (const page of copy.pages) {
    const pageGround = typeof page.background === 'string' ? page.background : null
    const visit = (els) =>
      els.map((el) => {
        if (el.type === 'group') return { ...el, children: visit(el.children ?? []) }
        const choice = el.type === 'image' ? choices.get(`${page.id}/${el.id}`) : undefined
        if (!choice) return el
        const border =
          borderMode === 'none' ? null : borderColor(copy, choice.ground ?? pageGround, borderMode)
        return applyShape(el, choice, { border })
      })
    page.elements = visit(page.elements ?? [])
  }
  return copy
}

/**
 * A JSON text as a tree of spans: objects keep each key's value span, so a value can be
 * replaced or a key inserted without reformatting the rest of the file.
 */
export function jsonSpans(text) {
  let i = 0
  const ws = () => {
    while (/\s/.test(text[i] ?? '')) i++
  }
  const value = () => {
    ws()
    const start = i
    const c = text[i]
    if (c === '{') {
      i++
      const entries = []
      ws()
      if (text[i] === '}') return { type: 'object', start, end: ++i, entries }
      for (;;) {
        ws()
        const k = value()
        ws()
        if (text[i++] !== ':') throw new Error(`expected : at ${i - 1}`)
        const v = value()
        entries.push({ key: JSON.parse(text.slice(k.start, k.end)), kStart: k.start, node: v })
        ws()
        if (text[i] === ',') i++
        else if (text[i] === '}') return { type: 'object', start, end: ++i, entries }
        else throw new Error(`expected , or } at ${i}`)
      }
    }
    if (c === '[') {
      i++
      const items = []
      ws()
      if (text[i] === ']') return { type: 'array', start, end: ++i, items }
      for (;;) {
        items.push(value())
        ws()
        if (text[i] === ',') i++
        else if (text[i] === ']') return { type: 'array', start, end: ++i, items }
        else throw new Error(`expected , or ] at ${i}`)
      }
    }
    if (c === '"') {
      i++
      while (text[i] !== '"') i += text[i] === '\\' ? 2 : 1
      return { type: 'string', start, end: ++i }
    }
    while (i < text.length && !/[\s,\]}]/.test(text[i])) i++
    return { type: 'primitive', start, end: i }
  }
  return value()
}

const entry = (node, key) => node?.entries?.find((e) => e.key === key)

/**
 * The template's JSON text with the given pictures shaped, as applyChoices does it, but
 * touching only the changed keys: the rest of the file keeps its formatting byte for byte.
 * Throws when the edited text does not parse to the same template applyChoices returns.
 */
export function applyChoicesToText(text, t, choices, opts = {}) {
  const expected = applyChoices(t, choices, opts)
  const root = jsonSpans(text)
  const edits = []
  const pages = entry(root, 'pages').node.items
  t.pages.forEach((page, pi) => {
    const next = expected.pages[pi]
    const visit = (nodes, olds, news) =>
      nodes.forEach((node, k) => {
        const [el, out] = [olds[k], news[k]]
        if (el.type === 'group') {
          visit(entry(node, 'children').node.items, el.children ?? [], out.children ?? [])
          return
        }
        if (el === out || el.type !== 'image') return
        const keys = Object.keys(out)
        for (const key of Object.keys(el))
          if (!(key in out)) throw new Error(`${t.id}: removing "${key}" is not supported`)
        keys.forEach((key, at) => {
          const old = entry(node, key)
          const json = JSON.stringify(out[key])
          if (old) {
            if (JSON.stringify(el[key]) !== json)
              edits.push({ start: old.node.start, end: old.node.end, text: json })
            return
          }
          // insert after the previous key that the text already has
          const anchorKey = keys
            .slice(0, at)
            .reverse()
            .find((k2) => entry(node, k2))
          const ai = node.entries.findIndex((e) => e.key === anchorKey)
          const a = node.entries[ai]
          const sep =
            ai + 1 < node.entries.length
              ? text.slice(a.node.end, node.entries[ai + 1].kStart)
              : ai > 0
                ? text.slice(node.entries[ai - 1].node.end, a.kStart)
                : ', '
          edits.push({
            start: a.node.end,
            end: a.node.end,
            text: `${sep}${JSON.stringify(key)}: ${json}`,
          })
        })
      })
    visit(entry(pages[pi], 'elements').node.items, page.elements ?? [], next.elements ?? [])
  })
  // apply from the end so earlier offsets stay valid; inserts at one offset keep their order
  const ordered = edits.map((e, n) => ({ ...e, n })).sort((a, b) => b.start - a.start || b.n - a.n)
  let out = text
  for (const e of ordered) out = out.slice(0, e.start) + e.text + out.slice(e.end)
  if (JSON.stringify(JSON.parse(out)) !== JSON.stringify(expected))
    throw new Error(`${t.id}: the text edit does not match the shaped template`)
  return out
}
