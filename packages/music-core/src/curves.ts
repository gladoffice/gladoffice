// SPDX-License-Identifier: Apache-2.0
/**
 * A track's volume and pan over time (docs/spec/music/score-model.md, Curves): points on the
 * ticks of the bars, so they stay with their bar when bars are moved, copied or deleted.
 */
import { z } from 'zod'
import { PAN_CURVE, VOLUME_CURVE, type CurvePoint } from '@gladoffice/gladformat/curve'
import { secondsAt, type Arrangement } from './arrange'
import { TICKS_PER_QUARTER, type Bar, type MusicDoc } from './model'

export const CURVES = ['volume', 'pan'] as const
export type CurveName = (typeof CURVES)[number]
/** a track's points in one bar, `at` in ticks from the bar's start */
export type TrackCurves = Partial<Record<CurveName, CurvePoint[]>>

export const CURVE_RANGES = { volume: VOLUME_CURVE, pan: PAN_CURVE } as const
/** Points one track's curve keeps in a bar. */
export const MAX_BAR_POINTS = 256

const pointsSchema = (name: CurveName) =>
  z
    .array(
      z.strictObject({
        at: z.number().int().min(0),
        value: z.number().min(CURVE_RANGES[name].min).max(CURVE_RANGES[name].max),
      }),
    )
    .min(1)
    .max(MAX_BAR_POINTS)
    .optional()

/** The curves in a bar of the file, by track id. */
export const barCurvesSchema = z
  .record(z.string(), z.strictObject({ volume: pointsSchema('volume'), pan: pointsSchema('pan') }))
  .optional()

/** What a bar's curves cannot hold: an unknown track, or points out of order or past its end. */
export function curvesProblem(
  bar: Bar,
  ticks: number,
  known: (track: string) => boolean,
): { at: string; message: string } | null {
  for (const [track, curves] of Object.entries(bar.curves ?? {})) {
    if (!known(track)) return { at: track, message: `unknown track "${track}"` }
    for (const name of CURVES)
      if (curves[name]?.some((p, i, all) => p.at >= ticks || (i > 0 && p.at <= all[i - 1]!.at)))
        return {
          at: `${track}.${name}`,
          message: "a curve's points increase and lie inside the bar's ticks",
        }
  }
  return null
}

export const hasCurves = (doc: MusicDoc) =>
  doc.sections.some((s) => s.bars.some((b) => b.curves !== undefined))

/** Puts a track's points of one curve into a bar; none removes them, and what is then empty. */
export function setBarCurve(bar: Bar, track: string, name: CurveName, points: CurvePoint[]): void {
  const { [name]: _old, ...others } = bar.curves?.[track] ?? {}
  const own: TrackCurves = points.length ? { ...others, [name]: points } : others
  const { [track]: _own, ...tracks } = bar.curves ?? {}
  const all = Object.keys(own).length ? { ...tracks, [track]: own } : tracks
  if (Object.keys(all).length) bar.curves = all
  else delete bar.curves
}

/** Changes every curve of a bar. */
export function mapBarCurves(
  bar: Bar,
  change: (points: CurvePoint[], track: string, name: CurveName) => CurvePoint[],
): void {
  for (const [track, curves] of Object.entries(bar.curves ?? {}))
    for (const name of CURVES)
      if (curves[name]) setBarCurve(bar, track, name, change(curves[name], track, name))
}

/**
 * A track's curve as the piece plays it, places in samples: a bar played again plays its
 * points again. None: the track has no such curve.
 */
export function playedCurve(
  arrangement: Arrangement,
  track: string,
  name: CurveName,
  sr: number,
): CurvePoint[] {
  return arrangement.bars.flatMap((t) =>
    (t.section.bars[t.bar - 1]!.curves?.[track]?.[name] ?? []).map((p) => ({
      at: Math.round(secondsAt(arrangement, t.start + p.at / TICKS_PER_QUARTER) * sr),
      value: p.value,
    })),
  )
}

/** The bar string's curve marks: `volume[pad]=0:-6,96:0`, tick and value. */
export const writeCurves = (bar: Bar): string[] =>
  Object.entries(bar.curves ?? {}).flatMap(([track, curves]) =>
    CURVES.flatMap((name) =>
      curves[name]
        ? [`${name}[${track}]=${curves[name].map((p) => `${p.at}:${p.value}`).join(',')}`]
        : [],
    ),
  )

const CURVE_MARK = /^(volume|pan)\[([^\]]+)\]=(.*)$/

/** Reads a curve mark into a bar; false when the token is another mark. */
export function readCurve(token: string, bar: Bar | Pick<Bar, 'curves'>): boolean {
  const mark = CURVE_MARK.exec(token)
  if (!mark) return false
  // a number that is none is refused by the file's schema, with its place
  const points = mark[3]!.split(',').map((item) => {
    const [at, value] = item.split(':')
    return { at: at ? Number(at) : NaN, value: value ? Number(value) : NaN }
  })
  setBarCurve(bar as Bar, mark[2]!, mark[1] as CurveName, points)
  return true
}
