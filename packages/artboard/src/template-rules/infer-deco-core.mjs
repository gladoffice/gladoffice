// SPDX-License-Identifier: Apache-2.0
/**
 * Decoration kinds from geometry, fills, picture words and page order
 * (docs/spec/template-semantics.md, Decoration inference). Pure: no Node or DOM APIs, so
 * the editor imports it for PowerPoint decks and older documents, and
 * tools/infer-deco.mjs for templates.
 */

/** a result at or above this confidence is written without review */
export const DECO_CONFIDENT = 0.7

/** signs that are ornaments when a text holds nothing else */
const ORNAMENT_SIGNS =
  /^[\s✦✧✩✪✫✬✭✮✯✰★☆❦❧☙✿❀❁✾❃❋✱✲✳✴✵✶✷✸✹✺✻✼✽❂❉❊❈❇❖◆◇◈◊♦♥♡❤❥※⁂✕✚✛✜✠⚘⚜❀✤✣✢✥❄❅❆☀☼✺❊⁕⁜❡·•∙⋆*~〰～]+$/u
/** a lone quotation mark set large as an ornament */
const QUOTE_SIGN = /^[“”„❝❞«»"]$/u
/** the signs that only count when there are several or a flourish among them */
const WEAK_SIGNS = /[·•∙*~]/u

/** shape ids that read as ornaments when small */
const ORNAMENT_SHAPES = new Set([
  'sparkle',
  'star-4',
  'star-5',
  'star-6',
  'star-8',
  'burst-12',
  'burst-16',
  'seal',
  'seal-fine',
  'heart',
  'flower-5',
  'flower-8',
  'leaf',
  'sun',
  'crown',
  'lightning',
  'droplet',
  'cloud',
  'crescent',
  'quote-mark',
  'infinity',
  'puzzle',
  'gear',
])
const MARKER_SHAPES = new Set(['check', 'x-mark'])
const ARROW_SHAPES = new Set([
  'arrow-right',
  'arrow-left',
  'arrow-up',
  'arrow-down',
  'arrow-double',
  'arrow-curved',
  'chevron-right',
])
const EDGE_SHAPES = new Set(['scalloped-edge', 'wave'])

const WORDS = {
  corner: /\bcorners?\b/,
  frame: /\b(frames?|framing|wreath|garland|surround|cartouche|border(?:ed|s)?|passe-?partout)\b/,
  divider: /\b(dividers?|flourish(?:es)?|separators?|fleurons?|headpiece|tailpiece|swash)\b/,
  edge: /\b(edges?|fringe|scallop(?:ed|s)?|deckle|torn|lace|trim|strip|band|banner|ribbon)\b/,
  sticker:
    /\b(stickers?|badges?|stamps?|seals?|doodles?|confetti|sprigs?|emblem|motif|cut-?outs?|patch(?:es)?|charm)\b/,
  texture:
    /\b(textures?|textured|grain|grainy|noise|paper|linen|canvas|kraft|parchment|speckle[sd]?|halftone|fibres?|fibers?|washi|felt|burlap|watercolou?r wash|risograph grain|pattern(?:ed)?|backdrop)\b/,
  rule: /\b(rules?|grid|hairlines?|dividers?|separators?|underlines?|baselines?|gridlines?|ruling)\b/,
  connector:
    /\b(route|trail|rail|track|arrow|connector|link|flow|spine|timeline|journey|road|path|thread|leader)\b/,
}

/** lower-case words of an id: "corner-tl2" → "corner tl" */
const idWords = (id) =>
  String(id ?? '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .replace(/[^a-z]+/g, ' ')

const area = (b) => Math.max(0, b.w) * Math.max(0, b.h)
function inter(a, b) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
  return w > 0 && h > 0 ? w * h : 0
}
/** how much of a lies inside b, 0–1 */
const inside = (a, b) => (area(a) ? inter(a, b) / area(a) : 0)

/**
 * @typedef {{ el: Record<string, any>, parent: FlatNode | null, z: number, b: { x: number, y: number, w: number, h: number } }} FlatNode
 */

/**
 * every element with its page box, in page order (later is in front)
 * @param {FlatNode | null} [parent]
 * @param {FlatNode[]} [out]
 * @returns {FlatNode[]}
 */
function flatten(elements, ox = 0, oy = 0, parent = null, out = []) {
  for (const el of elements ?? []) {
    const node = {
      el,
      parent,
      z: out.length,
      b: { x: ox + (el.x ?? 0), y: oy + (el.y ?? 0), w: el.width ?? 0, h: el.height ?? 0 },
    }
    out.push(node)
    if (el.type === 'group') flatten(el.children, node.b.x, node.b.y, node, out)
  }
  return out
}

const transparentColor = (c) =>
  c === undefined ||
  c === null ||
  c === '' ||
  c === 'none' ||
  c === 'transparent' ||
  /^rgba\([^)]*,\s*0(?:\.0+)?\s*\)$/i.test(String(c)) ||
  /^#[0-9a-f]{6}00$/i.test(String(c)) ||
  /^#[0-9a-f]{3}0$/i.test(String(c))

const filled = (el) => {
  if (el.fillImage || el.fillPattern || el.fillSketch) return true
  return typeof el.fill === 'object' && el.fill !== null ? true : !transparentColor(el.fill)
}
const stroked = (el) => (el.strokeWidth ?? 0) > 0 && !transparentColor(el.stroke)

/** a colour or gradient anyone can see through */
function translucent(el) {
  if ((el.opacity ?? 1) < 0.92) return true
  const f = el.fill
  if (f && typeof f === 'object') return true
  const m = /^rgba\([^)]*,\s*([\d.]+)\s*\)$/i.exec(String(f ?? ''))
  if (m && Number(m[1]) < 0.92) return true
  return /^#[0-9a-f]{8}$/i.test(String(f ?? '')) && parseInt(String(f).slice(7), 16) < 235
}

/** an SVG path that does not close */
const openPath = (path) => !/[zZ]\s*$/.test(String(path).trim())

const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u

/** what a page's reader takes as content: elements with a role, and text with words */
function isContent(el) {
  if (el.type === 'group') return false
  if (el.role) return true
  if (el.type === 'text') return LETTER_OR_DIGIT.test(String(el.text ?? ''))
  return false
}

/** a group holding content anywhere inside */
function holdsContent(el) {
  return (el.children ?? []).some(
    (c) => (c.role && c.type !== 'group') || isContent(c) || holdsContent(c),
  )
}

/** the words a picture carries: its id, file name and what the manifest says about it */
function pictureWords(el, ctx) {
  const src = String(el.src ?? '')
  const name = src.startsWith('asset:') ? src.slice(6).replace(/\.[a-z]+$/, '') : ''
  const info = ctx.asset?.(src)
  return {
    info,
    text: `${idWords(el.id)} ${idWords(el.name)} ${idWords(name)} ${String(info?.prompt ?? '').toLowerCase()} ${String(info?.description ?? '').toLowerCase()}`,
    name: `${idWords(el.id)} ${idWords(el.name)} ${idWords(name)}`,
  }
}

/**
 * Propose the decoration kind of every element of a page that has neither a role nor a
 * decoration kind. `ctx`: { width, height, asset?(src) → { kind, prompt, description } }.
 * Returns Map<element id, { deco?, ornamentKind?, confidence, reason }>; an element with
 * no `deco` in its result is content or unplaced (its reason says which).
 */
export function inferDeco(page, ctx) {
  const W = ctx.width
  const H = page.height ?? ctx.height
  const P = { x: 0, y: 0, w: W, h: H }
  const PA = W * H
  const minSide = Math.min(W, H)
  const nodes = flatten(page.elements)
  const out = new Map()
  const covered = new Set()
  const content = nodes.filter((n) => isContent(n.el))
  const pictures = nodes.filter(
    (n) => n.el.type === 'image' && (n.el.role === 'picture' || !n.el.role),
  )

  const touches = (b) => {
    const tol = Math.max(4, minSide * 0.02)
    return {
      left: b.x <= tol,
      top: b.y <= tol,
      right: b.x + b.w >= W - tol,
      bottom: b.y + b.h >= H - tol,
    }
  }
  const edgesTouched = (b) => Object.values(touches(b)).filter(Boolean).length
  /** in a page corner: near two edges and small */
  const inCorner = (b) => {
    const zx = W * 0.18
    const zy = H * 0.18
    const nearX = b.x <= zx * 0.6 || b.x + b.w >= W - zx * 0.6
    const nearY = b.y <= zy * 0.6 || b.y + b.h >= H - zy * 0.6
    return nearX && nearY && b.w <= W * 0.4 && b.h <= H * 0.4
  }
  /** a strip along a page edge: touches it, runs most of its length, and is thin */
  const edgeStrip = (b) => {
    const t = touches(b)
    const horizontal = (t.top || t.bottom) && b.w >= W * 0.8 && b.h <= H * 0.2
    const vertical = (t.left || t.right) && b.h >= H * 0.8 && b.w <= W * 0.2
    return horizontal || vertical
  }
  /** the content elements in front of n that sit mostly on it */
  const contentOn = (n) =>
    content.filter(
      (c) =>
        c.z > n.z &&
        c !== n &&
        inside(c.b, n.b) >= 0.6 &&
        // a whole-page panel is not "behind" a text that merely sits on the page
        area(c.b) <= area(n.b),
    )
  /**
   * a piece that stands on its own: nothing but the panels it lies on overlaps it, so it
   * is not one part of a drawing made of several shapes
   */
  const alone = (n) =>
    !nodes.some(
      (o) =>
        o !== n &&
        o.el.type !== 'group' &&
        n.parent?.el !== o.el &&
        inter(o.b, n.b) > area(n.b) * 0.15 &&
        // a panel or ground several times its size is what it lies on
        area(o.b) < area(n.b) * 6,
    )
  /**
   * part of a drawing made of shapes: it lies on a decoration shape at least four times
   * its size that holds no content and carries four or more other pieces
   */
  const inDrawing = (n) =>
    nodes.some((o) => {
      if (o === n || o.el.type !== 'shape' || o.el.role || area(o.b) < area(n.b) * 4) return false
      if (area(o.b) >= PA * 0.6 || contentOn(o).length) return false
      const cx = n.b.x + n.b.w / 2
      const cy = n.b.y + n.b.h / 2
      if (cx < o.b.x || cx > o.b.x + o.b.w || cy < o.b.y || cy > o.b.y + o.b.h) return false
      const pieces = nodes.filter(
        (p) =>
          p !== o &&
          !p.el.role &&
          p.el.type !== 'group' &&
          p.el.type !== 'text' &&
          inside(p.b, o.b) >= 0.8,
      )
      return pieces.length >= 5
    })
  const set = (n, deco, confidence, reason, ornamentKind) => {
    out.set(n.el.id, {
      ...(deco ? { deco } : {}),
      ...(ornamentKind ? { ornamentKind } : {}),
      confidence,
      reason,
    })
  }

  for (const n of nodes) {
    const el = n.el
    if (n.parent && covered.has(n.parent.el.id)) {
      covered.add(el.id)
      continue
    }
    if (el.role) continue
    if (el.deco !== undefined) {
      // a group with a kind is one piece: its children take none
      if (el.type === 'group') covered.add(el.id)
      continue
    }
    const b = n.b
    const a = inter(b, P)
    const cover = a / PA
    const words = idWords(el.id) + ' ' + idWords(el.name)

    if (el.type === 'group') {
      if (holdsContent(el)) {
        set(n, undefined, 1, 'group holding content')
        continue
      }
      covered.add(el.id)
      const kind = groupKind(n, words)
      set(n, kind.deco, kind.confidence, kind.reason, kind.ornamentKind)
      continue
    }

    if (el.type === 'text') {
      const s = String(el.text ?? '').trim()
      const signs = s && (ORNAMENT_SIGNS.test(s) || QUOTE_SIGN.test(s)) && !LETTER_OR_DIGIT.test(s)
      const strong = signs && [...s].some((c) => !/\s/u.test(c) && !WEAK_SIGNS.test(c))
      const weakRow = signs && !strong && s.replace(/\s/gu, '').length >= 3
      if (strong || weakRow) {
        const wide = b.w >= b.h * 3 && s.replace(/\s/gu, '').length >= 2
        const between = nodes.some(
          (o) =>
            o.el.type === 'line' &&
            Math.abs(o.b.y + o.b.h / 2 - (b.y + b.h / 2)) <= b.h &&
            (o.b.x + o.b.w <= b.x + b.w * 0.2 || o.b.x >= b.x + b.w * 0.8),
        )
        const kind = inCorner(b) ? 'corner' : wide || between || weakRow ? 'divider' : 'sticker'
        set(n, 'ornament', 0.8, 'text of ornament signs', kind)
      } else if (!LETTER_OR_DIGIT.test(s)) set(n, undefined, 1, 'text of signs')
      else set(n, undefined, 1, 'text without a role')
      continue
    }

    if (el.type === 'image') {
      const kind = pictureKind(n, cover)
      set(n, kind.deco, kind.confidence, kind.reason, kind.ornamentKind)
      continue
    }

    if (el.ink) {
      // a pen stroke from the Draw tab is the user's own mark, not decoration
      set(n, undefined, 1, 'ink stroke')
      continue
    }

    if (el.type === 'line') {
      const kind = lineKind(n)
      set(n, kind.deco, kind.confidence, kind.reason)
      continue
    }

    if (el.type !== 'shape') {
      set(n, undefined, 0.3, `${el.type} without a role`)
      continue
    }

    const kind = shapeKind(n, cover, words)
    set(n, kind.deco, kind.confidence, kind.reason, kind.ornamentKind)
  }
  return out

  // ───────────────────────── rules by element type

  function groupKind(n, words) {
    const b = n.b
    if (WORDS.corner.test(words) || (inCorner(b) && area(b) < PA * 0.06))
      return { deco: 'ornament', ornamentKind: 'corner', confidence: 0.8, reason: 'corner piece' }
    if (WORDS.frame.test(words) && area(b) >= PA * 0.3)
      return { deco: 'ornament', ornamentKind: 'frame', confidence: 0.75, reason: 'frame piece' }
    if (WORDS.divider.test(words))
      return { deco: 'ornament', ornamentKind: 'divider', confidence: 0.75, reason: 'divider' }
    if (edgeStrip(b))
      return { deco: 'ornament', ornamentKind: 'edge', confidence: 0.7, reason: 'edge strip' }
    if (WORDS.texture.test(words) && area(b) >= PA * 0.5)
      return { deco: 'texture', confidence: 0.6, reason: 'pattern group' }
    if (area(b) < PA * 0.06)
      return { deco: 'ornament', ornamentKind: 'sticker', confidence: 0.65, reason: 'small piece' }
    return { confidence: 0.3, reason: 'decoration group' }
  }

  function pictureKind(n, cover) {
    const el = n.el
    const b = n.b
    const { info, text, name } = pictureWords(el, ctx)
    const elongated = b.w >= b.h * 3 || b.h >= b.w * 3
    const atBottom = !nodes.some(
      (o) =>
        o.z < n.z &&
        o.el.type !== 'group' &&
        inter(o.b, b) > 0 &&
        !(o.el.type === 'shape' && inside(P, o.b) > 0.9),
    )
    if (!info && !String(el.src ?? '').startsWith('asset:'))
      return { confidence: 0.2, reason: 'picture without a role' }
    const textureKind = info?.kind === 'texture' || info?.kind === 'pattern'
    if (cover >= 0.9 && atBottom && (textureKind || WORDS.texture.test(name)))
      return { deco: 'texture', confidence: 0.9, reason: 'full-page texture' }
    if (cover >= 0.9 && atBottom && WORDS.texture.test(text))
      return { deco: 'texture', confidence: 0.6, reason: 'full-page picture with texture words' }
    // the file and id name the piece most reliably; then the prompt
    // the prompt describes the whole picture, so its words alone leave the result unsure
    for (const source of [name, text]) {
      const conf = source === name ? 0.85 : 0.6
      if (WORDS.corner.test(source))
        return {
          deco: 'ornament',
          ornamentKind: 'corner',
          confidence: conf,
          reason: 'corner picture',
        }
      if (WORDS.divider.test(source) && elongated)
        return {
          deco: 'ornament',
          ornamentKind: 'divider',
          confidence: conf,
          reason: 'divider picture',
        }
      if (WORDS.frame.test(source)) {
        if (edgeStrip(b) || elongated)
          return {
            deco: 'ornament',
            ornamentKind: 'edge',
            confidence: conf,
            reason: 'border strip picture',
          }
        if (cover >= 0.35)
          return {
            deco: 'ornament',
            ornamentKind: 'frame',
            confidence: conf,
            reason: 'frame picture',
          }
      }
      if (WORDS.edge.test(source) && edgeStrip(b))
        return {
          deco: 'ornament',
          ornamentKind: 'edge',
          confidence: conf,
          reason: 'edge strip picture',
        }
      if (WORDS.sticker.test(source) && cover < 0.15)
        return {
          deco: 'ornament',
          ornamentKind: 'sticker',
          confidence: conf,
          reason: 'sticker picture',
        }
    }
    if (edgeStrip(b) && elongated)
      return {
        deco: 'ornament',
        ornamentKind: 'edge',
        confidence: 0.7,
        reason: 'picture strip along an edge',
      }
    if (cover < 0.04)
      return {
        deco: 'ornament',
        ornamentKind: inCorner(b) ? 'corner' : 'sticker',
        confidence: 0.6,
        reason: 'small picture',
      }
    return { confidence: 0.3, reason: 'artwork without a role' }
  }

  /** a line's two ends on the page and whether it is slanted (not within 3° of level or upright) */
  function segment(n) {
    // the segment runs through the box centre along its width, turned by `rotation`
    const r = (((n.el.rotation ?? 0) % 360) + 360) % 360
    const t = (r * Math.PI) / 180
    const cx = n.b.x + n.b.w / 2
    const cy = n.b.y + n.b.h / 2
    const half = n.b.w / 2
    return {
      p1: { x: cx - Math.cos(t) * half, y: cy - Math.sin(t) * half },
      p2: { x: cx + Math.cos(t) * half, y: cy + Math.sin(t) * half },
      straight: r % 90 < 3 || r % 90 > 87,
    }
  }

  function lineKind(n) {
    const el = n.el
    if (el.connector || /arrow|triangle/.test(`${el.startCap} ${el.endCap}`))
      return { deco: 'connector', confidence: 0.9, reason: 'arrow line' }
    const words = idWords(el.id) + ' ' + idWords(el.name)
    if (WORDS.connector.test(words))
      return { deco: 'connector', confidence: 0.8, reason: 'connector by name' }
    if (WORDS.rule.test(words)) return { deco: 'divider', confidence: 0.9, reason: 'rule by name' }
    const { p1, p2, straight } = segment(n)
    const tol = Math.max(6, minSide * 0.012)
    const near = (p, o) =>
      p.x >= o.b.x - tol &&
      p.x <= o.b.x + o.b.w + tol &&
      p.y >= o.b.y - tol &&
      p.y <= o.b.y + o.b.h + tol
    const others = nodes.filter(
      (o) =>
        o !== n &&
        o.el.type !== 'group' &&
        o.el.type !== 'line' &&
        // not the panel the line lies on
        !(
          inside(
            {
              x: Math.min(p1.x, p2.x),
              y: Math.min(p1.y, p2.y),
              w: Math.abs(p2.x - p1.x) || 1,
              h: Math.abs(p2.y - p1.y) || 1,
            },
            o.b,
          ) > 0.9
        ) &&
        area(o.b) < PA * 0.25,
    )
    // nodes on the segment: their centre lies on it, away from its ends
    const len = Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1
    const onLine = others.filter((o) => {
      if (o.el.type === 'text' || Math.max(o.b.w, o.b.h) > minSide * 0.2) return false
      const ox = o.b.x + o.b.w / 2
      const oy = o.b.y + o.b.h / 2
      const along = ((ox - p1.x) * (p2.x - p1.x) + (oy - p1.y) * (p2.y - p1.y)) / len
      const off = Math.abs((ox - p1.x) * (p2.y - p1.y) - (oy - p1.y) * (p2.x - p1.x)) / len
      return (
        along >= -tol && along <= len + tol && off <= Math.max(tol, Math.min(o.b.w, o.b.h) * 0.25)
      )
    })
    // a rail: three or more like nodes (within twice each other's size) on a straight line
    const sizes = onLine.map((o) => Math.max(o.b.w, o.b.h)).sort((x, y) => x - y)
    const like = sizes.filter((s) => s <= sizes[0] * 2.5).length
    if (straight && like >= 3)
      return { deco: 'connector', confidence: 0.8, reason: 'rail through nodes' }
    // a link: each end on a different element that is not text
    const ends = others.filter((o) => o.el.type !== 'text')
    const a = ends.filter((o) => near(p1, o) && !near(p2, o))
    const z = ends.filter((o) => near(p2, o) && !near(p1, o))
    if (a.length && z.length && len >= tol * 2)
      return {
        deco: 'connector',
        confidence: straight ? 0.7 : 0.75,
        reason: 'line between two elements',
      }
    if (!straight && joined(n, p1, p2))
      return { deco: 'drawing', confidence: 0.75, reason: 'slanted lines joined end to end' }
    if (!straight) return { deco: 'divider', confidence: 0.65, reason: 'slanted line' }
    return { deco: 'divider', confidence: 0.9, reason: 'rule' }
  }

  /**
   * one of a polyline drawn in segments (a chart line, a tick, a fold): an end of this slanted
   * line meets an end of another slanted line without a role
   */
  function joined(n, p1, p2) {
    const tol = Math.max(3, n.el.strokeWidth ?? 0)
    const meet = (p, q) => Math.hypot(p.x - q.x, p.y - q.y) <= tol
    return nodes.some((o) => {
      if (o === n || o.el.type !== 'line' || o.el.role || o.el.ink) return false
      const s = segment(o)
      return !s.straight && [p1, p2].some((p) => meet(p, s.p1) || meet(p, s.p2))
    })
  }

  function shapeKind(n, cover, words) {
    const el = n.el
    const b = n.b
    const id = el.shapeId
    const isFilled = filled(el)
    const isStroked = stroked(el)
    if (!isFilled && !isStroked) return { confidence: 1, reason: 'invisible shape (a link target)' }

    if (el.path && openPath(el.path) && isStroked) {
      if (WORDS.connector.test(words))
        return { deco: 'connector', confidence: 0.75, reason: 'drawn route' }
      return { deco: 'ornament-line', confidence: 0.8, reason: 'drawn line' }
    }
    if (id === 'frame-border') return { deco: 'border', confidence: 0.9, reason: 'frame border' }

    if (!isFilled) {
      if (el.path && !(cover >= 0.4 || contentOn(n).length))
        return { deco: 'ornament-line', confidence: 0.75, reason: 'drawn outline' }
      if (ORNAMENT_SHAPES.has(id) && !contentOn(n).length && alone(n) && !inDrawing(n))
        return {
          deco: 'ornament',
          ornamentKind: inCorner(b) ? 'corner' : 'sticker',
          confidence: 0.7,
          reason: 'outlined ornament shape',
        }
      if (ARROW_SHAPES.has(id))
        return { deco: 'connector', confidence: 0.8, reason: 'arrow outline' }
      return {
        deco: 'border',
        confidence: contentOn(n).length || cover >= 0.4 ? 0.9 : 0.75,
        reason: 'outline',
      }
    }

    if (cover >= 0.97 || (cover >= 0.85 && edgesTouched(b) >= 3))
      return { deco: 'ground', confidence: 0.95, reason: 'page-filling shape' }

    const on = contentOn(n)
    if (!on.length && translucent(el) && id !== 'ring') {
      const pic = pictures.find(
        (p) => p.z < n.z && inter(p.b, b) >= area(p.b) * 0.6 && inside(b, p.b) >= 0.8,
      )
      if (pic) return { deco: 'ground', confidence: 0.8, reason: 'scrim over a picture' }
    }

    if (ARROW_SHAPES.has(id) && !on.length) {
      // an arrow on a button or chip is its mark, not a link between things
      const onButton = nodes.some(
        (o) =>
          o !== n &&
          o.z < n.z &&
          o.el.type === 'shape' &&
          inside(b, o.b) >= 0.9 &&
          area(o.b) <= area(b) * 60 &&
          area(o.b) < PA * 0.1,
      )
      if (onButton) return { deco: 'accent', confidence: 0.75, reason: 'arrow mark on a button' }
      return { deco: 'connector', confidence: 0.8, reason: 'arrow shape' }
    }

    if (on.length) {
      const only = on.length === 1 ? on[0].el : null
      const words = String(only?.text ?? '').trim()
      // a band from edge to edge is a panel, however little it holds
      const band = b.w >= W * 0.95 || b.h >= H * 0.95
      const short =
        only?.type === 'text' &&
        !band &&
        words.length <= 40 &&
        (!words.includes('\n') || (words.length <= 12 && words.split('\n').length <= 2)) &&
        area(b) <= area(on[0].b) * 8
      const icon =
        only && (only.role === 'icon' || only.role === 'logo') && area(b) <= area(on[0].b) * 9
      if (short || icon)
        return {
          deco: 'accent',
          confidence: 0.85,
          reason: icon ? 'icon backing' : 'button, chip or tag',
        }
      const pictureOnly = on.every((c) => c.el.type === 'image')
      return {
        deco: 'card',
        confidence: pictureOnly ? 0.75 : 0.9,
        reason: pictureOnly ? 'mat behind a picture' : 'panel behind content',
      }
    }

    const thick = Math.min(b.w, b.h)
    const long = Math.max(b.w, b.h)
    if (thick <= Math.max(6, minSide * 0.01) && long >= thick * 6) {
      if (edgeStrip(b)) return { deco: 'accent', confidence: 0.8, reason: 'bar along an edge' }
      const track = nodes.some(
        (o) =>
          o !== n &&
          o.el.type === 'shape' &&
          Math.min(o.b.w, o.b.h) <= thick * 1.6 &&
          inter(o.b, b) >= Math.min(area(o.b), area(b)) * 0.8,
      )
      if (track) return { deco: 'accent', confidence: 0.75, reason: 'progress track' }
      return { deco: 'divider', confidence: 0.85, reason: 'thin bar' }
    }

    if (EDGE_SHAPES.has(id) && edgeStrip(b))
      return { deco: 'ornament', ornamentKind: 'edge', confidence: 0.8, reason: 'edge strip' }
    if (ORNAMENT_SHAPES.has(id) && cover < 0.04 && alone(n) && !inDrawing(n))
      return {
        deco: 'ornament',
        ornamentKind: inCorner(b) ? 'corner' : 'sticker',
        confidence: 0.75,
        reason: 'ornament shape',
      }
    if (MARKER_SHAPES.has(id)) return { deco: 'accent', confidence: 0.75, reason: 'marker' }
    if (el.path && cover < 0.04 && alone(n) && !inDrawing(n))
      return {
        deco: 'ornament',
        ornamentKind: inCorner(b) ? 'corner' : 'sticker',
        confidence: 0.6,
        reason: 'small drawn shape',
      }
    return { deco: 'accent', confidence: el.path ? 0.65 : 0.8, reason: 'colour block' }
  }
}

/**
 * Proposals for a whole template: [{ index, elements: Map }] with the manifest lookup
 * `asset(src)` for its pictures.
 */
export function inferTemplateDeco(t, asset) {
  return t.pages.map((page, index) => ({
    index,
    elements: inferDeco(page, { width: t.width, height: t.height, asset }),
  }))
}
