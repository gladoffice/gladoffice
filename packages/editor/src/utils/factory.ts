import type {
  ArtboardDocument,
  CanvasElement,
  ImageElement,
  LineElement,
  Page,
  ShapeElement,
  TextElement,
} from '../types'
import { NEUTRAL_FILTERS } from '../types'
import { uid } from './id'

export function createDocument(opts: {
  name?: string
  width: number
  height: number
}): ArtboardDocument {
  const now = Date.now()
  return {
    schema: 1,
    id: uid(),
    name: opts.name ?? 'Untitled design',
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

const baseDefaults = {
  rotation: 0,
  opacity: 1,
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
  return {
    id: uid(),
    type: 'shape',
    x: 100,
    y: 100,
    width: 200,
    height: 200,
    ...baseDefaults,
    shapeId: 'rect',
    fill: '#5b6cf4',
    strokeWidth: 0,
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

/** Deep-clone an element with fresh ids (for paste/duplicate) */
export function cloneElement(el: CanvasElement, offset = 0): CanvasElement {
  const copy: CanvasElement = JSON.parse(JSON.stringify(el))
  const reId = (e: CanvasElement) => {
    e.id = uid()
    if (e.type === 'group') e.children.forEach(reId)
  }
  reId(copy)
  copy.x += offset
  copy.y += offset
  return copy
}
