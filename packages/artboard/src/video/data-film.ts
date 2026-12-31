// SPDX-License-Identifier: Apache-2.0
// Data to video (docs/spec/data-film.md): a table as a chart film, a video document of
// ordinary elements and effects. Pure: Sheets, the CLI, the MCP server and the assistant
// make the same film.
import type { ArtboardDocument, CanvasElement, Page } from '../types'
import { createDocument, createPage } from '../utils/factory'
import { areParts, barRace, columns, lines, ring } from './data-film-charts'
import { drawnAgain, signed } from './data-film-again'
import {
  block,
  CLOSE,
  fitted,
  label,
  linesOf,
  LOOK,
  OPEN,
  play,
  step,
  texts,
  widthOf,
  type Clock,
  type Frame,
} from './data-film-kit'
import { inStyle } from './data-film-look'
import { filmNumber } from './data-film-number'
import {
  FILM_SECONDS,
  filmPlan,
  largest,
  only,
  type FilmNotice,
  type FilmOptions,
  type FilmTable,
} from './data-film-plan'

export { filmOf } from './data-film-again'
export * from './data-film-plan'

/** ms: the first growth and the finished chart before it closes */
const GROWN = 1700
const HOLD = 1400

/** the largest size of `sizes` at which the title takes `most` lines or fewer; cut at the last */
function titleFit(title: string, sizes: readonly number[], width: number, most: number) {
  const size = sizes.find((s) => linesOf(title, s, width) <= most) ?? sizes.at(-1)!
  let text = title
  while (linesOf(text, size, width) > most)
    text = `${Array.from(text).slice(0, -2).join('').trimEnd()}…`
  return { text, size, lines: linesOf(text, size, width) }
}

const mark = (x: number, y: number, size: number) =>
  block({ x, y, width: size * 1.6, height: size * 0.22 }, LOOK.primary, { name: 'Mark' })

function opening(title: string, periods: readonly string[], f: Frame): CanvasElement[] {
  const width = f.width - 2 * f.margin
  const t = titleFit(
    title,
    f.portrait ? [128, 104, 84, 68] : [140, 112, 88, 68],
    width,
    f.portrait ? 6 : 3,
  )
  const named = [...new Set([periods[0]!, periods.at(-1)!])].filter(Boolean)
  const sub = f.portrait ? 60 : 56
  const height = t.size * 1.2 * t.lines + (named.length ? sub * 1.9 : 0)
  const y = (f.height - height) / 2
  const out: CanvasElement[] = [
    mark(f.margin, y - t.size * 0.5, t.size),
    play(
      label(
        t.text,
        { x: f.margin, y, width, size: t.size, lines: t.lines },
        { fontWeight: 700, name: 'Title' },
      ),
      step('text-rise', 0, 800),
    ),
  ]
  if (named.length)
    out.push(
      play(
        label(
          fitted(named.join(' – '), sub, width),
          { x: f.margin, y: y + t.size * 1.2 * t.lines + sub * 0.6, width, size: sub },
          { color: LOOK.muted, name: 'Periods' },
        ),
        step('fade', 700, 500),
      ),
    )
  return out
}

/** the title and the running period over a chart, and the room below them */
function heading(title: string, periods: readonly string[], f: Frame, clock: Clock) {
  const width = f.width - 2 * f.margin
  const most = (size: number) => Math.max(...periods.map((p) => widthOf(p, size)))
  const big = (f.portrait ? [120, 96, 72, 54] : [104, 84, 64, 48]).find(
    (s) => most(s) <= width * (f.portrait ? 1 : 0.42),
  )
  const size = big ?? (f.portrait ? 44 : 40)
  const running = periods.some(Boolean)
  const beside = running && !f.portrait ? Math.min(width * 0.45, most(size)) + 48 : 0
  const y = f.portrait ? 150 : 76
  const t = titleFit(
    title,
    f.portrait ? [64, 54, 46] : [56, 48, 40],
    width - beside,
    f.portrait ? 4 : 2,
  )
  const elements: CanvasElement[] = [
    mark(f.margin, y - 30, 44),
    label(
      t.text,
      { x: f.margin, y, width: width - beside, size: t.size, lines: t.lines },
      { fontWeight: 700, name: 'Title' },
    ),
  ]
  let end = y + t.size * 1.2 * t.lines
  if (running) {
    const shown = (p: string) => fitted(p, size, width * (f.portrait ? 1 : 0.45))
    const last = periods.length - 1
    const total = clock.grown + clock.run
    const period = label(
      shown(periods[last]!),
      { x: f.margin, y: f.portrait ? end + 12 : y - 18, width, size },
      {
        fontWeight: 700,
        color: LOOK.primary,
        align: f.portrait ? 'left' : 'right',
        name: 'Period',
      },
    )
    elements.push(
      last > 0
        ? play(
            period,
            // short enough a part for every period to show
            texts(
              0,
              total,
              (q) => {
                const run = Math.max(0, (q * total - clock.grown) / Math.max(1, clock.run))
                return shown(periods[Math.round(run * last)]!)
              },
              Math.ceil((total / clock.run) * last),
            ),
          )
        : period,
    )
    end = Math.max(end, period.y + size * 1.2)
  }
  const top = end + (f.portrait ? 36 : 28)
  return {
    elements,
    // a phone's own controls lie over the foot of a portrait film
    area: {
      x: f.margin,
      y: top,
      width,
      height: f.height - top - (f.portrait ? 200 : 60),
    },
  }
}

/** the last period's three largest, which hold to the end */
function closing(
  title: string,
  t: FilmTable,
  f: Frame,
  write: (v: number) => string,
): CanvasElement[] {
  const width = f.width - 2 * f.margin
  const all = largest(t)
  const now = all.filter((i) => t.values[i]!.at(-1) !== null)
  const order = (now.length ? now : all).slice(0, 3)
  const sizes = f.portrait ? [92, 68, 68] : [120, 76, 76]
  const under = [title, t.periods.at(-1)].filter(Boolean).join(' · ')
  const small = titleFit(under, f.portrait ? [48, 40] : [44, 38], width, 4)
  const headHeight = small.size * 1.2 * small.lines + 56
  const rowHeight = (k: number) => sizes[k]! * (f.portrait ? 2.7 : 1.45)
  const height = headHeight + order.reduce((sum, _, k) => sum + rowHeight(k), 0)
  let y = (f.height - height) / 2
  const out: CanvasElement[] = [
    mark(f.margin, y - 30, 44),
    label(
      small.text,
      { x: f.margin, y, width, size: small.size, lines: small.lines },
      { color: LOOK.muted, name: 'Title' },
    ),
  ]
  y += headHeight
  order.forEach((i, k) => {
    const size = sizes[k]!
    // its last value: a name may end before the last period
    const value = write([...t.values[i]!].reverse().find((v) => v !== null)!)
    const beside = f.portrait ? 0 : widthOf(value, size) + 60
    const named = [1, 0.8, 0.65]
      .map((s) => Math.round(size * s))
      .find((s) => widthOf(t.names[i]!, s) <= width - beside)
    const nameSize = named ?? Math.round(size * 0.65)
    const name = fitted(t.names[i]!, nameSize, width - beside)
    const at = 250 + 180 * k
    if (name)
      out.push(
        play(
          label(
            name,
            // on the line its value stands on
            { x: f.margin, y: y + (size - nameSize), width: width - beside, size: nameSize },
            { fontWeight: k ? 500 : 700, name: t.names[i]! },
          ),
          step('rise', at, 600),
        ),
      )
    out.push(
      play(
        label(
          value,
          {
            x: f.margin,
            y: f.portrait && name ? y + size * 1.15 : y,
            width,
            size,
          },
          {
            fontWeight: 700,
            align: f.portrait ? 'left' : 'right',
            color: k ? LOOK.muted : LOOK.primary,
            name: 'Value',
          },
        ),
        step('rise', at + 80, 600),
      ),
    )
    y += rowHeight(k)
  })
  return out
}

/**
 * the film of a table, drawn in `earlier` when that is a chart film to make again; throws the
 * plan's problem when there is none
 */
export function dataFilm(
  source: FilmTable,
  options: FilmOptions,
  earlier?: ArtboardDocument,
): { doc: ArtboardDocument; notices: FilmNotice[]; seconds: number } {
  const { kind, style = 'isotype', portrait = false, locale } = options
  const plan = filmPlan(source, options)
  if (plan.problem) throw new Error(plan.problem)
  const { table, notices } = plan
  const [least, most] = FILM_SECONDS
  const seconds = Math.min(most, Math.max(least, options.seconds ?? plan.seconds))
  const title = (options.title || table.title || 'Chart video').replace(/\s+/g, ' ').trim()
  const frame: Frame = portrait
    ? { width: 1080, height: 1920, margin: 72, portrait }
    : { width: 1920, height: 1080, margin: 96, portrait }
  const all = table.values.flat().filter((v): v is number => v !== null)
  const write = filmNumber(all, table.unit ?? {}, locale)
  const share = filmNumber([], { percent: true }, locale)

  const parts = kind === 'ring' && areParts(table)
  const asShare = (v: number) => share(table.unit?.percent ? v : v / 100)
  // the names put together in Other are no winner
  const together = notices.some(({ code }) => code === 'rest')
  const named = together ? only(table, table.names.map((_, i) => i).slice(0, -1)) : table

  const middle = seconds * 1000 - OPEN - CLOSE
  const single = table.periods.length < 2 || kind === 'ring'
  // a line and a lone name's columns start with their first period: nothing grows before it
  const grown = kind === 'line' || (kind === 'columns' && table.names.length === 1) ? 900 : GROWN
  const clock: Clock = single
    ? { grown: Math.min(middle - HOLD, 3200), run: 0 }
    : { grown, run: middle - grown - HOLD }
  const { elements, area } = heading(title, table.periods, frame, clock)
  const chart = { race: barRace, columns, line: lines, ring }[kind]

  const scene = (name: string, ms: number, els: CanvasElement[]): Page => ({
    ...createPage(LOOK.ground),
    name,
    advanceAfter: ms,
    elements: els,
  })
  const doc = createDocument({ name: title, width: frame.width, height: frame.height })
  doc.kind = 'video'
  doc.pages = [
    scene('Opening', OPEN, opening(title, table.periods, frame)),
    scene('Chart', middle, [...elements, ...chart({ table, frame, area, clock, write, share })]),
    scene('Closing', CLOSE, closing(title, named, frame, parts ? asShare : write)),
  ]
  doc.pages[1]!.transition = { effect: 'fade', duration: 400 }
  doc.pages[2]!.transition = { effect: 'fade', duration: 400 }
  doc.pages = signed(inStyle(doc.pages, style), kind, style)
  return { doc: earlier ? drawnAgain(earlier, doc) : doc, notices, seconds }
}
