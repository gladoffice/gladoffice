// SPDX-License-Identifier: Apache-2.0
// Picture slots and filling them (docs/spec/editors.md, Pictures for a style).
import { describe, expect, it } from 'vitest'
import type { GroupElement, ImageElement, Page } from '../types'
import { createImage, createText } from './factory'
import { fillPictureSlots, pictureCrop, pictureSlots, textOver } from './pictureSlots'

const picture = (id: string, extra: Partial<ImageElement> = {}) =>
  createImage({
    id,
    role: 'picture',
    src: `https://img.example/${id}.webp`,
    picture: `${id}.webp`,
    x: 0,
    y: 0,
    width: 600,
    height: 400,
    ...extra,
  })

describe('picture slots', () => {
  it('slots are the pictures with a library name, text sides from the text over them', () => {
    const group = {
      id: 'g',
      type: 'group',
      x: 100,
      y: 50,
      width: 300,
      height: 200,
      rotation: 0,
      opacity: 1,
      children: [picture('inner', { x: 0, y: 0, width: 300, height: 200 })],
    } as unknown as GroupElement
    const page: Page = {
      id: 'p',
      background: '#ffffff',
      elements: [
        picture('hero'),
        createText({ id: 't', text: 'Title', x: 20, y: 120, width: 200, height: 80 }),
        picture('logo', { role: 'logo' }),
        picture('paper', { role: undefined, deco: 'texture' }),
        picture('upload', { picture: undefined }),
        picture('empty', { src: '' }),
        group,
        createText({ id: 'blank', text: '  ', x: 300, y: 60, width: 80, height: 40 }),
      ],
    }
    const refs = pictureSlots({ pages: [page], styles: ['woodcut'] })
    expect(refs.map((r) => r.id)).toEqual(['hero', 'inner'])
    expect(refs[0]!.slot).toEqual({
      width: 600,
      height: 400,
      picture: 'hero.webp',
      text: 'left',
      styles: ['woodcut'],
    })
    // the group's offset counts; text painted before it or without letters does not
    expect(refs[1]!.slot).toMatchObject({ width: 300, height: 200, picture: 'inner.webp' })
    expect(refs[1]!.slot.text).toBeUndefined()
  })

  it('where the text sits on a slot', () => {
    const box = { x: 0, y: 0, width: 1000, height: 500 }
    expect(textOver(box, [{ x: 400, y: 200, width: 200, height: 100 }])).toBe('center')
    expect(textOver(box, [{ x: 700, y: 100, width: 250, height: 100 }])).toBe('right')
    expect(textOver(box, [{ x: 300, y: 400, width: 400, height: 80 }])).toBe('bottom')
    // mostly off the picture: not on it
    expect(textOver(box, [{ x: 900, y: 0, width: 400, height: 100 }])).toBeUndefined()
  })

  it('filling replaces src, name, aspect and crop and keeps the frame', () => {
    const hero = picture('hero', {
      mask: 'arch',
      borderColor: '#ffffff',
      borderWidth: 4,
      cropX: 0.1,
      cropY: 0.9,
      cropScale: 1.4,
      naturalAspect: 1,
    })
    const page: Page = {
      id: 'p',
      background: '#ffffff',
      elements: [hero, createText({ id: 't', text: 'Hi', x: 10, y: 100, width: 150, height: 200 })],
    }
    const doc = { pages: [page] }
    const refs = pictureSlots(doc)
    const filled = fillPictureSlots(
      doc,
      refs,
      [{ name: 'calm-left.webp', aspect: 2, textSide: 'left', thumb: false }],
      (name) => `https://img.example/${name}`,
    )
    const el = filled.pages[0]!.elements[0] as ImageElement
    expect(el).toMatchObject({
      src: 'https://img.example/calm-left.webp',
      picture: 'calm-left.webp',
      naturalAspect: 2,
      cropScale: 1,
      cropY: 0.5,
      mask: 'arch',
      borderColor: '#ffffff',
      borderWidth: 4,
    })
    // the calm left side stays in view: the crop leans to the left
    expect(el.cropX).toBeLessThan(0.5)
    // the original is untouched; a null choice keeps the picture
    expect((doc.pages[0]!.elements[0] as ImageElement).src).toBe('https://img.example/hero.webp')
    const kept = fillPictureSlots(doc, refs, [null], () => 'x')
    expect((kept.pages[0]!.elements[0] as ImageElement).picture).toBe('hero.webp')
  })
})

describe('slots that follow the style', () => {
  it('hand-chosen and uploaded pictures are not slots', () => {
    const page: Page = {
      id: 'p',
      background: '#ffffff',
      elements: [
        picture('bleed', { width: 1000, height: 760 }),
        picture('chosen', { custom: ['picture'] }),
        picture('upload', { picture: undefined, pictureOrigin: undefined }),
      ],
    }
    const refs = pictureSlots({ pages: [page], width: 1000, height: 800 })
    expect(refs.map((r) => r.id)).toEqual(['bleed'])
    // 95 % of the page: full-bleed
    expect(refs[0]!.slot.fullBleed).toBe(true)
  })

  it('a reused picture is cropped differently', () => {
    const frame = { width: 400, height: 400 }
    const choice = { name: 'a.webp', aspect: 1.5, textSide: 'none', thumb: false }
    expect(pictureCrop(frame, choice)).toEqual({ cropX: 0.5, cropY: 0.5, cropScale: 1 })
    const again = pictureCrop(frame, { ...choice, reused: true })
    expect(again.cropScale).toBe(1.25)
    expect(again.cropX).not.toBe(0.5)
  })
})
