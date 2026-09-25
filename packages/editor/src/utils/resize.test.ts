import { describe, expect, it } from 'vitest'
import { createDocument, createShape, createText, createImage } from './factory'
import { resizePageContent, resizedCopy } from './resize'
import { elementAabb } from './geometry'

const square = { width: 1080, height: 1080 }
const story = { width: 1080, height: 1920 }

describe('layout-aware resize', () => {
  it('never distorts shapes: circles stay circles', () => {
    const doc = createDocument(square)
    const circle = createShape({ shapeId: 'circle', x: 440, y: 440, width: 200, height: 200 })
    doc.pages[0].elements.push(circle)
    resizePageContent(doc.pages[0], square, { width: 1920, height: 1080 })
    expect(circle.width).toBeCloseTo(circle.height)
  })

  it('stretches full-bleed backgrounds to the new edges', () => {
    const doc = createDocument(square)
    const bg = createImage({ x: 0, y: 0, width: 1080, height: 1080 })
    doc.pages[0].elements.push(bg)
    resizePageContent(doc.pages[0], square, story)
    expect(elementAabb(bg)).toEqual({ x: 0, y: 0, width: 1080, height: 1920 })
  })

  it('keeps edge-anchored content at its edge and centered content centered', () => {
    const doc = createDocument(square)
    const footer = createText({ x: 80, y: 980, width: 400, height: 40, fontSize: 24 })
    const title = createText({ x: 240, y: 520, width: 600, height: 40, fontSize: 48 })
    doc.pages[0].elements.push(footer, title)
    resizePageContent(doc.pages[0], square, story)
    // footer stays 60px above the bottom edge
    expect(1920 - (footer.y + footer.height)).toBeCloseTo(60)
    // title stays horizontally centered and scales type uniformly (s = 1)
    expect(title.x + title.width / 2).toBeCloseTo(540)
    expect(title.fontSize).toBe(48)
  })

  it('scales type by the smaller ratio when shrinking', () => {
    const doc = createDocument(story)
    const t = createText({ x: 100, y: 100, width: 300, height: 60, fontSize: 60 })
    doc.pages[0].elements.push(t)
    resizePageContent(doc.pages[0], story, { width: 540, height: 1920 })
    expect(t.fontSize).toBe(30)
  })

  it('resizedCopy leaves the source untouched and re-ids everything', () => {
    const doc = createDocument(square)
    const shape = createShape({ x: 10, y: 10 })
    doc.pages[0].elements.push(shape)
    const copy = resizedCopy(doc, 1920, 1080, 'Wide')
    expect(copy.id).not.toBe(doc.id)
    expect(copy.pages[0].elements[0].id).not.toBe(shape.id)
    expect(shape.x).toBe(10)
    expect(copy.width).toBe(1920)
    expect(copy.name).toBe('Wide')
  })
})
