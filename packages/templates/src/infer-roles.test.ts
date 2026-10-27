// SPDX-License-Identifier: MIT
// tools/infer-roles.mjs proposes roles from a template's geometry and text, and writes them
// into the template's JSON without reformatting it (docs/spec/template-semantics.md, Roles).
import { describe, expect, it } from 'vitest'
import { applyRoles, inferRoles, refreshRoles, writeRoles } from '../tools/infer-roles-core.mjs'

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

const rolesOf = (t: typeof deck): Record<string, string | undefined>[] => {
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

  it('recognizes short parallel lines without turning wrapped prose or headlines into lists', () => {
    const sample = structuredClone(deck)
    sample.pages[1].elements = [
      text('e1', 100, 80, 1200, 220, 80, 'A better\nway to\nwork together'),
      text('e2', 100, 360, 1000, 250, 32, 'Open the yard\nHire two crews\nPublish the numbers'),
      text(
        'e3',
        100,
        650,
        1000,
        200,
        32,
        'Our work begins with\nthe people who keep\nthe harbour running.',
      ),
      text(
        'e4',
        1200,
        360,
        550,
        250,
        32,
        'Each team has an owner.\nThey meet every quarter.\nThe board reviews progress.',
      ),
      text('e5', 1200, 650, 550, 180, 28, 'DATA IN MOTION\nA DATA SCIENCE\nSYMPOSIUM'),
      text(
        'e6',
        1200,
        850,
        550,
        180,
        28,
        'Saturday, 11 July\nSeven in the evening\nThe Walled Garden',
      ),
    ]
    expect(rolesOf(sample)[1]).toMatchObject({ e1: 'title', e2: 'list', e3: 'body', e4: 'body' })
    expect(rolesOf(sample)[1].e5).not.toBe('list')
    expect(rolesOf(sample)[1].e6).not.toBe('list')
  })

  it('keeps the headline beside a big figure and labels the figure', () => {
    const sample = structuredClone(deck)
    sample.pages[3].elements = [
      text('e1', 100, 240, 600, 300, 240, '72%'),
      text('e2', 740, 240, 1050, 230, 80, 'More yards\nback at work'),
      text('e3', 100, 560, 600, 40, 28, 'of yards reopened'),
    ]
    expect(rolesOf(sample)[3]).toMatchObject({
      page: 'stats',
      e1: 'stat',
      e2: 'title',
      e3: 'stat-label',
    })
    sample.pages[3].elements = sample.pages[3].elements.filter((e) => e.id !== 'e2')
    expect(rolesOf(sample)[3]).toMatchObject({ e1: 'stat', e3: 'stat-label' })
    // The headline is the closest text to the figure, as on the glaze portfolio slide.
    sample.pages[3].elements = [
      text('e1', 79, 82, 741, 600, 439, '2'),
      text('e2', 984, 84, 817, 293, 70, 'Two original studies\nanchor the example'),
      text('e3', 1002, 477, 781, 140, 34, 'A transparent visual starting point.'),
      text('e4', 1005, 718, 775, 177, 37, 'original ceramic-glaze artworks'),
    ]
    expect(rolesOf(sample)[3]).toMatchObject({
      e1: 'stat',
      e2: 'title',
      e3: 'body',
      e4: 'stat-label',
    })
  })

  it('classifies app screens from headings and content without using navigation labels', () => {
    const sample = {
      ...deck,
      category: 'mobile-app',
      width: 390,
      height: 844,
      pages: ['Preferences', 'Search', 'Appointment', 'Create a reminder', 'Welcome', 'Today'].map(
        (heading, i) => ({
          id: `p${i}`,
          background: '#ffffff',
          elements: [
            text('title', 24, 100, 340, 60, 32, heading),
            text('nav1', 10, 800, 90, 20, 12, 'Profile'),
            text('nav2', 110, 800, 90, 20, 12, 'Settings'),
            text('nav3', 210, 800, 90, 20, 12, 'Home'),
          ],
        }),
      ),
    }
    sample.pages.push(
      {
        id: 'p6',
        background: '#ffffff',
        elements: [
          text('title', 24, 100, 340, 60, 32, 'Your next step'),
          text('a', 24, 250, 340, 40, 16, 'Name: __________'),
          text('b', 24, 320, 340, 40, 16, 'Email: __________'),
        ],
      },
      {
        id: 'p7',
        background: '#ffffff',
        elements: [
          text('title', 24, 100, 340, 60, 32, 'Choose a trail'),
          text('a', 24, 250, 340, 30, 16, 'Harbour loop'),
          text('b', 24, 320, 340, 30, 16, 'Forest loop'),
          text('c', 24, 390, 340, 30, 16, 'River loop'),
        ],
      },
      {
        id: 'p8',
        background: '#ffffff',
        elements: [
          text('title', 24, 100, 340, 60, 32, 'Untitled'),
          text('nav1', 10, 800, 90, 20, 12, 'Settings'),
        ],
      },
    )
    expect(rolesOf(sample).map((p) => p.page)).toEqual([
      'settings',
      'list',
      'detail',
      'form',
      'onboarding',
      'home',
      'form',
      'list',
      'other',
    ])
    sample.pages[0].id = 'home'
    sample.pages[0].elements[0].text = 'Give the festival three clear checks'
    expect(rolesOf(sample)[0].page).toBe('home')
  })

  it('gives a calendar grid, a status-bar clock and write-in lines their roles, and decorated elements none', () => {
    const weekdays = ['S', 'M', 'T', 'W', 'T', 'F', 'S']
    const calendar = {
      ...deck,
      category: 'calendar',
      width: 1000,
      height: 1400,
      pages: [
        {
          id: 'p1',
          background: '#ffffff',
          elements: [
            text('month', 100, 80, 800, 120, 96, 'Garden days'),
            ...weekdays.map((d, i) => text(`wd${i}`, 100 + i * 120, 300, 100, 30, 24, d)),
            ...Array.from({ length: 31 }, (_, i) =>
              text(
                `d${i + 1}`,
                100 + (i % 7) * 120,
                360 + Math.floor(i / 7) * 120,
                100,
                30,
                24,
                String(i + 1),
              ),
            ),
            text('week', 20, 360, 60, 30, 24, '48'),
            text('notes', 100, 1000, 800, 40, 24, 'Notes'),
            text('line', 100, 1060, 800, 40, 24, '________________________________'),
            Object.assign(image('paper', 0, 0, 1000, 1400, 'asset:paper.webp'), {
              deco: 'texture',
            }),
          ],
        },
      ],
    }
    const roles = rolesOf(calendar as typeof deck)[0]!
    expect(roles.month).toBe('title')
    for (let i = 1; i <= 31; i++) expect(roles[`d${i}`], `d${i}`).toBe('date')
    for (let i = 0; i < 7; i++) expect(roles[`wd${i}`], `wd${i}`).toBe('label')
    expect(roles.week).toBe('label')
    expect(roles.line).toBe('blank')
    expect(roles.paper).toBeUndefined()

    const app = {
      ...deck,
      category: 'mobile-app',
      width: 390,
      height: 844,
      pages: [
        {
          id: 'p1',
          name: 'Home',
          background: '#ffffff',
          elements: [
            text('clock', 24, 12, 60, 20, 15, '9:41'),
            text('title', 24, 100, 340, 60, 32, 'Good morning'),
          ],
        },
      ],
    }
    expect(rolesOf(app as typeof deck)[0]!.clock).toBe('time')
  })

  it("labels a status badge and skips only a phone's status bar", () => {
    const app = {
      ...deck,
      category: 'mobile-app',
      width: 390,
      height: 844,
      pages: [
        {
          id: 'p1',
          name: 'Bookings',
          background: '#ffffff',
          elements: [
            text('status-network', 300, 10, 40, 20, 13, 'LTE'),
            text('status-app', 120, 10, 120, 20, 13, 'Lantern'),
            text('statusbar-carrier', 24, 10, 60, 20, 13, 'Orange'),
            text('title', 24, 100, 340, 60, 32, 'My bookings'),
            text('bk1-name', 24, 300, 220, 30, 18, 'Herbal massage'),
            text('bk1-status', 260, 300, 110, 30, 14, 'Confirmed'),
            text('home-indicator', 130, 820, 130, 16, 10, 'swipe up'),
          ],
        },
      ],
    }
    const appRoles = rolesOf(app as typeof deck)[0]!
    expect(appRoles['status-network']).toBeUndefined()
    expect(appRoles['status-app']).toBeUndefined()
    expect(appRoles['statusbar-carrier']).toBeUndefined()
    expect(appRoles['home-indicator']).toBeUndefined()
    expect(appRoles['bk1-status']).toBe('label')

    const planner = {
      ...deck,
      category: 'planner',
      width: 1000,
      height: 1400,
      pages: [
        {
          id: 'p1',
          background: '#ffffff',
          elements: [
            text('title', 100, 80, 800, 120, 80, 'Sprint notebook'),
            text('task1', 100, 300, 500, 30, 20, 'Ship the importer'),
            text('task1-status', 700, 300, 160, 30, 18, 'Shipped'),
            text('task2', 100, 360, 500, 30, 20, 'Fix the search'),
            text('statusNVX-2', 700, 360, 160, 30, 18, 'Backlog'),
            text('status-bar', 0, 0, 1000, 20, 12, '9:41'),
          ],
        },
      ],
    }
    const plannerRoles = rolesOf(planner as typeof deck)[0]!
    expect(plannerRoles['task1-status']).toBe('label')
    expect(plannerRoles['statusNVX-2']).toBe('label')
    expect(plannerRoles['status-bar']).toBeUndefined()
  })

  it('recognizes event locations without treating prose or contacts as venues', () => {
    const sample = {
      ...deck,
      category: 'invitation',
      pages: [
        {
          id: 'p1',
          background: '#ffffff',
          elements: [
            text('e1', 100, 100, 1600, 160, 96, 'An evening together'),
            text('e2', 100, 300, 1200, 60, 32, '24 July 2027'),
            text('e3', 100, 380, 1200, 60, 32, 'The Willow Hotel, Riverside'),
            text('e4', 100, 470, 1200, 60, 32, 'Location: North Dock'),
            text('e5', 100, 560, 1200, 60, 32, '📍 Riverside, West End'),
            text(
              'e6',
              100,
              650,
              1200,
              80,
              32,
              'Visit our gallery to learn more about the artists.',
            ),
            text('e7', 100, 770, 1200, 60, 32, 'hello@willow.example'),
            text('e8', 100, 850, 1200, 60, 32, 'GARDEN DIRECTOR'),
            text('e9', 100, 940, 1200, 60, 32, 'Check the real venue before making plans'),
          ],
        },
      ],
    }
    expect(rolesOf(sample)[0]).toMatchObject({
      e1: 'title',
      e2: 'date',
      e3: 'location',
      e4: 'location',
      e5: 'location',
      e6: 'body',
      e7: 'contact',
    })
    expect(rolesOf(sample)[0].e8).not.toBe('location')
    expect(rolesOf(sample)[0].e9).not.toBe('location')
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

  it('refreshes inferred roles while keeping authored roles and all other bytes', () => {
    const authored = {
      ...deck,
      pages: [
        {
          id: 'p1',
          role: 'agenda',
          elements: [
            {
              id: 'band',
              type: 'group',
              x: 0,
              y: 0,
              width: 1920,
              height: 1080,
              role: 'section',
              section: 'hero',
              children: [
                text('title', 100, 80, 1700, 120, 80, 'Three things we will do'),
                text(
                  'copy',
                  100,
                  300,
                  1000,
                  300,
                  32,
                  'Open the yard\nHire two crews\nPublish the numbers',
                ),
                text('custom', 100, 700, 1000, 100, 32, 'Keep this author choice', {
                  role: 'quote',
                }),
                text('status-bar', 100, 1000, 100, 20, 12, '9:41'),
              ],
            },
          ],
        },
      ],
    }
    const current = structuredClone(authored)
    const children = current.pages[0].elements[0].children
    Object.assign(children[0], { role: 'stat-label' })
    Object.assign(children[1], { role: 'body' })
    Object.assign(children[3], { role: 'time' })
    // Matching is by id even when the current elements have moved.
    children.reverse()
    for (const indent of [undefined, 2]) {
      const before = JSON.stringify(current, null, indent) + '\n'
      const after = refreshRoles(before, authored)
      const result = JSON.parse(after)
      expect(result.pages[0].role).toBe('agenda')
      expect(result.pages[0].elements[0]).toMatchObject({ role: 'section', section: 'hero' })
      expect(
        Object.fromEntries(result.pages[0].elements[0].children.map((el: El) => [el.id, el.role])),
      ).toEqual({ title: 'title', copy: 'list', custom: 'quote', 'status-bar': undefined })
      const withoutRoles = (value: string) =>
        value.replace(/,\s*"role":\s*"[a-z-]+"|"role":\s*"[a-z-]+",\s*/g, '')
      expect(withoutRoles(after)).toBe(withoutRoles(before))
      expect(refreshRoles(after, authored)).toBe(after)
    }
  })

  it("leaves an auto layout's role-less row inside an authored collection to the validator", () => {
    // Dot's websites wrap a collection's items in a role-less auto-layout row; the validator
    // counts items through such rows, so the row itself must not become a second collection
    const card = (id: string, x: number) => ({
      id,
      type: 'group',
      role: 'item',
      x,
      y: 0,
      width: 300,
      height: 200,
      rotation: 0,
      opacity: 1,
      children: [
        text(`${id}-t`, 0, 0, 300, 40, 24, 'Card title'),
        text(`${id}-b`, 0, 60, 300, 80, 16, 'A short line of body copy here.'),
      ],
    })
    const site = {
      id: 'website-cards-row-test',
      category: 'website',
      width: 1440,
      height: 900,
      pages: [
        {
          id: 'home',
          elements: [
            {
              id: 'cards',
              type: 'group',
              role: 'collection',
              x: 90,
              y: 300,
              width: 1260,
              height: 200,
              rotation: 0,
              opacity: 1,
              autoLayout: { direction: 'column', gap: 0 },
              children: [
                {
                  id: 'cards-row',
                  type: 'group',
                  x: 0,
                  y: 0,
                  width: 1260,
                  height: 200,
                  rotation: 0,
                  opacity: 1,
                  autoLayout: { direction: 'row', gap: 30 },
                  children: [card('c0', 0), card('c1', 330), card('c2', 660)],
                },
              ],
            },
          ],
        },
      ],
    }
    const out = applyRoles(site, inferRoles(site))
    const row = out.pages[0].elements[0].children[0]
    expect(row.id).toBe('cards-row')
    expect(row.role).toBeUndefined()
    expect(row.children.map((c: El) => c.role)).toEqual(['item', 'item', 'item'])
  })
  it('makes no collection of repeated groups that cannot be items (decoration, pictures, charts)', () => {
    const g = (id: string, x: number, extra: El) => ({
      id,
      type: 'group',
      x,
      y: 0,
      width: 300,
      height: 200,
      rotation: 0,
      opacity: 1,
      ...extra,
      children: [text(`${id}-t`, 0, 0, 300, 40, 24, 'Card title')],
    })
    const site = {
      id: 'website-border-test',
      category: 'website',
      width: 1440,
      height: 900,
      pages: [
        {
          id: 'home',
          elements: [
            {
              id: 'band',
              type: 'group',
              x: 0,
              y: 300,
              width: 1440,
              height: 200,
              rotation: 0,
              opacity: 1,
              children: [
                g('border-left', 0, { deco: 'ornament' }),
                g('chart-a', 400, { role: 'chart' }),
                g('border-right', 800, { deco: 'ornament' }),
              ],
            },
          ],
        },
      ],
    }
    const out = applyRoles(site, inferRoles(site))
    expect(out.pages[0].elements[0].role).not.toBe('collection')
  })
})
