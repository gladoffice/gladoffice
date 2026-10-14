// SPDX-License-Identifier: MIT
// tools/infer-roles.mjs proposes roles from a template's geometry and text, and writes them
// into the template's JSON without reformatting it (docs/spec/template-semantics.md, Roles).
import { describe, expect, it } from 'vitest'
import { applyRoles, inferRoles, writeRoles } from '../tools/infer-roles-core.mjs'

type El = Record<string, unknown>

const text = (
  id: string,
  x: number,
  y: number,
  w: number,
  h: number,
  size: number,
  value: string,
  extra: El = {},
) => ({
  id,
  type: 'text',
  x,
  y,
  width: w,
  height: h,
  rotation: 0,
  opacity: 1,
  text: value,
  fontFamily: 'Inter',
  fontSize: size,
  fontWeight: 400,
  italic: false,
  underline: false,
  strike: false,
  align: 'left',
  lineHeight: 1.2,
  letterSpacing: 0,
  color: '#111111',
  ...extra,
})

const image = (id: string, x: number, y: number, w: number, h: number, src = '') => ({
  id,
  type: 'image',
  x,
  y,
  width: w,
  height: h,
  rotation: 0,
  opacity: 1,
  src,
  cropX: 0.5,
  cropY: 0.5,
  cropScale: 1,
  radius: 0,
  flipH: false,
  flipV: false,
  filters: {},
})

const deck = {
  id: 'presentation-roles',
  name: 'Roles',
  category: 'presentation',
  width: 1920,
  height: 1080,
  pages: [
    {
      id: 'p1',
      background: '#ffffff',
      elements: [
        image('art', 1000, 0, 920, 1080, 'asset:art.webp'),
        text('e1', 100, 140, 800, 40, 28, 'NORTHWIND STUDIO'),
        text('e2', 100, 200, 800, 260, 110, 'A plan for\nthe harbour'),
        text('e3', 100, 500, 800, 60, 40, 'Partnership proposal for 2027'),
      ],
    },
    {
      id: 'p2',
      background: '#ffffff',
      elements: [
        text('e4', 100, 80, 1700, 120, 80, 'Three things we will do'),
        text(
          'e5',
          100,
          300,
          1000,
          300,
          32,
          '• Open the yard\n• Hire two crews\n• Publish the numbers',
        ),
        text(
          'e6',
          1200,
          300,
          600,
          300,
          28,
          'Each step has an owner and a date; the board reviews them every quarter.',
        ),
      ],
    },
    {
      id: 'p3',
      background: '#ffffff',
      elements: [
        text('e7', 100, 80, 1700, 120, 80, 'The people'),
        image('f1', 100, 300, 400, 400),
        image('f2', 700, 300, 400, 400),
        text('n1', 100, 720, 400, 40, 32, 'Ada Byron', { fontWeight: 700 }),
        text('r1', 100, 770, 400, 30, 22, 'Engineer'),
        text('n2', 700, 720, 400, 40, 32, 'Grace Hopper', { fontWeight: 700 }),
        text('r2', 700, 770, 400, 30, 22, 'Admiral'),
      ],
    },
    {
      id: 'p4',
      background: '#ffffff',
      elements: [
        text('e8', 100, 80, 1700, 120, 80, 'What changed'),
        text('s1', 100, 400, 500, 200, 160, '72%'),
        text('l1', 100, 620, 500, 40, 28, 'of yards reopened'),
        text('s2', 900, 400, 500, 200, 160, '$4.2M'),
        text('l2', 900, 620, 500, 40, 28, 'raised in a year'),
      ],
    },
    {
      id: 'p5',
      background: '#ffffff',
      elements: [
        text('e9', 100, 300, 1700, 160, 100, 'Thank you'),
        text('e10', 100, 600, 800, 40, 28, 'hello@northwind.example'),
      ],
    },
  ],
}

const rolesOf = (t: typeof deck) => {
  const out = applyRoles(t, inferRoles(t))
  return out.pages.map((p: { role?: string; elements: El[] }) => ({
    page: p.role,
    ...Object.fromEntries(p.elements.map((e) => [e.id, e.role])),
  }))
}

describe('infer-roles', () => {
  it('finds a deck’s titles, subtitles, lists, people, figures and page roles', () => {
    const [cover, list, team, stats, closing] = rolesOf(deck)
    expect(cover).toMatchObject({
      page: 'title',
      art: 'picture',
      e1: 'eyebrow',
      e2: 'title',
      e3: 'subtitle',
    })
    expect(list).toMatchObject({ page: 'content', e4: 'title', e5: 'list', e6: 'body' })
    expect(team).toMatchObject({
      page: 'team',
      e7: 'title',
      f1: 'picture',
      n1: 'name',
      r1: 'role-title',
      n2: 'name',
      r2: 'role-title',
    })
    expect(stats).toMatchObject({
      page: 'stats',
      s1: 'stat',
      l1: 'stat-label',
      s2: 'stat',
      l2: 'stat-label',
    })
    expect(closing).toMatchObject({ page: 'closing', e9: 'title', e10: 'contact' })
  })

  it('is deterministic and keeps the roles an author set', () => {
    expect(inferRoles(deck)).toEqual(inferRoles(structuredClone(deck)))
    const authored = structuredClone(deck)
    Object.assign(authored.pages[1].elements[2], { role: 'quote' })
    Object.assign(authored.pages[1], { role: 'agenda' })
    const [, list] = rolesOf(authored as typeof deck)
    expect(list).toMatchObject({ page: 'agenda', e6: 'quote' })
  })

  it('writes roles into either file layout without changing anything else', () => {
    const layouts = [
      JSON.stringify(deck, null, 2) + '\n',
      // one element per line, as some template files are written
      JSON.stringify(deck, null, 2).replace(
        /\{\n\s+"id": "(e|f|n|r|s|l|art)[\s\S]*?\n\s+\}/g,
        (m) => JSON.stringify(JSON.parse(m)).replace(/":/g, '": ').replace(/,"/g, ', "'),
      ) + '\n',
    ]
    for (const before of layouts) {
      const inferred = inferRoles(JSON.parse(before))
      const after = writeRoles(before, inferred)
      expect(JSON.parse(after)).toEqual(applyRoles(JSON.parse(before), inferred))
      // taking the added fields out gives the file back byte for byte
      const stripped = after.replace(/"role": "[a-z-]+",(\s+|\s)/g, '')
      expect(stripped).toBe(before)
      // a second run adds nothing
      expect(writeRoles(after, inferRoles(JSON.parse(after)))).toBe(after)
    }
  })
})
