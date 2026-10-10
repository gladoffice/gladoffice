// SPDX-License-Identifier: Apache-2.0
// From artboard (same author as GladOffice); see NOTICE.
import { ADJUSTABLE } from './adjust'
/**
 * Shape library. Every shape is one SVG path inside a 0 0 100 100 viewBox,
 * stretched to the element box (preserveAspectRatio="none"), so authors can
 * make wide ribbons or tall ovals from the same primitives.
 */

export interface ShapeDef {
  id: string
  name: string
  tags: string[]
  path: string
  /**
   * Aspect-aware path for shapes whose curves must stay circular when the box
   * is stretched (the static `path` is the square-box fallback). Receives the
   * element's pixel size and returns a path in the same 0 0 100 100 viewBox.
   */
  pathFor?: (width: number, height: number) => string
  /** evenodd needed for ring-like shapes */
  fillRule?: 'evenodd'
  /** group header in the elements panel */
  group: 'basic' | 'arrows' | 'stars' | 'callouts' | 'organic' | 'decor'
}

const round2 = (n: number) => Math.round(n * 100) / 100

function polygonPoints(n: number, r = 50, cx = 50, cy = 50, startDeg = -90): [number, number][] {
  const pts: [number, number][] = []
  for (let i = 0; i < n; i++) {
    const a = ((startDeg + (360 / n) * i) * Math.PI) / 180
    pts.push([round2(cx + r * Math.cos(a)), round2(cy + r * Math.sin(a))])
  }
  return pts
}

function toPath(pts: [number, number][]): string {
  return `M${pts.map((p) => p.join(',')).join('L')}Z`
}

function polygon(n: number, startDeg = -90): string {
  return toPath(polygonPoints(n, 50, 50, 50, startDeg))
}

function star(n: number, innerRatio: number): string {
  const outer = polygonPoints(n, 50)
  const inner = polygonPoints(n, 50 * innerRatio, 50, 50, -90 + 180 / n)
  const pts: [number, number][] = []
  for (let i = 0; i < n; i++) {
    pts.push(outer[i], inner[i])
  }
  return toPath(pts)
}

/** seal/badge with scalloped edge */
function seal(teeth: number, depth: number): string {
  const pts: [number, number][] = []
  const steps = teeth * 2
  for (let i = 0; i < steps; i++) {
    const r = i % 2 === 0 ? 50 : 50 - depth
    const a = ((-90 + (360 / steps) * i) * Math.PI) / 180
    pts.push([round2(50 + r * Math.cos(a)), round2(50 + r * Math.sin(a))])
  }
  return toPath(pts)
}

/** n overlapping petal circles around the center (nonzero fill merges them) */
function flower(n: number, petalR = 22, dist = 28): string {
  let d = ''
  for (let i = 0; i < n; i++) {
    const a = ((-90 + (360 / n) * i) * Math.PI) / 180
    const cx = round2(50 + dist * Math.cos(a))
    const cy = round2(50 + dist * Math.sin(a))
    // two exact semicircles: a full circle centered on (cx, cy)
    d += `M${round2(cx - petalR)},${cy} A${petalR},${petalR} 0 1,0 ${round2(cx + petalR)},${cy} A${petalR},${petalR} 0 1,0 ${round2(cx - petalR)},${cy}Z `
  }
  return d.trim()
}

/** capsule whose round ends stay circular at any box aspect ratio */
export function capsule(width: number, height: number): string {
  if (!(width > 0 && height > 0)) return capsule(1, 1)
  if (width >= height) {
    const rx = round2((50 * height) / width)
    const x2 = round2(100 - rx)
    return `M${rx},0H${x2}A${rx},50 0 0,1 ${x2},100H${rx}A${rx},50 0 0,1 ${rx},0Z`
  }
  const ry = round2((50 * width) / height)
  const y2 = round2(100 - ry)
  return `M0,${ry}A50,${ry} 0 0,1 100,${ry}V${y2}A50,${ry} 0 0,1 0,${y2}Z`
}

function gear(teeth: number): string {
  const pts: [number, number][] = []
  const steps = teeth * 4
  for (let i = 0; i < steps; i++) {
    const phase = i % 4
    const r = phase === 0 || phase === 3 ? 38 : 50
    const a = ((-90 + (360 / steps) * i) * Math.PI) / 180
    pts.push([round2(50 + r * Math.cos(a)), round2(50 + r * Math.sin(a))])
  }
  // punch a hole in the middle
  return `${toPath(pts)} M50,34 A16,16 0 1,0 50,66 A16,16 0 1,0 50,34Z`
}

export const SHAPES: ShapeDef[] = [
  // ───────────────────────────── basic
  {
    id: 'rect',
    name: 'Rectangle',
    group: 'basic',
    tags: ['square', 'box'],
    path: 'M0,0H100V100H0Z',
  },
  {
    id: 'rounded-rect',
    name: 'Rounded rectangle',
    group: 'basic',
    tags: ['box', 'card'],
    path: 'M12,0H88Q100,0 100,12V88Q100,100 88,100H12Q0,100 0,88V12Q0,0 12,0Z',
  },
  {
    id: 'pill',
    name: 'Pill',
    group: 'basic',
    tags: ['capsule', 'button', 'tag'],
    path: capsule(1, 1),
    pathFor: capsule,
  },
  {
    id: 'circle',
    name: 'Circle',
    group: 'basic',
    tags: ['ellipse', 'oval', 'round'],
    path: 'M50,0 A50,50 0 1,1 49.99,0Z',
  },
  { id: 'triangle', name: 'Triangle', group: 'basic', tags: ['delta'], path: 'M50,0L100,100H0Z' },
  {
    id: 'right-triangle',
    name: 'Right triangle',
    group: 'basic',
    tags: ['corner'],
    path: 'M0,0L100,100H0Z',
  },
  { id: 'diamond', name: 'Diamond', group: 'basic', tags: ['rhombus'], path: polygon(4) },
  { id: 'pentagon', name: 'Pentagon', group: 'basic', tags: ['polygon'], path: polygon(5) },
  {
    id: 'hexagon',
    name: 'Hexagon',
    group: 'basic',
    tags: ['polygon', 'honeycomb'],
    path: polygon(6, -60),
  },
  {
    id: 'octagon',
    name: 'Octagon',
    group: 'basic',
    tags: ['polygon', 'stop'],
    path: polygon(8, -67.5),
  },
  {
    id: 'parallelogram',
    name: 'Parallelogram',
    group: 'basic',
    tags: ['skew'],
    path: 'M25,0H100L75,100H0Z',
  },
  { id: 'trapezoid', name: 'Trapezoid', group: 'basic', tags: [], path: 'M20,0H80L100,100H0Z' },
  {
    id: 'semicircle',
    name: 'Semicircle',
    group: 'basic',
    tags: ['half', 'dome'],
    path: 'M0,100 A50,100 0 0,1 100,100Z',
  },
  {
    id: 'quarter-circle',
    name: 'Quarter circle',
    group: 'basic',
    tags: ['corner', 'curve'],
    path: 'M0,100 V0 A100,100 0 0,1 100,100Z',
  },
  {
    id: 'ring',
    name: 'Ring',
    group: 'basic',
    tags: ['donut', 'circle'],
    fillRule: 'evenodd',
    path: 'M50,0 A50,50 0 1,1 49.99,0Z M50,22 A28,28 0 1,0 50.01,22Z',
  },
  {
    id: 'squircle',
    name: 'Squircle',
    group: 'basic',
    tags: ['app', 'icon'],
    path: 'M50,0C88,0 100,12 100,50C100,88 88,100 50,100C12,100 0,88 0,50C0,12 12,0 50,0Z',
  },
  {
    id: 'cross',
    name: 'Cross',
    group: 'basic',
    tags: ['plus', 'add', 'health'],
    path: 'M33,0H67V33H100V67H67V100H33V67H0V33H33Z',
  },
  {
    id: 'pie',
    name: 'Pie',
    group: 'basic',
    tags: ['chart', 'slice'],
    path: 'M50,50 L50,0 A50,50 0 1,1 14.6,14.6Z',
  },
  {
    id: 'crescent',
    name: 'Crescent',
    group: 'basic',
    tags: ['moon', 'night'],
    path: 'M75,6.7 A50,50 0 1,0 75,93.3 A46,46 0 0,1 75,6.7Z',
  },
  {
    id: 'frame-border',
    name: 'Frame',
    group: 'basic',
    tags: ['border', 'outline'],
    fillRule: 'evenodd',
    path: 'M0,0H100V100H0Z M10,10V90H90V10Z',
  },

  // ───────────────────────────── arrows
  {
    id: 'arrow-right',
    name: 'Arrow right',
    group: 'arrows',
    tags: ['direction', 'next'],
    path: 'M0,30H60V8L100,50L60,92V70H0Z',
  },
  {
    id: 'arrow-left',
    name: 'Arrow left',
    group: 'arrows',
    tags: ['direction', 'back'],
    path: 'M100,30H40V8L0,50L40,92V70H100Z',
  },
  {
    id: 'arrow-up',
    name: 'Arrow up',
    group: 'arrows',
    tags: ['direction'],
    path: 'M30,100V40H8L50,0L92,40H70V100Z',
  },
  {
    id: 'arrow-down',
    name: 'Arrow down',
    group: 'arrows',
    tags: ['direction'],
    path: 'M30,0V60H8L50,100L92,60H70V0Z',
  },
  {
    id: 'arrow-double',
    name: 'Double arrow',
    group: 'arrows',
    tags: ['direction', 'swap'],
    path: 'M0,50L28,15V36H72V15L100,50L72,85V64H28V85Z',
  },
  {
    id: 'chevron-right',
    name: 'Chevron',
    group: 'arrows',
    tags: ['direction', 'step'],
    path: 'M0,0H70L100,50L70,100H0L30,50Z',
  },
  {
    id: 'arrow-banner',
    name: 'Pointer banner',
    group: 'arrows',
    tags: ['label', 'tag'],
    path: 'M0,0H80L100,50L80,100H0Z',
  },
  {
    id: 'arrow-curved',
    name: 'Curved arrow',
    group: 'arrows',
    tags: ['swoosh', 'redo'],
    path: 'M8,92 C8,40 40,12 78,12 L78,0 L100,20 L78,40 L78,28 C48,28 24,50 24,92Z',
  },

  // ───────────────────────────── stars & badges
  {
    id: 'star-4',
    name: '4-point star',
    group: 'stars',
    tags: ['sparkle', 'shine'],
    path: star(4, 0.36),
  },
  {
    id: 'star-5',
    name: 'Star',
    group: 'stars',
    tags: ['favorite', 'rating'],
    path: star(5, 0.475),
  },
  { id: 'star-6', name: '6-point star', group: 'stars', tags: ['burst'], path: star(6, 0.58) },
  {
    id: 'star-8',
    name: '8-point star',
    group: 'stars',
    tags: ['badge', 'burst'],
    path: star(8, 0.7),
  },
  {
    id: 'burst-12',
    name: 'Burst',
    group: 'stars',
    tags: ['explosion', 'sale', 'promo'],
    path: star(12, 0.78),
  },
  {
    id: 'burst-16',
    name: 'Sunburst',
    group: 'stars',
    tags: ['sale', 'sticker'],
    path: star(16, 0.82),
  },
  {
    id: 'seal',
    name: 'Seal',
    group: 'stars',
    tags: ['badge', 'certificate', 'award'],
    path: seal(12, 8),
  },
  {
    id: 'seal-fine',
    name: 'Scalloped seal',
    group: 'stars',
    tags: ['badge', 'sticker'],
    path: seal(20, 5),
  },
  {
    id: 'shield',
    name: 'Shield',
    group: 'stars',
    tags: ['badge', 'security', 'crest'],
    path: 'M50,0C65,8 82,12 100,12V55C100,80 78,94 50,100C22,94 0,80 0,55V12C18,12 35,8 50,0Z',
  },
  {
    id: 'sparkle',
    name: 'Sparkle',
    group: 'stars',
    tags: ['magic', 'shine'],
    path: 'M50,0C55,30 70,45 100,50C70,55 55,70 50,100C45,70 30,55 0,50C30,45 45,30 50,0Z',
  },

  // ───────────────────────────── callouts
  {
    id: 'speech-bubble',
    name: 'Speech bubble',
    group: 'callouts',
    tags: ['chat', 'talk', 'quote'],
    path: 'M14,0H86Q100,0 100,14V62Q100,76 86,76H42L18,100L22,76H14Q0,76 0,62V14Q0,0 14,0Z',
  },
  {
    id: 'speech-round',
    name: 'Round bubble',
    group: 'callouts',
    tags: ['chat', 'message'],
    path: 'M50,0 A50,38 0 1,1 26,71 L8,92 L16,64 A50,38 0 0,1 50,0Z',
  },
  {
    id: 'thought-bubble',
    name: 'Thought bubble',
    group: 'callouts',
    tags: ['think', 'cloud'],
    path: 'M50,4 C66,4 80,10 87,20 C96,24 100,32 100,40 C100,52 92,60 80,63 C74,72 62,77 50,77 C38,77 26,72 20,63 C8,60 0,52 0,40 C0,32 4,24 13,20 C20,10 34,4 50,4Z M22,84 A6,6 0 1,1 21.9,84Z M10,95 A4,4 0 1,1 9.9,95Z',
  },
  {
    id: 'ribbon',
    name: 'Ribbon banner',
    group: 'callouts',
    tags: ['title', 'award', 'label'],
    path: 'M0,20 L18,50 L0,80 H100 L82,50 L100,20Z',
  },
  {
    id: 'banner-fold',
    name: 'Folded banner',
    group: 'callouts',
    tags: ['title', 'header'],
    path: 'M10,0H90V78L50,62L10,78Z',
  },
  {
    id: 'ticket',
    name: 'Ticket',
    group: 'callouts',
    tags: ['coupon', 'event'],
    fillRule: 'evenodd',
    path: 'M0,12Q0,4 8,4H92Q100,4 100,12V38A12,12 0 0,0 100,62V88Q100,96 92,96H8Q0,96 0,88V62A12,12 0 0,0 0,38Z',
  },
  {
    id: 'tag',
    name: 'Price tag',
    group: 'callouts',
    tags: ['label', 'sale', 'price'],
    fillRule: 'evenodd',
    path: 'M0,35 L55,0 Q62,-4 69,2 L96,26 Q103,32 98,40 L60,98 Q55,104 47,100 L5,72 Q-2,68 0,60Z M62,22 A8,8 0 1,1 61.9,22Z',
  },
  {
    id: 'bookmark',
    name: 'Bookmark',
    group: 'callouts',
    tags: ['save', 'marker'],
    path: 'M14,0H86Q92,0 92,6V100L50,76L8,100V6Q8,0 14,0Z',
  },

  // ───────────────────────────── organic
  {
    id: 'heart',
    name: 'Heart',
    group: 'organic',
    tags: ['love', 'like', 'valentine'],
    path: 'M50,100 C20,74 0,56 0,34 C0,16 14,4 30,4 C40,4 47,9 50,16 C53,9 60,4 70,4 C86,4 100,16 100,34 C100,56 80,74 50,100Z',
  },
  {
    id: 'cloud',
    name: 'Cloud',
    group: 'organic',
    tags: ['weather', 'sky'],
    path: 'M26,84 C12,84 0,74 0,60 C0,48 9,39 20,37 C22,21 35,10 51,10 C65,10 77,19 81,32 C92,33 100,42 100,54 C100,70 88,84 72,84Z',
  },
  {
    id: 'droplet',
    name: 'Droplet',
    group: 'organic',
    tags: ['water', 'rain', 'liquid'],
    path: 'M50,0 C70,30 92,52 92,70 C92,88 73,100 50,100 C27,100 8,88 8,70 C8,52 30,30 50,0Z',
  },
  {
    id: 'lightning',
    name: 'Lightning',
    group: 'organic',
    tags: ['bolt', 'energy', 'flash'],
    path: 'M62,0L14,58H42L34,100L86,40H56Z',
  },
  {
    id: 'flower-5',
    name: 'Flower',
    group: 'organic',
    tags: ['petal', 'nature', 'spring'],
    path: flower(5),
  },
  {
    id: 'flower-8',
    name: 'Flower 8',
    group: 'organic',
    tags: ['petal', 'nature', 'bloom'],
    path: flower(8, 18, 32),
  },
  {
    id: 'blob-1',
    name: 'Blob',
    group: 'organic',
    tags: ['organic', 'abstract'],
    path: 'M83,14 C95,26 102,46 96,62 C90,78 72,90 53,95 C34,100 14,97 5,84 C-4,71 -1,49 8,33 C17,17 33,7 50,4 C64,2 73,4 83,14Z',
  },
  {
    id: 'blob-2',
    name: 'Blob 2',
    group: 'organic',
    tags: ['organic', 'abstract'],
    path: 'M70,5 C86,10 99,25 99,42 C99,59 88,72 76,83 C64,94 46,102 30,96 C14,90 2,72 1,53 C0,34 10,17 26,9 C40,2 56,0 70,5Z',
  },
  {
    id: 'blob-3',
    name: 'Blob 3',
    group: 'organic',
    tags: ['organic', 'abstract'],
    path: 'M52,2 C70,0 92,8 98,26 C104,44 92,60 82,74 C72,88 58,102 41,99 C24,96 10,82 4,64 C-2,46 2,26 16,14 C28,4 38,4 52,2Z',
  },
  {
    id: 'wave',
    name: 'Wave',
    group: 'organic',
    tags: ['water', 'divider', 'footer'],
    path: 'M0,40 C20,20 35,55 50,40 C65,25 80,55 100,38 V100 H0Z',
  },
  {
    id: 'scalloped-edge',
    name: 'Scallop edge',
    group: 'organic',
    tags: ['divider', 'lace'],
    path: 'M0,20 A10,12 0 0,1 20,20 A10,12 0 0,1 40,20 A10,12 0 0,1 60,20 A10,12 0 0,1 80,20 A10,12 0 0,1 100,20 V100 H0Z',
  },
  {
    id: 'leaf',
    name: 'Leaf',
    group: 'organic',
    tags: ['nature', 'plant', 'eco'],
    path: 'M100,0 C100,60 66,100 8,100 C2,100 0,98 0,92 C0,34 34,0 92,0Z',
  },
  { id: 'sun', name: 'Sun', group: 'organic', tags: ['summer', 'weather'], path: star(12, 0.62) },

  // ───────────────────────────── decor
  {
    id: 'check',
    name: 'Check',
    group: 'decor',
    tags: ['done', 'tick', 'yes'],
    path: 'M0,58L14,42L38,64L86,8L100,22L38,92Z',
  },
  {
    id: 'x-mark',
    name: 'X mark',
    group: 'decor',
    tags: ['close', 'no', 'cancel'],
    path: 'M14,0L50,36L86,0L100,14L64,50L100,86L86,100L50,64L14,100L0,86L36,50L0,14Z',
  },
  {
    id: 'quote-mark',
    name: 'Quote',
    group: 'decor',
    tags: ['quotation', 'testimonial'],
    path: 'M10,90 Q0,80 0,58 Q0,28 18,10 L40,10 Q26,28 24,44 Q42,46 42,66 Q42,90 24,90Z M66,90 Q56,80 56,58 Q56,28 74,10 L96,10 Q82,28 80,44 Q98,46 98,66 Q98,90 80,90Z',
  },
  {
    id: 'gear',
    name: 'Gear',
    group: 'decor',
    tags: ['settings', 'cog', 'machine'],
    fillRule: 'evenodd',
    path: gear(8),
  },
  {
    id: 'puzzle',
    name: 'Puzzle',
    group: 'decor',
    tags: ['piece', 'jigsaw'],
    path: 'M0,30H30 C22,18 28,6 40,6 C52,6 58,18 50,30 H80 V58 C92,50 100,56 100,68 C100,80 92,86 80,78 V100 H0Z',
  },
  {
    id: 'house',
    name: 'House',
    group: 'decor',
    tags: ['home', 'building'],
    path: 'M50,0L100,42H88V100H62V66H38V100H12V42H0Z',
  },
  {
    id: 'crown',
    name: 'Crown',
    group: 'decor',
    tags: ['king', 'royal', 'premium'],
    path: 'M0,28 L26,48 L50,8 L74,48 L100,28 L90,86 H10Z M10,92 H90 V100 H10Z',
  },
  {
    id: 'infinity',
    name: 'Infinity',
    group: 'decor',
    tags: ['loop', 'forever'],
    fillRule: 'evenodd',
    path: 'M26,26 C40,26 46,36 50,42 C54,36 60,26 74,26 C89,26 100,37 100,50 C100,63 89,74 74,74 C60,74 54,64 50,58 C46,64 40,74 26,74 C11,74 0,63 0,50 C0,37 11,26 26,26Z M26,38 C19,38 13,43 13,50 C13,57 19,62 26,62 C34,62 39,54 43,50 C39,46 34,38 26,38Z M74,38 C66,38 61,46 57,50 C61,54 66,62 74,62 C81,62 87,57 87,50 C87,43 81,38 74,38Z',
  },
]

export const SHAPE_GROUPS: { id: ShapeDef['group']; label: string }[] = [
  { id: 'basic', label: 'Basic shapes' },
  { id: 'arrows', label: 'Arrows' },
  { id: 'stars', label: 'Stars & badges' },
  { id: 'callouts', label: 'Callouts & banners' },
  { id: 'organic', label: 'Organic' },
  { id: 'decor', label: 'Icons & decor' },
]

const byId = new Map(SHAPES.map((s) => [s.id, s]))

export function shapeById(id: string): ShapeDef {
  return byId.get(id) ?? SHAPES[0]
}

/** What a shape element draws in the 0 0 100 100 viewBox: its own path, else its library shape's. */
export function shapeGeometry(el: {
  shapeId: string
  path?: string
  fillRule?: 'evenodd'
  width: number
  height: number
  adjust?: Record<string, number>
}): { d: string; fillRule?: 'evenodd' } {
  if (el.path) return { d: el.path, ...(el.fillRule ? { fillRule: el.fillRule } : {}) }
  const def = shapeById(el.shapeId)
  // a shape whose yellow handles moved draws from PowerPoint's formulas
  const adjustable = el.adjust ? ADJUSTABLE[el.shapeId] : undefined
  if (adjustable)
    return {
      d: adjustable.path({ ...adjustable.defaults, ...el.adjust }, el.width, el.height),
      ...(def.fillRule ? { fillRule: def.fillRule } : {}),
    }
  return {
    d: def.pathFor ? def.pathFor(el.width, el.height) : def.path,
    ...(def.fillRule ? { fillRule: def.fillRule } : {}),
  }
}
