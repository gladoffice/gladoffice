// SPDX-License-Identifier: Apache-2.0
/**
 * Page structures for websites and apps (docs/spec/agent-editors.md, Design and Slides ›
 * Page structures): the bones of a page, chosen from its job and independent of its style.
 * `guide design layout` prints the lines after the layout ops; three worked op sequences are
 * the layout group's examples (design-examples.ts), which the guide completeness test runs on
 * a blank website and page-structures.test.ts checks in the resolved layout.
 */

const text = (id: string, label: string, x: number, y: number, width = 200, height = 32) => ({
  op: 'addElement',
  page: 0,
  element: { type: 'text', id, text: label, x, y, width, height },
})
const box = (id: string, x: number, y: number, width: number, height: number) => ({
  op: 'addElement',
  page: 0,
  element: { type: 'shape', id, shapeId: 'rect', x, y, width, height, fill: '#e8eaee' },
})
const group = (id: string, ids: string[]) => ({ op: 'groupElements', ids, id })
/** a frame's direction, gap and padding; `on` only on the outermost one, whose switch lays out the frames inside it too */
const frame = (id: string, direction: 'row' | 'column', gap: number, padding = 0, on = false) => ({
  op: 'setAutoLayout',
  id,
  ...(on ? { on } : {}),
  direction,
  gap,
  ...(padding ? { padding } : {}),
})
const width = (id: string, sizing: 'fixed' | 'fill', more: object = {}) => ({
  op: 'setSizing',
  id,
  width: sizing,
  ...more,
})

/** a link to a page of the site (the menu a collapsed nav exports is made of its links) */
const link = (id: string, page: number) => ({ op: 'setLink', id, link: { page } })
/** a page without auto layout exports at its fixed width: its breakpoints need it laid out */
const responsive = { op: 'makePageResponsive', page: 0 }

/** Worked op sequences, each on a blank website page. */
export const STRUCTURE_EXAMPLES = {
  /** a fixed sidebar beside a main area that fills; the sidebar becomes a menu at tablet */
  fixedSidebar: [
    responsive,
    text('navA', 'Overview', 24, 32),
    text('navB', 'Reports', 24, 80),
    text('navC', 'Settings', 24, 128),
    link('navA', 0),
    link('navB', 0),
    link('navC', 0),
    group('sidebar', ['navA', 'navB', 'navC']),
    text('heading', 'Overview', 300, 32, 600, 48),
    box('panel', 300, 112, 1100, 600),
    group('main', ['heading', 'panel']),
    group('shell', ['sidebar', 'main']),
    frame('shell', 'row', 0, 0, true),
    frame('sidebar', 'column', 16, 24),
    frame('main', 'column', 24, 32),
    width('sidebar', 'fixed'),
    width('main', 'fill'),
    { op: 'setBreakpoint', id: 'sidebar', at: 'tablet', collapse: true },
  ],
  /** three plan columns of equal width; at phone a column with the recommended plan first */
  pricing: [
    responsive,
    text('nameA', 'Basic', 80, 200),
    text('priceA', '[price] a month', 80, 240),
    text('nameB', 'Team', 520, 200),
    text('priceB', '[price] a month', 520, 240),
    text('nameC', 'Company', 960, 200),
    text('priceC', '[price] a month', 960, 240),
    group('planA', ['nameA', 'priceA']),
    group('planB', ['nameB', 'priceB']),
    group('planC', ['nameC', 'priceC']),
    group('plans', ['planA', 'planB', 'planC']),
    frame('plans', 'row', 24, 0, true),
    frame('planA', 'column', 8, 24),
    frame('planB', 'column', 8, 24),
    frame('planC', 'column', 8, 24),
    width('planA', 'fill', { grow: 1 }),
    width('planB', 'fill', { grow: 1 }),
    width('planC', 'fill', { grow: 1 }),
    { op: 'setAutoLayout', id: 'plans', at: 'phone', direction: 'column' },
    { op: 'setBreakpoint', id: 'planB', at: 'phone', index: 0 },
  ],
  /** a header, navigation, main and aside in a row, a footer; the aside hides at tablet */
  holyGrail: [
    responsive,
    text('top', 'Header', 24, 24, 1392, 40),
    text('menu', 'Menu', 24, 96, 200, 400),
    box('content', 248, 96, 920, 400),
    text('aside', 'Related', 1192, 96, 224, 400),
    text('foot', 'Footer', 24, 520, 1392, 40),
    group('columns', ['menu', 'content', 'aside']),
    group('page', ['top', 'columns', 'foot']),
    frame('page', 'column', 24, 24, true),
    frame('columns', 'row', 24),
    width('columns', 'fill'),
    width('menu', 'fixed'),
    width('content', 'fill'),
    width('aside', 'fixed'),
    { op: 'setBreakpoint', id: 'aside', at: 'tablet', hidden: true },
    { op: 'setAutoLayout', id: 'columns', at: 'phone', direction: 'column' },
  ],
}

/** the guide lines after the layout ops (`guide design layout`) */
export const PAGE_STRUCTURES: readonly string[] = [
  "Page structures: pick a page's bones from its job; its style (colour, type, surface) is separate and never changes them. Build each from layout frames: a page without auto layout (a blank page) is made responsive first (makePageResponsive), or it exports at its fixed width with no tablet or phone changes; group from the inside out, turn auto layout on once on the outermost group (setAutoLayout on: true lays out the groups inside it too), then set each frame's direction, gap and padding, and the tablet and phone changes in the same batch.",
  '- Dashboard: a fixed sidebar or a top bar; a row of 3-5 key figures, each a number with its period and its change; a grid of charts, the main one twice as wide; a detail table last. Phone: two figures a row, one chart a row.',
  '- Data table: a toolbar row (search, filters, the main action at the end) above one full-width table, numbers aligned to the end, a row count or pages below. Rows built as groups become cards at phone (setAutoLayout {direction: column, at: phone}).',
  '- Timeline: one column of events in order, each a row of its date (fixed width, at the start side) and its text, with a thin rule as the spine; at phone the dates sit above the text.',
  '- Auth (sign in, sign up, reset): one column 360-420 px wide (setSizing maxWidth), a title, labelled fields, the main button full width and one secondary link; on desktop a picture or a short statement may take the other half, hidden at phone.',
  '- Pricing: a row of 2-4 plan columns of equal width (fill, grow 1) with the same rows in the same order (name, price and period, main action, features); the recommended plan is marked by its fill or a label, never by a bigger size; questions or a comparison table below. Phone: a column, the recommended plan first (setBreakpoint index 0).',
  '- Card stack (a feed, a list of articles or results): a column of full-width cards with one gap of 16-24 px, each card a column (picture, title, one line, details); on wide screens a row that wraps (wrap: true) into 2-3 columns.',
  '- Fixed sidebar: a row of the sidebar (fixed, 240-280 px) and the main area (fill); at tablet the sidebar collapses into a menu button (setBreakpoint collapse) listing its links, so each item is a link (setLink).',
  '- F-pattern (reading pages: articles, help, search results): the headline across the top, then a column whose headings and first words start on one edge, the key word first in each; nothing that matters far along the line.',
  '- Z-pattern (a short screen with little text, such as a landing opening): the logo at the top start, the main action at the top end, the headline and picture across the middle, the call to action at the bottom end.',
  '- Holy grail: a header; a row of navigation (fixed), main (fill) and aside (fixed); a footer. At tablet the aside hides or moves below; at phone the row becomes a column.',
  'Worked sequences: the examples of setAutoLayout (fixed sidebar), setSizing (pricing) and setBreakpoint (holy grail).',
]
