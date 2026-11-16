// SPDX-License-Identifier: Apache-2.0
/**
 * Batch variety (docs/spec/motion/checker.md, Batch variety): no two video templates of a
 * batch share a shot sequence or a signature move. Each document's fingerprint (its shots
 * as tokens of length, camera, how they end and whether an actor moves, and its largest
 * move at its place) is compared with the others' and a reference's. Pure, on the checker's
 * film.
 */
import type { ArtboardDocument } from '../types'
import { cameraMoves, isCrossfade, seamKind, type CameraMove } from './motion-camera'
import { filmOf, type Film, type FilmScene } from './motion-film'
import { actorSteps } from './motion-subject'

type Doc = Pick<ArtboardDocument, 'width' | 'height' | 'pages'> &
  Partial<Pick<ArtboardDocument, 'id' | 'template' | 'motion'>>

interface Shot {
  /** ms */
  ms: number
  len: 'S' | 'M' | 'L'
  camera: string
  out: string
  actor: boolean
}

interface Signature {
  kind: string
  place: 'open' | 'middle' | 'end'
  /** how large against its own unit (a dive of 1.5×, a whip of 1.5 frame widths a second…) */
  size: number
}

interface Fingerprint {
  shots: Shot[]
  signature?: Signature
}

/** a pair closer than this shares a shot sequence */
const SEQUENCE_DISTANCE = 0.35
/** a cut closer than this to a scene's start or end is not a shot of its own, ms */
const MIN_SHOT = 400

/** a camera move's size against its kind's unit */
function moveSize(m: CameraMove, width: number): number {
  switch (m.kind) {
    case 'dive':
    case 'push':
    case 'pull':
      return Math.abs(Math.log(m.scale)) / Math.log(1.5)
    case 'whip':
      return m.speed / (1.5 * width)
    case 'lateral':
      return m.travel / (0.5 * width)
    case 'rack':
      return m.blur / 30
    case 'roll':
      return Math.abs(m.turn) / 20
    default:
      return 0
  }
}

/** where a scene cuts inside itself: a frame-filling element's time starts or ends, a dive or whip ends */
function innerCuts(
  film: Film,
  scene: FilmScene,
  moves: readonly CameraMove[],
): { at: number; out: string }[] {
  const cuts = new Map<number, string>()
  const big = 0.5 * film.width * film.height
  for (const { el } of scene.elements.values()) {
    if (el.hidden || el.width * el.height < big || !el.time) continue
    for (const at of [el.time.start, el.time.end])
      if (at !== undefined && at >= MIN_SHOT && at <= scene.length - MIN_SHOT)
        cuts.set(Math.round(at), 'cut')
  }
  for (const m of moves)
    if (
      (m.kind === 'dive' || m.kind === 'whip') &&
      m.to >= MIN_SHOT &&
      m.to <= scene.length - MIN_SHOT
    )
      cuts.set(Math.round(m.to), m.kind)
  return [...cuts].sort((a, b) => a[0] - b[0]).map(([at, out]) => ({ at, out }))
}

const lenOf = (ms: number): Shot['len'] => (ms < 1500 ? 'S' : ms <= 4000 ? 'M' : 'L')

/** A document's fingerprint: its shots and its signature move. */
export function fingerprint(doc: Doc, film: Film = filmOf(doc)): Fingerprint {
  const shots: Shot[] = []
  let signature: Signature | undefined
  const consider = (kind: string, size: number, time: number) => {
    if (size <= (signature?.size ?? 0)) return
    const share = film.duration ? time / film.duration : 0
    signature = { kind, size, place: share < 1 / 3 ? 'open' : share < 2 / 3 ? 'middle' : 'end' }
  }
  // an actor's move is the signature only when the camera and the transitions make none
  const actors: { kind: string; size: number; time: number }[] = []
  film.scenes.forEach((scene, i) => {
    const moves = cameraMoves(film, scene).filter((m) => m.kind)
    for (const m of moves)
      consider(`camera:${m.kind}`, moveSize(m, film.width), scene.start + m.from)
    if (scene.transition && i > 0 && !isCrossfade(scene.transition.effect))
      consider(`transition:${scene.transition.effect}`, 1, scene.start)
    for (const a of actorSteps(film, scene)) {
      const kind = a.path ? 'path' : a.travel / 0.3 >= a.turn / 20 ? 'travel' : 'turn'
      actors.push({
        kind: `actor:${kind}`,
        size: a.path ? 1 : Math.max(a.travel / 0.3, a.turn / 20),
        time: scene.start + a.at,
      })
    }
    const last = i === film.scenes.length - 1
    const seam = last ? 'end' : seamKind(film, i + 1)
    const ends = [...innerCuts(film, scene, moves), { at: scene.length, out: seam }]
    let from = 0
    for (const { at, out } of ends) {
      const overlap = (m: CameraMove) => Math.min(m.to, at) - Math.max(m.from, from)
      const camera =
        moves
          .filter((m) => overlap(m) >= Math.min(200, (at - from) / 2))
          .sort((a, b) => moveSize(b, film.width) - moveSize(a, film.width))[0]?.kind ?? 'hold'
      shots.push({
        ms: at - from,
        len: lenOf(at - from),
        camera,
        out,
        actor: actorSteps(film, scene, from, at).length > 0,
      })
      from = at
    }
  })
  if ((signature?.size ?? 0) < 0.5) for (const a of actors) consider(a.kind, a.size, a.time)
  return { shots, ...(signature ? { signature } : {}) }
}

/** a shot as its token */
export const token = (s: Shot) => `${s.len}/${s.camera}/${s.out}/${s.actor ? 'A' : '-'}`

/** the edit distance of two shot sequences (a token costs the share of fields that differ), over the longer */
function sequenceDistance(a: readonly Shot[], b: readonly Shot[]): number {
  const n = Math.max(a.length, b.length)
  if (!n) return 0
  const cost = (x: Shot, y: Shot) =>
    ((x.len !== y.len ? 1 : 0) +
      (x.camera !== y.camera ? 1 : 0) +
      (x.out !== y.out ? 1 : 0) +
      (x.actor !== y.actor ? 1 : 0)) /
    4
  let row = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++)
      next.push(Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + cost(a[i - 1]!, b[j - 1]!)))
    row = next
  }
  return row[b.length]! / n
}

interface VarietyPair {
  a: string
  b: string
  distance: number
  sameSequence: boolean
  sameSignature: boolean
}

interface VarietyFinding {
  ids: string[]
  message: string
}

/** Every pair of the batch (and each against the reference), and the warnings. */
export function batchVariety(
  items: readonly { id: string; doc: Doc }[],
  opts: { reference?: { id: string; doc: Doc } } = {},
) {
  const prints = new Map(items.map((it) => [it.id, fingerprint(it.doc)]))
  const reference = opts.reference && {
    id: opts.reference.id,
    print: fingerprint(opts.reference.doc),
  }
  const pairs: VarietyPair[] = []
  const compare = (a: string, fa: Fingerprint, b: string, fb: Fingerprint) => {
    const distance = Math.round(sequenceDistance(fa.shots, fb.shots) * 1000) / 1000
    pairs.push({
      a,
      b,
      distance,
      sameSequence: distance < SEQUENCE_DISTANCE,
      sameSignature:
        !!fa.signature &&
        fa.signature.kind === fb.signature?.kind &&
        fa.signature.place === fb.signature.place,
    })
  }
  const ids = [...prints.keys()]
  ids.forEach((a, i) => {
    for (const b of ids.slice(i + 1)) compare(a, prints.get(a)!, b, prints.get(b)!)
    if (reference) compare(a, prints.get(a)!, reference.id, reference.print)
  })
  const findings: VarietyFinding[] = []
  for (const p of pairs) {
    if (p.sameSequence)
      findings.push({
        ids: [p.a, p.b],
        message: `${p.a} and ${p.b} share a shot sequence (distance ${p.distance.toFixed(2)}, under ${SEQUENCE_DISTANCE})`,
      })
    if (p.sameSignature) {
      const s = prints.get(p.a)!.signature!
      findings.push({
        ids: [p.a, p.b],
        message: `${p.a} and ${p.b} share their signature move (${s.kind} in the ${s.place})`,
      })
    }
  }
  return {
    fingerprints: prints,
    ...(reference ? { reference: reference.print } : {}),
    pairs,
    findings,
  }
}
