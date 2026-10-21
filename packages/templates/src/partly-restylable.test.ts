// SPDX-License-Identifier: MIT
// docs/spec/template-semantics.md, Visual styles › Partly restylable templates
import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  addMarks,
  checkPartlyRestylable,
  decorationPictureMarks,
  serializeMarks,
} from '../scripts/partly-restylable.mjs'

const picture = (id: string, src: string) => ({
  id,
  pages: [
    {
      elements: [
        { id: 'a', type: 'text' },
        { id: 'g', type: 'group', children: [{ id: 'p', type: 'image', src: `asset:${src}` }] },
      ],
    },
  ],
})
const exclusions = {
  'frame.webp': 'frame: Leaves surround an empty middle',
  'grain.webp': 'texture: Paper grain without a subject',
  'bow.svg': 'ornament: A ribbon bow',
  'hero.webp': 'poster-a-g1: Paper grain is part of the picture.',
}

describe('partly restylable templates', () => {
  it('partly restylable marks name existing templates, each with a reason', () => {
    const templates = [picture('poster-a-g1', 'hero.webp'), picture('poster-b-g2', 'other.webp')]
    expect(checkPartlyRestylable({ 'poster-a-g1': 'Dot: grain' }, templates, exclusions)).toEqual(
      [],
    )
    const errors = checkPartlyRestylable(
      { 'poster-b-g2': 'x', 'poster-a-g1': ' ', 'poster-z-g9': 'gone' },
      templates,
      exclusions,
    ).join('\n')
    expect(errors).toMatch(/poster-z-g9 is not a template/)
    expect(errors).toMatch(/poster-a-g1 has no reason/)
    expect(errors).toMatch(/not in id order/)
  })

  it('a template with a decoration picture must be marked', () => {
    const templates = [
      picture('card-a-g1', 'frame.webp'),
      picture('card-b-g2', 'grain.webp'),
      picture('card-c-g3', 'bow.svg'),
      // a picture left out for another reason (Dot's list) marks nothing by itself
      picture('poster-a-g1', 'hero.webp'),
    ]
    const marks = decorationPictureMarks(templates, exclusions)
    expect(Object.keys(marks)).toEqual(['card-a-g1', 'card-b-g2', 'card-c-g3'])
    expect(marks['card-a-g1']).toBe(
      'decoration in a picture: frame.webp (frame: Leaves surround an empty middle)',
    )
    expect(checkPartlyRestylable(marks, templates, exclusions)).toEqual([])
    const { 'card-b-g2': _, ...missing } = marks
    expect(checkPartlyRestylable(missing, templates, exclusions).join()).toMatch(
      /card-b-g2 uses grain\.webp, a texture picture, and is not marked/,
    )
  })

  it("a delivery's list joins the marks, earlier reasons kept", () => {
    const { marks, added } = addMarks({ 'poster-b-g2': 'earlier' }, [
      ['poster-c-g3', 'Dot: grain'],
      ['poster-b-g2', 'Dot: later'],
      ['poster-a-g1', 'Dot: pencil'],
    ])
    expect(added).toBe(2)
    expect(marks).toEqual({
      'poster-a-g1': 'Dot: pencil',
      'poster-b-g2': 'earlier',
      'poster-c-g3': 'Dot: grain',
    })
    expect(Object.keys(marks)).toEqual(['poster-a-g1', 'poster-b-g2', 'poster-c-g3'])
    expect(serializeMarks(marks)).toBe(`${JSON.stringify(marks, null, 2)}\n`)
  })

  it('the tracked marks pass their checks', () => {
    const dir = new URL('../templates/', import.meta.url)
    const templates = readdirSync(dir)
      .filter((file) => file.endsWith('.json'))
      .map((file) => JSON.parse(readFileSync(new URL(file, dir), 'utf8')))
    const marks = JSON.parse(
      readFileSync(new URL('../partly-restylable.json', import.meta.url), 'utf8'),
    )
    const excluded = JSON.parse(
      readFileSync(new URL('../assets/library-exclude.json', import.meta.url), 'utf8'),
    )
    expect(checkPartlyRestylable(marks, templates, excluded)).toEqual([])
    expect(Object.keys(marks).length).toBeGreaterThan(138)
  })
})
