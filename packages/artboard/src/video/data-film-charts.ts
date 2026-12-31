// SPDX-License-Identifier: Apache-2.0
// The charts of a chart film (docs/spec/data-film.md, The film): bars that race, columns,
// lines and a ring, each drawn as it stands at the end and moved there by keyframes.
import { createChart } from '../chart/data'
import type { CanvasElement } from '../types'
import { createGroup, createShape } from '../utils/factory'
import {
  block,
  colourOf,
  countIn,
  fewest,
  fitted,
  GROW,
  heldAt,
  label,
  LOOK,
  moments,
  moves,
  play,
  span,
  step,
  texts,
  valueAt,
  widthOf,
  type ChartInput,
  type Key,
} from './data-film-kit'
import type { FilmTable } from './data-film-plan'

const EASE = 'settle'
const widest = (list: readonly string[], size: number) =>
  Math.max(0, ...list.map((s) => widthOf(s, size)))
/** when mark `i` of `n` starts to grow, all of them grown by `grown` */
const growAt = (i: number, n: number, grown: number) =>
  200 + Math.max(0, Math.min(120, (grown - GROW - 200) / Math.max(1, n - 1))) * i

const extent = (values: readonly (readonly (number | null)[])[]) => {
  const all = values.flat().filter((v): v is number => v !== null)
  return { min: Math.min(0, ...all), max: Math.max(0, ...all) }
}

/**
 * A bar from the zero line, drawn at its last length and scaled through `length` (px, signed);
 * a bar whose sign changes is two. `at` places a length's box; `side` is what scales.
 */
function bar(
  lengths: { at: number; length: number; ease?: string }[],
  longest: number,
  side: 'sx' | 'sy',
  fill: string,
  at: (length: number, sign: 1 | -1) => { x: number; y: number; width: number; height: number },
): CanvasElement[] {
  return ([1, -1] as const).flatMap((sign) => {
    const own = lengths.map((k) => ({ ...k, length: Math.max(0, k.length * sign) }))
    if (own.every((k) => k.length === 0)) return []
    // scaled at most 100 times: a bar that ends at nothing is drawn as a sliver
    const rest = Math.max(own.at(-1)!.length, longest / 90)
    const keys = own.map(({ length, ...k }): Key => ({
      ...k,
      [side]: Math.round((length / rest) * 1e4) / 1e4,
    }))
    const origin = side === 'sx' ? (sign > 0 ? '0 50' : '100 50') : sign > 0 ? '50 100' : '50 0'
    return [play(block(at(rest, sign), fill, { name: 'Bar' }), ...moves(keys, origin))]
  })
}

/** bars that run through the periods, each at its rank of the moment */
export function barRace({ table, frame, area, clock, write }: ChartInput): CanvasElement[] {
  const { names, values } = table
  const { portrait } = frame
  const last = table.periods.length - 1
  const at = moments(table.periods.length, clock)
  const shown = Math.min(10, names.length)
  const pitch = Math.min(area.height / shown, portrait ? 190 : 150)
  const top = area.y + (portrait ? 0 : (area.height - pitch * shown) / 2)

  // each name's rank ten times a second; ties keep the table's order
  const ticks = last > 0 ? Math.round(clock.run / 100) : 0
  const ranks = Array.from({ length: ticks + 1 }, (_, k) => {
    const period = ticks ? (k / ticks) * last : 0
    const now = values.map((row) => valueAt(row, period))
    const there = names.map((_, i) => i).filter((i) => now[i] !== null)
    there.sort((a, b) => now[b]! - now[a]! || a - b)
    return names.map((_, i) => there.indexOf(i))
  })
  const inside = (rank: number | undefined) => rank !== undefined && rank >= 0 && rank < shown
  const racers = names.map((_, i) => i).filter((i) => ranks.some((r) => inside(r[i])))

  const size = Math.round(Math.min(portrait ? 42 : 46, pitch * (portrait ? 0.3 : 0.48)))
  const figure = Math.round(size * 1.05)
  const nameWidth = portrait
    ? area.width
    : Math.min(
        area.width * 0.26,
        widest(
          racers.map((i) => names[i]!),
          size,
        ) + 4,
      )
  const left = area.x + (portrait ? 0 : nameWidth + 22)
  const { min, max } = extent(racers.map((i) => values[i]!))
  const valueWidth = Math.max(widthOf(write(max), figure), widthOf(write(min), figure)) + 20
  const room = area.x + area.width - left - valueWidth
  // a table with negative values keeps one scale and one zero line
  const fixed = min < 0
  const zero = left + (fixed ? (room * -min) / (max - min) : 0)
  const tops = at.map(({ period }) =>
    Math.max(0, ...racers.map((i) => valueAt(values[i]!, period) ?? 0)),
  )
  const px = (v: number, k: number) =>
    fixed ? (v / (max - min)) * room : tops[k]! > 0 ? (v / tops[k]!) * room : 0

  const barHeight = pitch * (portrait ? 0.4 : 0.7)
  const barTop = portrait ? size * 1.3 : (pitch - barHeight) / 2
  const out: CanvasElement[] = racers.map((i) => {
    const row = values[i]!
    const grow = growAt(Math.min(shown - 1, Math.max(0, ranks[0]![i]!)), shown, clock.grown)
    const lengths = at.map((m, k) => ({ at: m.at, length: px(heldAt(row, m.period), k) }))
    const rank = (k: number) => ranks[Math.min(ticks, Math.max(0, k))]![i]!
    const y = inside(rank(ticks)) ? top + rank(ticks) * pitch : frame.height + 40
    // it changes place while its value passes another's, over 700 ms, and fades past the last
    // (less at the start, where it waits on the place it has)
    const mean = (of: (rank: number) => number, k: number) => {
      const reach = Math.min(3, k)
      let sum = 0
      for (let d = -reach; d <= reach; d++) sum += of(rank(k + d))
      return sum / (2 * reach + 1)
    }
    const places = fewest(
      Array.from({ length: ticks + 4 }, (_, k): Key => ({
        at: clock.grown + 100 * k,
        y: top + pitch * mean((r) => (inside(r) ? r : shown), k) - y,
        opacity: mean((r) => (inside(r) ? 1 : 0), k),
      })),
      62,
    )
    const end = Math.max(0, lengths.at(-1)!.length)
    const text = write(heldAt(row, last))
    const colour = colourOf(i)
    const path = [
      { at: 0, length: 0 },
      { at: grow, length: 0, ease: EASE },
      { at: grow + GROW, length: lengths[0]!.length },
      ...lengths,
    ]
    const children: CanvasElement[] = [
      ...bar(path, room, 'sx', colour, (length, sign) => ({
        x: zero - area.x - (sign < 0 ? length : 0),
        y: barTop,
        width: length,
        height: barHeight,
      })),
      label(
        fitted(names[i]!, size, portrait ? area.width : nameWidth),
        { x: 0, y: portrait ? 0 : (pitch - size * 1.2) / 2, width: nameWidth, size },
        { align: portrait ? 'left' : 'right', name: 'Name' },
      ),
      play(
        label(
          text,
          {
            x: zero - area.x + end + 14,
            y: barTop + (barHeight - figure * 1.2) / 2,
            width: valueWidth,
            size: figure,
          },
          { fontWeight: 700, name: 'Value' },
        ),
        last > 0
          ? texts(clock.grown, clock.run, (q) => write(heldAt(row, q * last)), last)
          : countIn(grow, heldAt(row, 0), write),
        ...moves(path.map(({ length, ...k }): Key => ({ ...k, x: Math.max(0, length) - end }))),
      ),
    ]
    return play(
      createGroup({
        x: area.x,
        y,
        width: area.width,
        height: pitch,
        name: names[i]!,
        children,
      }),
      ...moves([{ ...places[0]!, at: 0, opacity: 0 }, { ...places[0]!, at: 300 }, ...places]),
    )
  })
  if (fixed)
    out.unshift(
      block({ x: zero - 1, y: top, width: 2, height: pitch * shown }, LOOK.muted, {
        name: 'Zero line',
      }),
    )
  return out
}

/** columns of every name through the periods; with one name, a column a period */
export function columns({ table, frame, area, clock, write }: ChartInput): CanvasElement[] {
  // no column before a name's first value and after its last
  const said = (v: number | null) => (v === null ? '–' : write(v))
  const last = table.periods.length - 1
  const alone = table.names.length === 1 && last > 0
  const labels = alone ? table.periods : table.names
  const n = labels.length
  const { min, max } = extent(table.values)
  const pitch = Math.min(area.width / n, frame.portrait ? 300 : 340)
  const left = area.x + (area.width - pitch * n) / 2
  const width = pitch * (n > 24 ? 0.8 : 0.68)

  const size = 34
  // with too many columns for a value over each, one value runs beside the period
  const figure = Math.min(
    40,
    Math.floor((size * pitch * 0.96) / widest([write(max), write(min)], size)),
  )
  const over = figure >= 22
  // names take two lines at most; period labels too close together are thinned
  const every = alone ? Math.ceil((widest(labels, size) + 16) / pitch) : 1
  const nameSize = alone ? size : Math.max(24, Math.min(size, Math.floor(pitch / 5)))
  const nameLines = alone ? 1 : 2
  const top = area.y + (over ? figure * 1.3 : 20)
  const height = area.y + area.height - top - nameSize * 1.2 * nameLines - 20
  const scale = max - min > 0 ? height / (max - min) : 0
  const zero = top + max * scale

  const at = moments(table.periods.length, clock)
  const out: CanvasElement[] = []
  for (let i = 0; i < n; i++) {
    const row = alone ? [table.values[0]![i]!] : table.values[i]!
    const start = alone
      ? clock.grown + (clock.run * i) / last - GROW / 2
      : growAt(i, n, clock.grown)
    if (row.every((v) => v === null)) continue
    const path = alone
      ? [{ at: clock.grown + clock.run + GROW, length: row[0]! * scale }]
      : at.map((m) => ({ at: m.at, length: (valueAt(row, m.period) ?? 0) * scale }))
    const lengths = [
      { at: 0, length: 0 },
      { at: start, length: 0, ease: EASE },
      { at: start + GROW, length: path[0]!.length },
      ...path,
    ].sort((a, b) => a.at - b.at)
    const x = left + pitch * i
    out.push(
      ...bar(lengths, height, 'sy', alone ? colourOf(0) : colourOf(i), (length, sign) => ({
        x: x + (pitch - width) / 2,
        y: sign > 0 ? zero - length : zero,
        width,
        height: length,
      })),
    )
    if (over) {
      const end = Math.max(0, path.at(-1)!.length)
      const value = valueAt(row, alone ? 0 : last)
      out.push(
        play(
          label(
            said(value),
            { x: x - 20, y: zero - end - figure * 1.25, width: pitch + 40, size: figure },
            { fontWeight: 700, align: 'center', name: 'Value' },
          ),
          alone || last === 0
            ? countIn(start, value!, write)
            : texts(clock.grown, clock.run, (q) => said(valueAt(row, q * last)), last),
          ...moves(
            lengths.map(({ length, ...k }): Key => ({ ...k, y: end - Math.max(0, length) })),
          ),
        ),
      )
    }
    if ((n - 1 - i) % every === 0) {
      const box = pitch * (alone ? every : 0.94)
      out.push(
        label(
          alone ? labels[i]! : twoLines(labels[i]!, nameSize, box),
          {
            x: x + (pitch - box) / 2,
            y: top + height + 14,
            width: box,
            size: nameSize,
            lines: nameLines,
          },
          { align: 'center', color: LOOK.muted, name: labels[i]! },
        ),
      )
    }
  }
  out.push(
    block({ x: left, y: zero - 1.5, width: pitch * n, height: 3 }, LOOK.ink, { name: 'Zero line' }),
  )
  if (!over && alone)
    out.push(
      play(
        label(
          write(heldAt(table.values[0]!, last)),
          { x: area.x, y: area.y - 10, width: area.width, size: 64 },
          { fontWeight: 700, align: frame.portrait ? 'left' : 'right', name: 'Value' },
        ),
        texts(
          clock.grown,
          clock.run,
          (q) => write(heldAt(table.values[0]!, Math.round(q * last))),
          last,
        ),
      ),
    )
  return out
}

/** the text cut to what two lines of `width` px hold */
function twoLines(text: string, size: number, width: number): string {
  // a word that is wider than the box is cut, not broken
  const words = text.split(' ').map((w) => fitted(w, size, width))
  return fitted(words.join(' '), size, width * 1.7)
}

/** round values for an axis of about `count` lines */
function ticks(min: number, max: number, count: number): number[] {
  const raw = (max - min) / count || 1
  const power = 10 ** Math.floor(Math.log10(raw))
  const by = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= raw * 0.999)!
  const from = Math.floor(min / by + 1e-9)
  const to = Math.ceil(max / by - 1e-9)
  return Array.from({ length: to - from + 1 }, (_, i) => (from + i) * by)
}

/** places at least `gap` apart, in the same order and as near as may be, within `lo`–`hi` */
function spread(places: readonly number[], gap: number, lo: number, hi: number): number[] {
  const order = places.map((_, i) => i).sort((a, b) => places[a]! - places[b]! || a - b)
  const out = [...places]
  order.forEach((i, k) => {
    out[i] = Math.max(out[i]!, k ? out[order[k - 1]!]! + gap : lo)
  })
  ;[...order].reverse().forEach((i, k, all) => {
    out[i] = Math.min(out[i]!, k ? out[all[k - 1]!]! - gap : hi)
  })
  return out
}

/** lines that draw at an even speed, each with a point, its name and its value at the head */
export function lines({ table, frame, area, clock, write }: ChartInput): CanvasElement[] {
  const { names, periods, values } = table
  const last = periods.length - 1
  const all = values.flat().filter((v): v is number => v !== null)
  const [low, high] = [Math.min(...all), Math.max(...all)]
  // from zero, unless the lines would be flat near the top
  const from = low > 0 && low > high * 0.5 ? low : Math.min(0, low)
  const axis = ticks(from, Math.max(high, from === 0 ? 0 : -Infinity), 4)
  const [bottomValue, topValue] = [
    axis[0]!,
    axis.at(-1)! === axis[0]! ? axis[0]! + 1 : axis.at(-1)!,
  ]

  const small = frame.portrait ? 30 : 28
  const size = 34
  const alone = names.length === 1
  const wide = Math.min(
    area.width * (frame.portrait ? 0.3 : 0.22),
    Math.max(widest(names, size), widest([write(high), write(low)], alone ? 56 : 38)) + 4,
  )
  const left =
    area.x +
    widest(
      axis.map((v) => write(v, true)),
      small,
    ) +
    16
  const right = area.x + area.width - wide - 28
  const top = area.y + 24
  const height = Math.min(area.height - 24 - small * 1.2 - 24, frame.portrait ? 1050 : Infinity)
  const x = (p: number) => left + ((right - left) * p) / last
  const y = (v: number) => top + height * (1 - (v - bottomValue) / (topValue - bottomValue))

  const out: CanvasElement[] = axis.flatMap((v) => [
    block(
      { x: left, y: y(v) - 1, width: right - left, height: 2 },
      v === 0 ? LOOK.muted : LOOK.line,
      {
        name: 'Grid line',
      },
    ),
    label(
      write(v, true),
      { x: area.x, y: y(v) - small * 0.6, width: left - area.x - 14, size: small },
      { align: 'right', color: LOOK.muted, name: 'Axis' },
    ),
  ])
  const labelWidth = widest(periods, small) + 40
  const every = Math.max(1, Math.ceil(labelWidth / ((right - left) / last)))
  periods.forEach((p, i) => {
    if (!p || (last - i) % every !== 0) return
    const box = Math.min(labelWidth, 420)
    out.push(
      label(
        fitted(p, small, box),
        { x: x(i) - box / 2, y: top + height + 18, width: box, size: small },
        { align: 'center', color: LOOK.muted, name: 'Axis' },
      ),
    )
  })

  const at = moments(periods.length, clock)
  const tag = alone ? 56 * 1.2 : size * 1.2 + 38 * 1.2 + 6
  const heads = at.map(({ period }) =>
    spread(
      values.map((row) => y(heldAt(row, period))),
      tag,
      top + tag / 2 - 24,
      top + height - tag / 2,
    ),
  )
  const pad = 12
  names.forEach((name, i) => {
    const row = values[i]!
    const [a, b] = span(row)
    const colour = colourOf(i)
    const inBox = { width: right - left + 2 * pad, height: height + 2 * pad }
    const points = row.flatMap((v, p) =>
      v === null
        ? []
        : [
            `${((100 * (x(p) - left + pad)) / inBox.width).toFixed(3)} ${((100 * (y(v) - top + pad)) / inBox.height).toFixed(3)}`,
          ],
    )
    if (points.length > 1)
      out.push(
        play(
          createShape({
            x: left - pad,
            y: top - pad,
            ...inBox,
            path: `M${points.join('L')}`,
            fill: 'transparent',
            stroke: colour,
            strokeWidth: names.length > 4 ? 6 : 8,
            strokeCap: 'round',
            strokeJoin: 'round',
            name,
          }),
          step('keyframes', 0, clock.grown + clock.run, {
            params: { kf: JSON.stringify(revealed(clock, pad / inBox.width)) },
          }),
        ),
      )
    // the head waits at the line's first point and stays at its last
    const clamp = (p: number) => Math.min(b, Math.max(a, p))
    const place = (k: number) => {
      const p = clamp(at[k]!.period)
      return { x: x(p), y: y(heldAt(row, p)) }
    }
    const end = place(at.length - 1)
    // it comes with the first point of its line
    const appears = (k: number) => (at[k]!.period >= a - 1e-9 ? 1 : 0)
    const keyed = (of: (k: number) => { x: number; y: number }, rest: { x: number; y: number }) =>
      moves([
        { at: 0, x: of(0).x - rest.x, y: of(0).y - rest.y, opacity: 0 },
        { at: clock.grown - 500, x: of(0).x - rest.x, y: of(0).y - rest.y, opacity: 0 },
        ...at.map((m, k): Key => ({
          at: m.at,
          x: of(k).x - rest.x,
          y: of(k).y - rest.y,
          opacity: appears(k),
        })),
      ])
    const dot = names.length > 4 ? 11 : 14
    out.push(
      play(
        createShape({
          shapeId: 'circle',
          x: end.x - dot,
          y: end.y - dot,
          width: 2 * dot,
          height: 2 * dot,
          fill: colour,
          stroke: LOOK.ground,
          strokeWidth: 4,
          name: 'Point',
        }),
        ...keyed(place, end),
      ),
    )
    const head = (k: number) => ({ x: place(k).x + dot + 12, y: heads[k]![i]! - tag / 2 })
    const rest = head(at.length - 1)
    const value = play(
      label(
        write(heldAt(row, b)),
        { x: 0, y: alone ? 0 : size * 1.15, width: wide, size: alone ? 56 : 38 },
        { fontWeight: 700, color: colour, name: 'Value' },
      ),
      texts(clock.grown, clock.run, (q) => write(heldAt(row, clamp(q * last))), last),
    )
    out.push(
      play(
        createGroup({
          ...rest,
          width: wide,
          height: tag,
          name,
          children: alone
            ? [value]
            : [
                label(
                  fitted(name, size, wide),
                  { x: 0, y: 0, width: wide, size },
                  { name: 'Name' },
                ),
                value,
              ],
        }),
        ...keyed(head, rest),
      ),
    )
  })
  return out
}

/** the clip that opens a line from its first point to its last at an even speed */
const revealed = ({ grown, run }: { grown: number; run: number }, pad: number) => {
  const side = (inset: number) => [0, Math.round(inset * 1e4) / 100, 0, 0]
  return [
    { offset: 0, inset: side(1) },
    { offset: grown / (grown + run), inset: side(1 - pad) },
    { offset: 1, inset: side(pad) },
  ]
}

/** the last period as a ring, its shares listed beside it */
/** whether the values are parts of 100, which say their share themselves and need no sum */
export const areParts = ({ values, unit }: FilmTable) => {
  const total = values.reduce((sum, [v]) => sum + v!, 0)
  return Math.abs(total * (unit?.percent ? 100 : 1) - 100) < 0.05
}

export function ring({ table, frame, area, write, share: percent }: ChartInput): CanvasElement[] {
  const amounts = table.values.map((row) => row[0]!)
  const total = amounts.reduce((sum, v) => sum + v, 0)
  const { portrait } = frame
  const parts = areParts(table)
  const across = Math.min(
    portrait ? 760 : area.height,
    portrait ? area.height * 0.52 : area.width * 0.42,
  )
  const x = area.x + (portrait ? (area.width - across) / 2 : 40)
  const chart = createChart({ type: 'doughnut', x, y: area.y, width: across, height: across })
  chart.name = 'Ring'
  chart.chart = {
    type: 'doughnut',
    categories: table.names,
    series: [
      {
        name: table.title ?? '',
        values: amounts,
        pointColors: amounts.map((_, i) => colourOf(i)),
      },
    ],
    legend: 'none',
  }
  const sweep = 1800
  const out: CanvasElement[] = [play(chart, step('chart-grow', 200, sweep))]
  if (!parts) {
    const size = Math.min(72, Math.floor((72 * across * 0.4) / widthOf(write(total), 72)))
    out.push(
      play(
        label(
          write(total),
          { x, y: area.y + across / 2 - size * 0.6, width: across, size },
          { fontWeight: 700, align: 'center', name: 'Total' },
        ),
        texts(200, sweep, (q) => write(total * q)),
      ),
    )
  }
  const n = table.names.length
  const from = portrait
    ? { x: area.x, y: area.y + across + 60, width: area.width }
    : { x: x + across + 110, y: area.y, width: area.x + area.width - x - across - 110 }
  const room = portrait ? area.y + area.height - from.y : across
  const pitch = Math.min(110, room / n)
  const top = from.y + (portrait ? 0 : (room - pitch * n) / 2)
  const size = Math.round(Math.min(44, pitch * 0.5))
  const shares = amounts.map((v) => percent(v / total))
  const share = widest(shares, size) + 48
  const values = parts
    ? 0
    : widest(
        amounts.map((v) => write(v)),
        size,
      ) + 20
  let before = 0
  amounts.forEach((v, i) => {
    const y = (pitch - size * 1.2) / 2
    const name = from.width - share - values - size * 1.5
    out.push(
      play(
        createGroup({
          x: from.x,
          y: top + pitch * i,
          width: from.width,
          height: pitch,
          name: table.names[i]!,
          children: [
            block({ x: 0, y: (pitch - size) / 2, width: size, height: size }, colourOf(i), {
              name: 'Key',
            }),
            label(
              fitted(table.names[i]!, size, name),
              { x: size * 1.5, y, width: name, size },
              { name: 'Name' },
            ),
            ...(values
              ? [
                  label(
                    write(v),
                    { x: from.width - share - values, y, width: values, size },
                    { align: 'right', color: LOOK.muted, name: 'Value' },
                  ),
                ]
              : []),
            label(
              shares[i]!,
              { x: from.width - share, y, width: share, size },
              { align: 'right', fontWeight: 700, name: 'Share' },
            ),
          ],
        }),
        // as the sweep comes to its part
        step('rise', 200 + ((sweep * before) / total) * 0.6, 500),
      ),
    )
    before += v
  })
  return out
}
