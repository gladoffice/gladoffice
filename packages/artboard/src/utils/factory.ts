// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.
import type {
  ArtboardDocument,
  CanvasElement,
  FormControlElement,
  GroupElement,
  ImageElement,
  LineElement,
  Page,
  SchemeColourMap,
  ShapeElement,
  TextElement,
  Template,
} from '../types'
import { NEUTRAL_FILTERS } from '../types'
import { uid } from './id'
import { shapeById } from '../data/shapes'
import { docKindFor, remapCtaBar, remapPageLinks, remapSync } from './pages'
import { templateSound } from './template-sound'
import { rekeyFlyThrough } from '../fly-through/sanitize'
import { docHoldsFlyThrough } from '../fly-through/edit'

/** the name of a document made without one */
export const UNTITLED_DESIGN = 'Untitled design'

/** File name for a design title: the `.glad` extension is added once. */
export function gladofficeFileName(title: string): string {
  const cleaned = title.replace(/[/\\?%*:|"<>]/g, '').trim() || UNTITLED_DESIGN
  return /\.glad$/i.test(cleaned) ? cleaned : `${cleaned}.glad`
}

export function createDocument(opts: {
  name?: string
  width: number
  height: number
}): ArtboardDocument {
  const now = Date.now()
  return {
    schema: 6,
    id: uid(),
    name: opts.name ?? UNTITLED_DESIGN,
    width: opts.width,
    height: opts.height,
    pages: [createPage()],
    createdAt: now,
    updatedAt: now,
  }
}

export function createPage(background: Page['background'] = '#ffffff'): Page {
  return { id: uid(), background, elements: [] }
}

/**
 * Library templates were made with their number as a texture's seed (g33686), past the
 * 0–9999 a .glad file keeps, so the reader dropped the texture: the seed is folded into range.
 */
function foldTextureSeeds(node: unknown): void {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) return node.forEach(foldTextureSeeds)
  const texture = (node as { texture?: { seed?: unknown } }).texture
  if (texture && typeof texture === 'object' && Number.isInteger(texture.seed))
    texture.seed = (texture.seed as number) % 10000
  for (const value of Object.values(node)) foldTextureSeeds(value)
}

/** Build a fresh, editable document from a template: pages are deep-cloned with
 * new ids so edits never mutate the shared (module-cached) template data. */
export function docFromTemplate(t: Template): ArtboardDocument {
  const reId = (els: CanvasElement[], ids: Map<string, string>) => {
    for (const el of els) {
      const id = uid()
      ids.set(el.id, id)
      el.id = id
      if (el.type === 'group') reId(el.children, ids)
    }
  }
  const idMap = new Map<string, string>()
  const elementIds = new Map<string, Map<string, string>>()
  const pages = (JSON.parse(JSON.stringify(t.pages)) as Page[]).map((p) => {
    const id = uid()
    const ids = new Map<string, string>()
    idMap.set(p.id, id)
    elementIds.set(p.id, ids)
    p.id = id
    reId(p.elements, ids)
    foldTextureSeeds(p)
    remapCtaBar(p, ids)
    remapSync(p.elements, ids)
    return p
  })
  remapPageLinks(pages, idMap, elementIds)
  // a website page's fly-through, its stops the page's sections (fly-through.md, 4.1)
  for (const [i, p] of pages.entries())
    if (p.flyThrough) p.flyThrough = rekeyFlyThrough(p.flyThrough, elementIds.get(t.pages[i]!.id)!)
  const doc = createDocument({ name: t.name, width: t.width, height: t.height })
  doc.pages = pages
  doc.kind = docKindFor(t.category)
  doc.template = t.id
  // a deck's fly-through, its stops the slides (docs/spec/fly-through.md, 4.1)
  if (t.flyThrough && docHoldsFlyThrough(doc)) doc.flyThrough = rekeyFlyThrough(t.flyThrough, idMap)
  // a video template's sound effects and captions (its library music is rendered on use)
  Object.assign(doc, templateSound(t))
  // its film look (docs/spec/motion/film-post.md, 11.1)
  if (t.film && doc.kind === 'video') doc.film = { ...t.film }
  // both colour schemes (docs/spec/editors.md, Light and dark colours): the written map
  // under the new page and element ids
  if (t.colorScheme) {
    const { map, ...scheme } = t.colorScheme
    doc.colorScheme = scheme
    if (map) {
      const moved: SchemeColourMap = {}
      for (const [page, els] of Object.entries(map)) {
        const id = idMap.get(page)
        if (!id) continue
        const ids = elementIds.get(page)!
        moved[id] = Object.fromEntries(
          Object.entries(els).flatMap(([el, kinds]) => {
            const to = el === '' ? '' : ids.get(el)
            return to === undefined ? [] : [[to, JSON.parse(JSON.stringify(kinds))]]
          }),
        )
      }
      doc.colorScheme.map = moved
    }
  }
  return doc
}

const baseDefaults = {
  rotation: 0,
  opacity: 1,
}

export function createGroup(partial: Partial<GroupElement> = {}): GroupElement {
  return {
    id: uid(),
    type: 'group',
    x: 100,
    y: 100,
    width: 200,
    height: 200,
    ...baseDefaults,
    children: [],
    ...partial,
  }
}

export function createText(partial: Partial<TextElement> = {}): TextElement {
  return {
    id: uid(),
    type: 'text',
    x: 100,
    y: 100,
    width: 300,
    height: 50,
    ...baseDefaults,
    text: 'Add your text',
    fontFamily: 'Inter',
    fontSize: 24,
    fontWeight: 400,
    italic: false,
    underline: false,
    strike: false,
    align: 'left',
    lineHeight: 1.25,
    letterSpacing: 0,
    color: '#1f232d',
    autoHeight: true,
    ...partial,
  }
}

export function createImage(partial: Partial<ImageElement> = {}): ImageElement {
  return {
    id: uid(),
    type: 'image',
    x: 100,
    y: 100,
    width: 400,
    height: 300,
    ...baseDefaults,
    src: '',
    cropX: 0.5,
    cropY: 0.5,
    cropScale: 1,
    radius: 0,
    flipH: false,
    flipV: false,
    filters: { ...NEUTRAL_FILTERS },
    ...partial,
  }
}

export function createShape(partial: Partial<ShapeElement> = {}): ShapeElement {
  // a line-like preset (brackets, braces, arcs) comes as a line: an outline and no fill
  const line = !!partial.shapeId && !!shapeById(partial.shapeId).outline
  return {
    id: uid(),
    type: 'shape',
    x: 100,
    y: 100,
    width: 200,
    height: 200,
    ...baseDefaults,
    shapeId: 'rect',
    ...(line
      ? { fill: 'transparent', stroke: '#1f232d', strokeWidth: 3 }
      : { fill: '#5b6cf4', strokeWidth: 0 }),
    ...partial,
  }
}

export function createLine(partial: Partial<LineElement> = {}): LineElement {
  return {
    id: uid(),
    type: 'line',
    x: 100,
    y: 100,
    width: 300,
    height: 24,
    ...baseDefaults,
    stroke: '#1f232d',
    strokeWidth: 3,
    strokeStyle: 'solid',
    startCap: 'none',
    endCap: 'none',
    ...partial,
  }
}

export function createFormControl(
  control: FormControlElement['control'],
  partial: Partial<FormControlElement> = {},
): FormControlElement {
  const toggle = control === 'checkbox' || control === 'radio'
  const id = uid()
  return {
    id,
    type: 'form',
    control,
    x: 100,
    y: 100,
    width: control === 'button' ? 160 : 280,
    height: toggle ? 32 : control === 'button' ? 44 : control === 'textarea' ? 140 : 76,
    ...baseDefaults,
    label: control,
    fieldName: id,
    value: '',
    placeholder: '',
    checked: false,
    step: 1,
    options: control === 'select' ? ['1', '2', '3'] : [],
    fontFamily: 'Inter',
    fontSize: 16,
    fontWeight: 400,
    color: '#1f232d',
    fill: '#ffffff',
    stroke: '#8b909a',
    strokeWidth: 1,
    radius: 4,
    ...partial,
  }
}

/** Deep-clone elements with fresh ids (for paste/duplicate) */
export function cloneElements(els: CanvasElement[], offset = 0): CanvasElement[] {
  const copies: CanvasElement[] = JSON.parse(JSON.stringify(els))
  const ids = new Map<string, string>()
  const reId = (e: CanvasElement) => {
    ids.set(e.id, (e.id = uid()))
    if (e.type === 'group') e.children.forEach(reId)
  }
  copies.forEach(reId)
  // copies copied together follow each other's copies (docs/spec/motion.md, 9.7 Sync)
  remapSync(copies, ids)
  for (const copy of copies) {
    copy.x += offset
    copy.y += offset
  }
  return copies
}

export const cloneElement = (el: CanvasElement, offset = 0): CanvasElement =>
  cloneElements([el], offset)[0]!
