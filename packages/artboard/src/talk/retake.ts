// SPDX-License-Identifier: Apache-2.0
// A slide of a recorded talk recorded again (docs/spec/editors/design-slide-tools.md, Record a
// talk): the new take replaces the slide's first time on show, what follows moves with it.
import type { TalkClip, TalkRecording } from '../types-show'
import { SCENE_MIN } from '../video/model'
import { CLIP_LEAST } from './takes'

const endOf = ({ slides, duration }: TalkRecording, k: number) => slides[k + 1]?.at ?? duration

/** the first time `page` was on show long enough to be a scene; -1: it never was */
export const shownAt = (talk: TalkRecording, page: string): number =>
  talk.slides.findIndex((s, k) => s.page === page && endOf(talk, k) - s.at >= SCENE_MIN)

/** `talk` with slide `k` of it as `take` recorded it, a talk of that slide alone */
export function withRetake(talk: TalkRecording, k: number, take: TalkRecording): TalkRecording {
  const start = talk.slides[k]!.at
  const end = endOf(talk, k)
  const by = take.duration - (end - start)

  /** what of `from` to `to` is before the slide and after it, moved */
  const around = (from: number, to: number): [number, number][] => [
    ...(from < start ? [[from, Math.min(to, start)] as [number, number]] : []),
    ...(to > end ? [[Math.max(from, end) + by, to + by] as [number, number]] : []),
  ]
  const clips = (old: TalkClip[] = [], made: TalkClip[] = []): TalkClip[] => [
    ...old
      // one just begun as the slide came holds what is replaced
      .filter((c) => start - c.at >= CLIP_LEAST)
      .map((c) => ({ ...c, duration: Math.min(c.duration, start - c.at) })),
    ...made.map((c) => ({ ...c, at: c.at + start })),
    // one that began in the slide goes with it, though it ends a moment after
    ...old.filter((c) => c.at >= end).map((c) => ({ ...c, at: c.at + by })),
  ]
  const slide = (s: TalkRecording['slides'][number], d: number) => ({
    ...s,
    at: s.at + d,
    ...(s.clicks ? { clicks: s.clicks.map((at) => at + d) } : {}),
    ...(s.on ? { on: s.on.map((o) => ({ ...o, at: o.at + d })) } : {}),
  })

  const voice = clips(talk.voice, take.voice)
  const picture = clips(talk.camera?.clips, take.camera?.clips)
  const screens = [
    ...(talk.screens ?? []).flatMap((s) =>
      around(s.at, s.end).map(([at, to]) => ({ ...s, at, end: to })),
    ),
    ...(take.screens ?? []).map((s) => ({ ...s, at: s.at + start, end: s.end + start })),
  ].sort((a, b) => a.at - b.at)
  const ink = [
    ...(talk.ink ?? [])
      .filter((s) => s.at < start || s.at >= end)
      .map((s) => {
        const d = s.at < start ? 0 : by
        // the new take began without ink: what the old one erased is gone from its start
        const gone =
          s.gone === undefined || s.gone < start ? s.gone : s.gone >= end ? s.gone + by : start
        return { ...s, at: s.at + d, end: s.end + d, ...(gone === undefined ? {} : { gone }) }
      }),
    ...(take.ink ?? []).map((s) => ({
      ...s,
      at: s.at + start,
      end: s.end + start,
      ...(s.gone === undefined ? {} : { gone: s.gone + start }),
    })),
  ]
  const moved = (trail: [number, number, number][], d: number) =>
    trail.map(([at, x, y]): [number, number, number] => [at + d, x, y])
  const laser = [
    ...(talk.laser ?? []).flatMap((trail) => [
      trail.filter(([at]) => at < start),
      moved(
        trail.filter(([at]) => at >= end),
        by,
      ),
    ]),
    ...(take.laser ?? []).map((trail) => moved(trail, start)),
  ].filter((trail) => trail.length)
  return {
    duration: talk.duration + by,
    slides: [
      ...talk.slides.slice(0, k),
      ...take.slides.map((s) => slide(s, start)),
      ...talk.slides.slice(k + 1).map((s) => slide(s, by)),
    ],
    ...(voice.length ? { voice } : {}),
    ...(picture.length ? { camera: { ...take.camera, ...talk.camera, clips: picture } } : {}),
    ...(screens.length ? { screens } : {}),
    ...(ink.length ? { ink } : {}),
    ...(laser.length ? { laser } : {}),
  }
}
