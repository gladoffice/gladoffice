// SPDX-License-Identifier: Apache-2.0
/**
 * The motion checker (docs/spec/motion/checker.md): a video's motion quality measured on the
 * document, not on pixels: still stretches, the end hold, crossfades and the uniform slow
 * push fail; pacing, variety, camera, type, photos and the beat warn. Pure: the CLI's
 * `design check`, the template validator and the in-app `design_check` run it.
 */
import type { ArtboardDocument, CanvasElement, ImageElement } from '../types'
import type { MotionKeyframe } from '../animation/frame'
import type { Tempo } from './beats'
import {
  cameraMoves,
  frameChanges,
  isCrossfade,
  ownMovers,
  sceneCamera,
  seamKind,
  slowPush,
  type CameraMove,
} from './motion-camera'
import { cornerMove, filmOf, isCutout, onScreen, type Film, type FilmScene } from './motion-film'
import { BLURRED_TRANSITIONS, MOTION_LIMITS as L, type MotionFinding } from './motion-limits'
import { beatFindings, entering, stepFindings } from './motion-steps'
import { subjectChecks } from './motion-subject'
import { framingChecks } from './motion-frame'
import { jumpFindings } from './motion-jump'
import { playable } from './media-clip'
import { elementWindow } from './model'

export type { MotionFinding, MotionCheckId } from './motion-limits'
export { MOTION_CHECK_IDS, MOTION_LIMITS } from './motion-limits'

export interface MotionCheckOptions {
  /** a library piece's tempo, for a Music clip without its own (the beat grid) */
  tempo?: (piece: string) => Tempo | null | undefined
  /** a picture's size in source px, for screen px per source px */
  pictureSize?: (src: string) => { width: number; height: number } | undefined
  fps?: number
}

/** what the checker measured, for the calibration table and the CLI's detail */
export interface MotionMeasures {
  duration: number
  scenes: number
  /** the longest still stretch outside the end hold and marked breaths, ms, and where */
  still: { ms: number; scene?: number; at?: number }
  endHold: number
  seams: string[]
  transitionKinds: number
  hardCuts: number
  camera: string[][]
  cameraKinds: number
  textLed: number
  /** the Remotion study's measures (report only beyond their checks) */
  textStack: number
  actorShots: number
  turnShots: number
  /** the end hold's longest still stretch, ms (a change at a tenth of the still speeds) */
  endStill: number
  moves: {
    travel: number
    landing: number
    crossing: number
    curved: number
    turning: number
    spring: number
  }
  fails: number
  warnings: number
}

export interface MotionReport {
  findings: MotionFinding[]
  measures: MotionMeasures
}

const s1 = (ms: number) => `${(ms / 1000).toFixed(2)} s`

/** the breaths a scene's notes mark: lines `breath <from>-<to>` in ms on the scene's clock */
export function breaths(notes: string | undefined): [number, number][] {
  const out: [number, number][] = []
  for (const m of (notes ?? '').matchAll(/\bbreath\s+(\d+)\s*-\s*(\d+)/gi)) {
    const a = Number(m[1])
    const b = Number(m[2])
    if (b > a) out.push([a, b])
  }
  return out
}

/**
 * When the last arrival in a scene ends, ms on its clock: the end of its last step that
 * brings something in (an entrance, or keyframes from transparent; a move that goes on is
 * the hold's in-world action, not an arrival), or an element's time start; 0 when nothing
 * arrives.
 */
export function lastArrival(scene: FilmScene, diagonal: number): number {
  let last = 0
  for (const { s, at } of scene.runs) {
    if (
      s.win ||
      s.effect === 'time' ||
      s.kind === 'loop' ||
      s.kind === 'camera' ||
      s.kind === 'media'
    )
      continue
    if (!entering(s) || scene.cameras.has(s.id) || s.member || s.more) continue
    last = Math.max(last, at + s.duration * settles(s, diagonal))
  }
  for (const el of scene.elements.values()) {
    const start = el.el.time?.start
    if (start !== undefined && start < scene.length) last = Math.max(last, start)
  }
  return Math.min(last, scene.length)
}

/**
 * The share of an entrance's run after which it has arrived: from where on its keyframes
 * stay within 2 % of their last opacity and scale and 1 % of the frame's diagonal of their
 * last place (a slow drift after that is the hold's action), 1 without keyframes.
 */
export function settles(s: { kf?: MotionKeyframe[] }, diagonal: number): number {
  const kf = s.kf
  if (!kf || kf.length < 2) return 1
  const end = kf.at(-1)!
  const near = (f: MotionKeyframe) =>
    Math.abs((f.opacity ?? 1) - (end.opacity ?? 1)) < 0.02 &&
    Math.abs((f.scale ?? 1) - (end.scale ?? 1)) < 0.02 &&
    Math.hypot((f.x ?? 0) - (end.x ?? 0), (f.y ?? 0) - (end.y ?? 0)) < 0.01 * diagonal &&
    JSON.stringify(f.inset ?? null) === JSON.stringify(end.inset ?? null) &&
    Math.abs((f.blur ?? 0) - (end.blur ?? 0)) < 0.5
  let k = kf.length - 1
  while (k > 0 && near(kf[k - 1]!)) k--
  return kf[k]!.o
}

/** the clip shown to the scene's end that runs out first, and where (video/media-clip.ts, playable) */
function clipRoom(scene: FilmScene): { id: string; end: number } | undefined {
  let room: { id: string; end: number } | undefined
  for (const { el } of scene.elements.values()) {
    if (el.type !== 'media' || el.music || el.hidden) continue
    const { start, end } = elementWindow(el, scene.length)
    const stop = start + playable(el)
    if (end >= scene.length && Number.isFinite(stop) && (!room || stop < room.end))
      room = { id: el.id, end: Math.floor(stop) }
  }
  return room
}

/** Every motion finding of a video document, and the measures. */
export function motionCheck(
  doc: Pick<ArtboardDocument, 'width' | 'height' | 'pages'> &
    Partial<Pick<ArtboardDocument, 'id' | 'template' | 'motion' | 'audio' | 'captions'>>,
  opts: MotionCheckOptions = {},
): MotionReport {
  const film = filmOf(doc, opts.fps ?? L.fps)
  const findings: MotionFinding[] = []
  const add = (f: MotionFinding) => findings.push(f)
  const last = film.scenes.at(-1)

  // the end hold (fail) and the still stretches (fail, warn)
  const arrival = last ? lastArrival(last, Math.hypot(film.width, film.height)) : 0
  const endHold = last ? last.length - arrival : 0
  // a tenth of the film: a 6 s explainer cannot stand still for a third of it
  const holdMin = Math.min(L.endHoldCap, Math.max(L.endHoldFloor, L.endHoldShare * film.duration))
  if (last && endHold < holdMin) {
    const want = Math.ceil(arrival + holdMin)
    // a longer scene would freeze a clip that runs out: video_clip would then ask the opposite
    const room = clipRoom(last)
    add({
      check: 'end-hold',
      level: 'fail',
      scene: last.index,
      at: Math.round(arrival),
      time: Math.round(last.start + arrival),
      message: `the end holds ${s1(endHold)} after the last arrival (at least ${s1(holdMin)}: a tenth of the film, 1-2 s)`,
      fix:
        room && want > room.end
          ? `land its last element by ${Math.max(0, Math.floor(room.end - holdMin))} ms and end the scene with its clip (setSceneLength { page: ${last.index}, clip: "${room.id}" }): ${room.id} plays only until ${room.end} ms, so a longer scene freezes it; or loop the clip`
          : `lengthen the last scene to ${want} ms, or land its last element earlier`,
    })
  }
  const still = stillStretches(film, arrival)
  for (const s of still)
    if (s.ms > L.stillWarn)
      add({
        check: 'still',
        level: s.ms > L.stillFail ? 'fail' : 'warn',
        scene: s.scene.index,
        at: Math.round(s.at),
        time: Math.round(s.scene.start + s.at),
        message: `nothing changes on screen for ${s1(s.ms)} in scene ${s.scene.index} (${s1(s.at)}-${s1(s.at + s.ms)})`,
        fix: 'keep one in-world action moving (the camera, a subject, a counter, a clip), start the next element earlier, or shorten the scene; a deliberate pause before the payoff goes in the scene notes as breath <from>-<to>',
      })
  const longest = still.reduce((a, b) => (b.ms > a.ms ? b : a), { ms: 0 } as {
    ms: number
    scene?: FilmScene
    at?: number
  })

  // seams: crossfades (fail), kinds and hard cuts (warn)
  const seams = film.scenes.slice(1).map((_, k) => seamKind(film, k + 1))
  seams.forEach((kind, k) => {
    const scene = film.scenes[k + 1]!
    if (isCrossfade(kind))
      add({
        check: 'crossfade',
        level: 'fail',
        scene: scene.index,
        at: 0,
        time: Math.round(scene.start),
        message: `scene ${scene.index} cross-fades in (${kind})`,
        fix: 'cut on a move instead: a whip, a push through an object, a match cut or a wipe by a shape of the world',
      })
    else if (kind === 'random')
      add({
        check: 'crossfade',
        level: 'warn',
        scene: scene.index,
        at: 0,
        time: Math.round(scene.start),
        message: `scene ${scene.index} enters with a random transition, which may be a fade`,
        fix: 'name the transition',
      })
  })
  // grid-push between scenes with the same ground reads as the old page breaking up (warn)
  film.scenes.slice(1).forEach((scene, k) => {
    if (scene.transition?.effect !== 'grid-push') return
    const before = groundOf(film.scenes[k]!.page)
    if (!before || before !== groundOf(scene.page)) return
    add({
      check: 'same-ground-grid-push',
      level: 'warn',
      scene: scene.index,
      at: 0,
      time: Math.round(scene.start),
      message: `scene ${scene.index} enters with grid-push from a scene with the same ground (${before}): the columns read as the old page breaking up`,
      fix: 'give the two scenes different grounds, or pick another transition',
    })
  })
  // a declared hero film (one continuous shot or transformation, guide video-motion 1) is not
  // held to the shot, camera and transition variety of a film of cuts
  const hero = film.scenes.some((scene) => /^\s*hero\s*$/im.test(scene.page.notes ?? ''))
  const kinds = new Set(seams)
  const hardCuts = seams.filter((k) => k === 'cut').length
  if (seams.length >= 2 && !hero) {
    const want = Math.min(L.transitionKindsMin, seams.length)
    if (kinds.size < want || kinds.size > L.transitionKindsMax)
      add({
        check: 'transition-kinds',
        level: 'warn',
        message: `${kinds.size} kind(s) of transition across ${seams.length} seams (${[...kinds].join(', ')}); aim for ${want}-${L.transitionKindsMax}`,
        fix: 'give each cut a cause on screen: a whip, a push through, an object becoming the next world, a match cut',
      })
    if (hardCuts / seams.length > L.hardCutShare)
      add({
        check: 'hard-cuts',
        level: 'warn',
        message: `${hardCuts} of ${seams.length} seams are plain cuts with nothing moving across them`,
        fix: 'cut on a move: let the outgoing move run into the cut, or the incoming scene start in motion',
      })
  }

  // camera: the uniform slow push (fail), kinds and repeats (warn)
  const camera: string[][] = []
  const movesOf = new Map<FilmScene, CameraMove[]>()
  for (const scene of film.scenes) {
    const moves = cameraMoves(film, scene)
    movesOf.set(scene, moves)
    camera.push(sceneCamera(moves))
    const push = slowPush(film, scene, moves)
    if (push && !ownMovers(film, scene).length)
      add({
        check: 'slow-push',
        level: 'fail',
        scene: scene.index,
        at: Math.round(push.move.from),
        time: Math.round(scene.start + push.move.from),
        ids: push.ids.slice(0, 6),
        message: `scene ${scene.index}'s only move is a uniform slow ${push.move.kind} over ${s1(push.move.to - push.move.from)} of its ${s1(scene.length)}`,
        fix: 'give the shot a move with a reason: push to the detail, a lateral glide that reveals, a hold then a push on the beat, a dive into a shape; or make a subject act in it',
      })
  }
  const cameraKinds = new Set(camera.flat())
  for (const k of seams) if (k === 'whip-pan') cameraKinds.add('whip')
  if (film.scenes.length >= 2 && !hero) {
    const want = Math.min(L.cameraKindsMin, film.scenes.length)
    if (cameraKinds.size < want)
      add({
        check: 'camera-kinds',
        level: 'warn',
        message: `${cameraKinds.size} kind(s) of camera move (${[...cameraKinds].join(', ')}); aim for at least ${want}`,
        fix: 'mix holds, pushes, pulls, lateral glides, whips, dives and rack focus',
      })
  }
  for (let k = L.cameraRepeat - 1; k < (hero ? 0 : camera.length); k++) {
    const run = camera.slice(k - L.cameraRepeat + 1, k + 1).map((c) => c.join('+'))
    if (
      run[0] !== 'hold' &&
      run.every((c) => c === run[0]) &&
      (k + 1 === camera.length || camera[k + 1]!.join('+') !== run[0])
    )
      add({
        check: 'camera-repeat',
        level: 'warn',
        scene: film.scenes[k]!.index,
        message: `the same camera move (${run[0]}) on ${L.cameraRepeat} shots in a row, ending at scene ${film.scenes[k]!.index}`,
        fix: 'change direction, kind or speed between neighbouring shots',
      })
  }

  // shots: length (warn) and text-led share (warn)
  let textLed = 0
  for (const scene of film.scenes) {
    // a declared single-shot explainer builds one diagram over its whole length
    const explainer = /^\s*explainer\s*$/im.test(scene.page.notes ?? '')
    if (hero) continue
    if ((scene.length > L.shotLong && !explainer) || scene.length < L.shotShort)
      add({
        check: 'shot-length',
        level: 'warn',
        scene: scene.index,
        message: `scene ${scene.index} lasts ${s1(scene.length)} (${s1(L.shotShort)}-${s1(L.shotLong)})`,
        fix:
          scene.length > L.shotLong
            ? 'split it into shots of 1.5-4 s; a single-shot explainer (one diagram built up over its length) says so with the line explainer in the scene notes (setNotes)'
            : 'hold it longer or merge it',
      })
  }
  const led = film.scenes.slice(0, film.scenes.length > 1 ? -1 : undefined)
  for (const scene of led) if (isTextLed(film, scene)) textLed++
  if (led.length >= 2 && textLed / led.length > L.textLedShare)
    add({
      check: 'text-led',
      level: 'warn',
      message: `${textLed} of ${led.length} shots (the last left out) are carried by text alone`,
      fix: 'let an object, a picture or the world act in more shots; words ride on it',
    })

  for (const scene of film.scenes) {
    findings.push(
      ...readTimes(film, scene),
      ...movers(film, scene),
      ...pictureFindings(film, scene, opts),
      ...cutoutTravel(film, scene),
      ...jumpFindings(film, scene),
    )
  }
  findings.push(...stepFindings(film), ...beatFindings(film, doc, opts.tempo))
  const subject = subjectChecks(film, arrival)
  findings.push(...subject.findings)
  const diagonal = Math.hypot(film.width, film.height)
  findings.push(...framingChecks(film, (scene) => lastArrival(scene, diagonal), doc.captions))

  const fails = findings.filter((f) => f.level === 'fail').length
  return {
    findings: findings.sort(
      (a, b) => +(a.level !== 'fail') - +(b.level !== 'fail') || (a.time ?? -1) - (b.time ?? -1),
    ),
    measures: {
      duration: Math.round(film.duration),
      scenes: film.scenes.length,
      still: {
        ms: Math.round(longest.ms),
        ...(longest.scene ? { scene: longest.scene.index, at: Math.round(longest.at!) } : {}),
      },
      endHold: Math.round(endHold),
      seams,
      transitionKinds: kinds.size,
      hardCuts,
      camera,
      cameraKinds: cameraKinds.size,
      textLed,
      ...subject.measures,
      fails,
      warnings: findings.length - fails,
    },
  }
}

/**
 * The still stretches of the film: between two frames that change, ms the picture holds,
 * leaving out the last scene's tail from its last arrival (the end hold) and stretches
 * inside a marked breath of at most `breathMax`.
 */
/** a page's ground colour: its ground element's fill, else its background (lower case) */
function groundOf(page: FilmScene['page']): string | undefined {
  const ground = page.elements.find((e) => e.deco === 'ground')
  const fill = ground && 'fill' in ground ? ground.fill : undefined
  const colour = typeof fill === 'string' ? fill : ground ? undefined : page.background
  return typeof colour === 'string' ? colour.toLowerCase() : undefined
}

function stillStretches(film: Film, arrival: number) {
  const out: { scene: FilmScene; at: number; ms: number }[] = []
  const frame = 1000 / film.fps
  film.scenes.forEach((scene, i) => {
    const changes = frameChanges(film, scene)
    const marked = breaths(scene.page.notes).filter(([a, b]) => b - a <= L.breathMax)
    const end = i === film.scenes.length - 1
    const push = (from: number, to: number) => {
      const at = scene.frames[from]!.t
      const ms = (to - from) * frame
      if (ms <= frame) return
      if (end && at >= arrival - 1.5 * frame) return
      if (marked.some(([a, b]) => at >= a - frame && at + ms <= b + frame)) return
      out.push({ scene, at, ms })
    }
    let from = 0
    for (let k = 1; k < changes.length; k++)
      if (changes[k]) {
        push(from, k)
        from = k
      }
    push(from, changes.length)
  })
  return out
}

/** a scene whose only moving elements below the camera are text */
function isTextLed(film: Film, scene: FilmScene): boolean {
  const px = L.stillSpeed / film.fps
  const fade = L.stillFade / film.fps
  const ids = new Set<string>()
  for (const leaf of scene.leaves) {
    if (leaf.text || leaf.el.deco === 'ground' || leaf.el.deco === 'texture') continue
    for (const id of [...leaf.groups, leaf.id]) if (!scene.cameras.has(id)) ids.add(id)
  }
  if (scene.frames.some((f) => f.playing)) return false
  for (const id of ids)
    for (let k = 1; k < scene.frames.length; k++) {
      const a = scene.frames[k - 1]!.own.get(id)
      const b = scene.frames[k]!.own.get(id)
      if (!a || !b) continue
      if (
        cornerMove(a.corners, b.corners) >= px ||
        Math.abs(a.alpha - b.alpha) >= fade ||
        a.rest !== b.rest
      )
        return false
    }
  return true
}

/** each text's longest readable run (mostly opaque, on screen, sharp) against its words */
function readTimes(film: Film, scene: FilmScene): MotionFinding[] {
  const out: MotionFinding[] = []
  const frame = 1000 / film.fps
  scene.leaves.forEach((leaf, j) => {
    if (!leaf.text || !leaf.words) return
    const top = Math.max(0, ...scene.frames.map((f) => f.alpha[j]!))
    if (top < 0.6) return
    let best = 0
    let run = 0
    for (const f of scene.frames) {
      const ok =
        f.alpha[j]! >= 0.9 * top &&
        f.blur[j]! < 2 &&
        onScreen(f.corners, j * 8, film.width, film.height)
      run = ok ? run + 1 : 0
      best = Math.max(best, run)
    }
    const need = leaf.words === 1 ? L.readWord : L.readBase + L.readPerWord * leaf.words
    const ms = best * frame
    if (ms + frame < need)
      out.push({
        check: 'read-time',
        level: 'warn',
        scene: scene.index,
        ids: [leaf.id],
        message: `text ${leaf.id} (${leaf.words} word${leaf.words === 1 ? '' : 's'}) reads for ${s1(ms)}; it needs ${s1(need)}`,
        fix: `hold it ${Math.ceil(need - ms)} ms longer, or cut words`,
      })
  })
  return out
}

/** units (the elements below the camera) moving at once against those on screen */
function movers(film: Film, scene: FilmScene): MotionFinding[] {
  const px = L.stillSpeed / film.fps
  const fade = L.stillFade / film.fps
  const units = new Map<string, string[]>()
  scene.leaves.forEach((leaf) => {
    if (leaf.el.deco === 'ground' || leaf.el.deco === 'texture' || scene.cameras.has(leaf.id))
      return
    const ids = [...leaf.groups.filter((g) => !scene.cameras.has(g)), leaf.id]
    units.set(leaf.unit, [...new Set([...(units.get(leaf.unit) ?? []), ...ids])])
  })
  let worst = { share: 0, at: 0, ids: [] as string[] }
  let run = 0
  const need = Math.ceil(L.moversFor / (1000 / film.fps))
  for (let k = 1; k < scene.frames.length; k++) {
    const a = scene.frames[k - 1]!
    const b = scene.frames[k]!
    let shown = 0
    const moving: string[] = []
    for (const [unit, ids] of units) {
      const visible = scene.leaves.some(
        (l, j) =>
          l.unit === unit &&
          b.alpha[j]! > 0.05 &&
          onScreen(b.corners, j * 8, film.width, film.height),
      )
      if (!visible) continue
      shown++
      const moves = ids.some((id) => {
        const p = a.own.get(id)
        const q = b.own.get(id)
        return (
          !!p &&
          !!q &&
          (cornerMove(p.corners, q.corners) >= px ||
            Math.abs(p.alpha - q.alpha) >= fade ||
            p.rest !== q.rest)
        )
      })
      if (moves) moving.push(unit)
    }
    const share =
      shown >= L.moversVisible && moving.length >= L.moversMin ? moving.length / shown : 0
    run = share > L.moversShare ? run + 1 : 0
    if (run >= need && share > worst.share) worst = { share, at: b.t, ids: moving }
  }
  if (!worst.share) return []
  return [
    {
      check: 'movers',
      level: 'warn',
      scene: scene.index,
      at: Math.round(worst.at),
      time: Math.round(scene.start + worst.at),
      ids: worst.ids.slice(0, 8),
      message: `${worst.ids.length} elements move at once in scene ${scene.index} at ${s1(worst.at)} (${Math.round(worst.share * 100)} % of those on screen)`,
      fix: 'one hero move at a time: the next element starts when the previous is 30-50 % done',
    },
  ]
}

/** a picture's box covers the frame */
const fullFrame = (el: CanvasElement, film: Film) =>
  el.width >= 0.95 * film.width && el.height >= 0.95 * film.height

/** photo magnification (zoom past its fitted size, screen px per source px) and heavy fast moves */
function pictureFindings(film: Film, scene: FilmScene, opts: MotionCheckOptions): MotionFinding[] {
  const out: MotionFinding[] = []
  const area = film.width * film.height
  scene.leaves.forEach((leaf, j) => {
    if (!leaf.picture) return
    const el = leaf.el as ImageElement
    // a dive goes into a cut-out or a shape, not the photo (docs/spec/motion/checker.md)
    const cutout = el.type === 'image' && isCutout(el)
    const aspect = el.naturalAspect || el.width / el.height
    const drawn =
      Math.max(el.width, el.height * aspect) * (el.stretch ? 1 : Math.max(1, el.cropScale ?? 1))
    const fitted = fullFrame(el, film)
      ? Math.max(film.width, film.height * aspect)
      : Math.max(el.width, el.height * aspect)
    const size = el.type === 'image' && el.src ? opts.pictureSize?.(el.src) : undefined
    let zoom = { v: 0, at: 0 }
    let fast = { v: 0, at: 0 }
    for (let k = 0; k < scene.frames.length; k++) {
      const f = scene.frames[k]!
      if (f.alpha[j]! < 0.1 || !onScreen(f.corners, j * 8, film.width, film.height)) continue
      const c = f.corners
      const shown = Math.hypot(c[j * 8 + 2]! - c[j * 8]!, c[j * 8 + 3]! - c[j * 8 + 1]!)
      const z = ((shown / el.width) * drawn) / fitted
      if (z > zoom.v) zoom = { v: z, at: f.t }
      if (k < 2) continue
      // the box's own size on screen, not its corners off the frame
      const boxArea = shown * Math.hypot(c[j * 8 + 6]! - c[j * 8]!, c[j * 8 + 7]! - c[j * 8 + 1]!)
      if (boxArea < L.heavyArea * area) continue
      const p = scene.frames[k - 2]!
      const speed = (centreMove(p.corners, c, j * 8) * film.fps) / 2 / film.width
      const blurred =
        f.blur[j]! >= L.motionBlur ||
        (f.transition && BLURRED_TRANSITIONS.has(scene.transition?.effect ?? ''))
      if (!blurred && speed > fast.v) fast = { v: speed, at: f.t }
    }
    const where = (at: number) => ({
      scene: scene.index,
      at: Math.round(at),
      time: Math.round(scene.start + at),
      ids: [leaf.id],
    })
    if (!cutout && zoom.v > L.zoomMax + 0.005)
      out.push({
        check: 'magnification',
        level: 'warn',
        ...where(zoom.at),
        message: `picture ${leaf.id} is shown ${zoom.v.toFixed(2)}× its fitted size (at most ${L.zoomMax}×)`,
        fix: 'zoom less, or dive into a shape or a cut-out instead of the photo’s pixels',
      })
    if (!cutout && size?.width) {
      const px = (zoom.v * fitted) / size.width
      if (px > L.pixelMax)
        out.push({
          check: 'magnification',
          level: 'warn',
          ...where(zoom.at),
          message: `picture ${leaf.id} draws ${px.toFixed(2)} screen px per source px (${size.width} px wide; at most ${L.pixelMax})`,
          fix: 'zoom less or use a larger picture',
        })
    }
    if (fast.v > L.heavySpeed)
      out.push({
        check: 'heavy-fast',
        level: 'warn',
        ...where(fast.at),
        message: `the large picture ${leaf.id} moves ${fast.v.toFixed(2)} frame widths a second without motion blur`,
        fix: 'slow it down (heavy things move slowly), or blur it while it moves (keyframe blur, a whip-pan)',
      })
  })
  return out
}

const centreMove = (a: ArrayLike<number>, b: ArrayLike<number>, at: number) =>
  Math.hypot(
    (a[at]! + a[at + 4]! - b[at]! - b[at + 4]!) / 2,
    (a[at + 1]! + a[at + 5]! - b[at + 1]! - b[at + 5]!) / 2,
  )

/** two pictures cropped alike (the same aspect, crop zoom and pan) */
const sameCrop = (a: ImageElement, b: ImageElement) =>
  Math.abs((a.naturalAspect || 0) - (b.naturalAspect || 0)) < 0.01 &&
  Math.abs((a.cropScale ?? 1) - (b.cropScale ?? 1)) < 0.01 &&
  Math.abs((a.cropX ?? 0.5) - (b.cropX ?? 0.5)) < 0.01 &&
  Math.abs((a.cropY ?? 0.5) - (b.cropY ?? 0.5)) < 0.01

/** a drawing, not a photo: an SVG picture or one the editor generated */
const isDrawing = (el: CanvasElement) =>
  el.type === 'image' && (!!el.generated || /^data:image\/svg|\.svg(\?|$)/i.test(el.src ?? ''))

/** a point of a box (its corners at `at`) in that box's own frame, px of its box at rest */
function inFrame(c: ArrayLike<number>, at: number, w: number, h: number, px: number, py: number) {
  const ox = c[at]!
  const oy = c[at + 1]!
  // the box's axes on screen per px of the box
  const ax = (c[at + 2]! - ox) / w
  const ay = (c[at + 3]! - oy) / w
  const bx = (c[at + 6]! - ox) / h
  const by = (c[at + 7]! - oy) / h
  const det = ax * by - bx * ay
  if (!det) return undefined
  const dx = px - ox
  const dy = py - oy
  return { u: (dx * by - bx * dy) / det, v: (ax * dy - dx * ay) / det, scale: Math.hypot(ax, ay) }
}

/**
 * A cut-out travelling against the photo it stands on (docs/spec/motion/checker.md,
 * cutout-travel): its own plate (the same box and crop at rest) by more than 4 px, or the
 * photo behind it by more than 3 % of the diagonal, measured in the photo's own frame (the
 * camera and a group carrying both are not travel; scaling about its centre is breathing);
 * frames of its wipe or a dive through it (1.15× its own size against the photo) left out, and a
 * subject breaking out of a framed photo, or standing on a drawing or a flat ground, not
 * checked. A warning to look at, never a fail: photo cut-outs are allowed.
 */
function cutoutTravel(film: Film, scene: FilmScene): MotionFinding[] {
  const out: MotionFinding[] = []
  const pictures = scene.leaves
    .map((leaf, j) => ({ leaf, j }))
    .filter(({ leaf }) => leaf.picture && (leaf.el.type === 'image' || leaf.el.type === 'media'))
  const place = (e: CanvasElement, groups: string[]) => {
    let x = e.x
    let y = e.y
    for (const g of groups) {
      const p = scene.elements.get(g)!.el
      x += p.x
      y += p.y
    }
    return [x, y, e.width, e.height]
  }
  const reach = L.cutoutTravel * Math.hypot(film.width, film.height)
  for (const cut of pictures) {
    const el = cut.leaf.el
    if (!isCutout(el)) continue
    const mine = place(el, cut.leaf.groups)
    const ownPlate = pictures.find(
      (o) =>
        o !== cut &&
        !isCutout(o.leaf.el) &&
        o.leaf.el.type === 'image' &&
        sameCrop(o.leaf.el, el as ImageElement) &&
        place(o.leaf.el, o.leaf.groups).every((v, k) => Math.abs(v - mine[k]!) <= 2),
    )
    // a framed photo (not covering the frame) the subject breaks out of is a design gesture
    const framed =
      ownPlate &&
      !(
        ownPlate.leaf.el.width >= 0.95 * film.width && ownPlate.leaf.el.height >= 0.95 * film.height
      )
    if (framed) continue
    const own = ownPlate
    let plate = own
    let ref: { u: number; v: number; size: number } | undefined
    let worst = { v: 0, at: 0 }
    for (const f of scene.frames) {
      if (f.alpha[cut.j]! < 0.1) continue
      const c = f.corners
      const cx = (c[cut.j * 8]! + c[cut.j * 8 + 4]!) / 2
      const cy = (c[cut.j * 8 + 1]! + c[cut.j * 8 + 5]!) / 2
      // the photo behind it: the topmost picture drawn before it under its centre (a transplant)
      plate ??= [...pictures].reverse().find((o) => {
        // a photo: not a cut-out, not a drawing (SVG) on a graphic or illustrated ground
        if (o.j >= cut.j || isCutout(o.leaf.el) || f.alpha[o.j]! < 0.5 || isDrawing(o.leaf.el))
          return false
        const p = inFrame(c, o.j * 8, o.leaf.el.width, o.leaf.el.height, cx, cy)
        return !!p && p.u >= 0 && p.v >= 0 && p.u <= o.leaf.el.width && p.v <= o.leaf.el.height
      })
      if (!plate || f.alpha[plate.j]! < 0.1) continue
      const p = inFrame(c, plate.j * 8, plate.leaf.el.width, plate.leaf.el.height, cx, cy)
      if (!p) continue
      const size =
        Math.hypot(c[cut.j * 8 + 2]! - c[cut.j * 8]!, c[cut.j * 8 + 3]! - c[cut.j * 8 + 1]!) /
        p.scale
      // its wipe or a dive through it: grown past its own size against the photo (a zoom
      // about an off-centre subject shifts the box; breathing stays under this)
      if (size >= L.cutoutGrown * el.width) continue
      ref ??= { u: p.u, v: p.v, size }
      const travel = Math.hypot(p.u - ref.u, p.v - ref.v) * p.scale
      if (travel > worst.v) worst = { v: travel, at: f.t }
    }
    const limit = plate === own ? L.plateSlip : reach
    if (!plate || worst.v <= limit) continue
    out.push({
      check: 'cutout-travel',
      level: 'warn',
      scene: scene.index,
      at: Math.round(worst.at),
      time: Math.round(scene.start + worst.at),
      ids: [cut.leaf.id, plate.leaf.id],
      message:
        plate === own
          ? `cut-out ${cut.leaf.id} slides ${Math.round(worst.v)} px against its own plate ${plate.leaf.id}: look for the subject showing twice`
          : `cut-out ${cut.leaf.id} travels ${Math.round(worst.v)} px across the photo ${plate.leaf.id}: does the move read as a design gesture or as a fake physical event?`,
      fix: 'fake physics (a boat sailing with no wake, bob, shadow or blur, a duplicate showing, mismatched light) needs footage or a drawn subject; a design gesture (a depth layer, breathing, a wipe) can stay',
    })
  }
  return out
}
