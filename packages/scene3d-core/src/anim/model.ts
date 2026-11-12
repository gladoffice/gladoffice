// SPDX-License-Identifier: Apache-2.0
/**
 * The animation of a scene document (docs/spec/scene3d.md, Phase 2: animation): the scene
 * clip's tracks (plain JSON, our keys), the clips models bring (three.js `AnimationClip`s,
 * kept as they are, their tracks bound to objects by uuid), the operations on both, and
 * what saving writes and opening reads. No DOM; the document owns one.
 */
import { AnimationClip, PropertyBinding, type Object3D } from 'three'
import { dataOf } from '../doc/nodes'
import {
  EASES,
  EPS,
  cleanValue,
  exportTracks,
  presentValue,
  propertyError,
  valueError,
} from './tracks'
import {
  ANIM_LIMITS,
  FRAME_RATES,
  type AnimKey,
  type AnimOp,
  type AnimProperty,
  type AnimTrack,
  type AnimationInfo,
  type ClipInfo,
  type Ease,
} from './types'

/** a clip a model brought, with its settings */
export interface ClipEntry {
  id: string
  /** its tracks name their objects by uuid */
  clip: AnimationClip
  model: string | null
  start: number
  end: number
  loop: boolean
  speed: number
  playing: boolean
}

interface SceneClip {
  name: string
  duration: number
  fps: number
}

/** one undoable change, already applied */
interface AnimChange {
  ids: string[]
  undo(): void
  redo(): void
}

/** what the animation needs of its document */
interface AnimHost {
  readonly root: Object3D
  node(id: string): Object3D | undefined
}

/** the scene's `extras.gladoffice` fields of animation */
export interface AnimExtras {
  sceneClip?: string
  duration?: number
  fps?: number
  tracks?: AnimTrack[]
  clips?: {
    name: string
    start: number
    end: number
    loop: boolean
    speed: number
    playing: boolean
  }[]
}

export const SCENE_CLIP = 'scene'
const DEFAULT_SCENE: SceneClip = { name: 'Scene', duration: 5, fps: 30 }

const fail = (reason: string): never => {
  throw new Error(reason)
}
const round = (n: number) => {
  const r = Math.round(n * 1e6) / 1e6
  return r === 0 ? 0 : r
}
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const copyKeys = (keys: AnimKey[]): AnimKey[] =>
  keys.map((k) => ({ ...k, value: Array.isArray(k.value) ? [...k.value] : k.value }) as AnimKey)

/** the uuid a track names (tracks of the document name their objects by uuid) */
const trackNode = (name: string) => PropertyBinding.parseTrackName(name).nodeName as string

/**
 * Renames each track of `clips` to name its object by uuid, as found in `root` by the name
 * the reader gave it; tracks whose object is not there are dropped. Needed before the
 * document renames nodes (the reader's unique names are not the file's).
 */
export function bindToUuids(clips: AnimationClip[], root: Object3D): AnimationClip[] {
  return clips.map((clip) => {
    const tracks = clip.tracks.flatMap((track) => {
      const name = trackNode(track.name) ?? ''
      const o = PropertyBinding.findNode(root, name) as Object3D | null | undefined
      if (!o || !track.name.startsWith(name)) return []
      track.name = o.uuid + track.name.slice(name.length)
      return [track]
    })
    const out = new AnimationClip(clip.name, clip.duration, tracks)
    out.userData = clip.userData
    return out
  })
}

/** `clip` with its tracks moved to the objects `map` gives for theirs */
export function retarget(clip: AnimationClip, map: Map<string, string>): AnimationClip {
  const tracks = clip.tracks.map((track) => {
    const copy = track.clone()
    const uuid = trackNode(track.name)
    const to = map.get(uuid)
    if (to) copy.name = to + track.name.slice(uuid.length)
    return copy
  })
  return new AnimationClip(clip.name, clip.duration, tracks)
}

/** every object under `root` by uuid */
const byUuid = (root: Object3D) => {
  const map = new Map<string, Object3D>()
  root.traverse((o) => map.set(o.uuid, o))
  return map
}

export class AnimationState {
  scene: SceneClip = { ...DEFAULT_SCENE }
  tracks: AnimTrack[] = []
  clips: ClipEntry[] = []

  constructor(private readonly host: AnimHost) {}

  // ----- reading

  track(id: string, property: AnimProperty): AnimTrack | undefined {
    return this.tracks.find((t) => t.id === id && t.property === property)
  }

  /** a model clip whose model is in the document (or that has no one model) */
  private present(entry: ClipEntry) {
    return entry.model === null || this.host.node(entry.model) !== undefined
  }

  describe(): AnimationInfo {
    const scene: ClipInfo = {
      id: SCENE_CLIP,
      name: this.scene.name,
      scene: true,
      model: null,
      duration: this.scene.duration,
      start: 0,
      end: this.scene.duration,
      loop: true,
      speed: 1,
      playing: true,
    }
    return {
      duration: this.scene.duration,
      fps: this.scene.fps,
      clips: [
        scene,
        ...this.clips
          .filter((c) => this.present(c))
          .map((c) => ({
            id: c.id,
            name: c.clip.name,
            scene: false,
            model: c.model,
            duration: round(c.clip.duration),
            start: c.start,
            end: c.end,
            loop: c.loop,
            speed: c.speed,
            playing: c.playing,
          })),
      ],
      tracks: this.tracks
        .filter((t) => this.host.node(t.id))
        .map((t) => ({ id: t.id, property: t.property, keys: copyKeys(t.keys) })),
    }
  }

  /** the ids of the clips of the model `id` */
  clipsOf(id: string): string[] {
    return this.clips.filter((c) => c.model === id).map((c) => c.id)
  }

  // ----- operations

  run(op: AnimOp): AnimChange {
    switch (op.op) {
      case 'key':
        return this.key(op)
      case 'unkey': {
        const { track, index } = this.keyAt(op.id, op.property, op.time, 'time')
        const keys = track.keys.filter((_, i) => i !== index)
        return this.putTrack(op.id, op.property, keys)
      }
      case 'retime': {
        const { track, index } = this.keyAt(op.id, op.property, op.from, 'from')
        const to = this.time(op.to, 'to')
        const moved = { ...track.keys[index]!, time: to }
        const keys = track.keys.filter((k, i) => i !== index && Math.abs(k.time - to) >= EPS)
        return this.putTrack(op.id, op.property, [...keys, moved])
      }
      case 'clip':
        return this.clipOp(op)
      case 'clipRemove': {
        if (op.clip === SCENE_CLIP)
          fail('the scene clip cannot be removed; remove its keys with unkey')
        const entry = this.entry(op.clip)
        const index = this.clips.indexOf(entry)
        return this.change(
          [],
          () => this.clips.splice(index, 1),
          () => this.clips.splice(index, 0, entry),
        )
      }
      case 'duration': {
        const next = { ...this.scene }
        if (op.seconds === undefined && op.fps === undefined) fail('give seconds, fps or both')
        if (op.seconds !== undefined) {
          if (
            !finite(op.seconds) ||
            op.seconds < ANIM_LIMITS.minDuration ||
            op.seconds > ANIM_LIMITS.maxDuration
          )
            fail(`seconds must be from ${ANIM_LIMITS.minDuration} to ${ANIM_LIMITS.maxDuration}`)
          next.duration = round(op.seconds)
        }
        if (op.fps !== undefined) {
          if (!FRAME_RATES.includes(op.fps as (typeof FRAME_RATES)[number]))
            fail(`fps must be one of ${FRAME_RATES.join(', ')}`)
          next.fps = op.fps
        }
        const before = { ...this.scene }
        return this.change(
          [],
          () => (this.scene = next),
          () => (this.scene = before),
        )
      }
      default:
        return fail(`unknown operation "${String((op as { op?: unknown }).op)}"`)
    }
  }

  private node(id: unknown): Object3D {
    if (typeof id !== 'string') fail('id must be a node id')
    return this.host.node(id as string) ?? fail(`no node "${String(id)}"`)
  }

  /** a key time on the scene clip: 0 to its duration */
  private time(t: unknown, field: string): number {
    if (!finite(t) || t < 0 || t > this.scene.duration + EPS)
      fail(`${field} must be a time from 0 to the scene clip's duration (${this.scene.duration} s)`)
    return round(Math.min(t as number, this.scene.duration))
  }

  private keyAt(id: string, property: AnimProperty, time: unknown, field: string) {
    this.node(id)
    if (!finite(time)) fail(`${field} must be a time in seconds`)
    const track = this.track(id, property) ?? fail(`"${id}" has no keys of ${String(property)}`)
    const index = track.keys.findIndex((k) => Math.abs(k.time - (time as number)) < EPS)
    if (index < 0)
      fail(
        `"${id}" has no key of ${property} at ${String(time)} s (its keys are at ${track.keys.map((k) => k.time).join(', ')} s)`,
      )
    return { track, index }
  }

  private key(op: Extract<AnimOp, { op: 'key' }>): AnimChange {
    const o = this.node(op.id)
    const perror = propertyError(o, op.property)
    if (perror) fail(perror)
    const time = this.time(op.time, 'time')
    const value = op.value === undefined ? presentValue(o, op.property) : op.value
    const verror = valueError(op.property, value)
    if (verror) fail(verror)
    if (op.ease !== undefined && !EASES.includes(op.ease))
      fail(`ease must be one of ${EASES.join(', ')}`)
    const keys = this.track(op.id, op.property)?.keys ?? []
    const same = keys.find((k) => Math.abs(k.time - time) < EPS)
    const ease: Ease = op.property === 'visible' ? 'step' : (op.ease ?? same?.ease ?? 'linear')
    const next = keys.filter((k) => k !== same)
    if (next.length >= ANIM_LIMITS.keysPerTrack)
      fail(`a track has at most ${ANIM_LIMITS.keysPerTrack.toLocaleString('en')} keys`)
    return this.putTrack(op.id, op.property, [...next, { time, value: cleanValue(value), ease }])
  }

  /** the track of `id` and `property` set to `keys` (sorted; none removes the track) */
  private putTrack(id: string, property: AnimProperty, keys: AnimKey[]): AnimChange {
    const old = this.track(id, property)
    const index = old ? this.tracks.indexOf(old) : this.tracks.length
    const sorted = [...keys].sort((a, b) => a.time - b.time)
    const made: AnimTrack | undefined = sorted.length ? { id, property, keys: sorted } : undefined
    const put = (from: AnimTrack | undefined, to: AnimTrack | undefined) => {
      const i = from ? this.tracks.indexOf(from) : -1
      if (i >= 0) this.tracks.splice(i, 1)
      if (to) this.tracks.splice(Math.min(index, this.tracks.length), 0, to)
    }
    return this.change(
      [id],
      () => put(old, made),
      () => put(made, old),
    )
  }

  private change(ids: string[], redo: () => void, undo: () => void): AnimChange {
    redo()
    return { ids, redo, undo }
  }

  private entry(id: unknown): ClipEntry {
    if (typeof id !== 'string') fail('clip must be a clip id')
    return (
      this.clips.find((c) => c.id === id && this.present(c)) ??
      fail(
        `no clip "${String(id)}" (the clips are ${[SCENE_CLIP, ...this.clips.filter((c) => this.present(c)).map((c) => c.id)].join(', ')})`,
      )
    )
  }

  private nameTaken(name: string, except?: ClipEntry | 'scene') {
    if (except !== 'scene' && this.scene.name === name) return true
    return this.clips.some((c) => c !== except && c.clip.name === name)
  }

  private clipOp(op: Extract<AnimOp, { op: 'clip' }>): AnimChange {
    const scene = op.clip === SCENE_CLIP
    const entry = scene ? undefined : this.entry(op.clip)
    if (op.name !== undefined) {
      if (typeof op.name !== 'string' || !op.name.trim() || op.name.length > 200)
        fail('name must be text of 1 to 200 characters')
      if (this.nameTaken(op.name, entry ?? 'scene')) fail(`another clip is named "${op.name}"`)
    }
    if (scene) {
      for (const key of ['start', 'end', 'loop', 'speed', 'playing'] as const)
        if (op[key] !== undefined)
          fail(`the scene clip has no ${key} (its length is the duration operation)`)
      const before = this.scene.name
      const name = op.name ?? before
      return this.change(
        [],
        () => (this.scene.name = name),
        () => (this.scene.name = before),
      )
    }
    const e = entry!
    const length = e.clip.duration
    const next = { start: e.start, end: e.end, loop: e.loop, speed: e.speed, playing: e.playing }
    for (const key of ['start', 'end'] as const)
      if (op[key] !== undefined) {
        if (!finite(op[key]) || op[key] < 0 || op[key] > length + EPS)
          fail(`${key} must be a time from 0 to the clip's length (${round(length)} s)`)
        next[key] = round(Math.min(op[key], length))
      }
    if (next.end - next.start < EPS) fail('end must be after start')
    for (const key of ['loop', 'playing'] as const)
      if (op[key] !== undefined) {
        if (typeof op[key] !== 'boolean') fail(`${key} must be true or false`)
        next[key] = op[key]
      }
    if (op.speed !== undefined) {
      if (!finite(op.speed) || op.speed < ANIM_LIMITS.minSpeed || op.speed > ANIM_LIMITS.maxSpeed)
        fail(`speed must be from ${ANIM_LIMITS.minSpeed} to ${ANIM_LIMITS.maxSpeed}`)
      next.speed = op.speed
    }
    const before = { start: e.start, end: e.end, loop: e.loop, speed: e.speed, playing: e.playing }
    const name = op.name ?? e.clip.name
    const oldName = e.clip.name
    return this.change(
      [],
      () => {
        Object.assign(e, next)
        e.clip.name = name
      },
      () => {
        Object.assign(e, before)
        e.clip.name = oldName
      },
    )
  }

  // ----- model clips

  private mintClipId(taken: Set<string>) {
    let n = this.clips.length + 1
    while (taken.has(`c${n}`)) n++
    taken.add(`c${n}`)
    return `c${n}`
  }

  private uniqueName(name: string, taken: Set<string>) {
    let out = name.trim() || 'Clip'
    for (let n = 2; taken.has(out); n++) out = `${name.trim() || 'Clip'} ${n}`
    taken.add(out)
    return out
  }

  /** entries for `clips` of `model` (the first plays), not yet in the document */
  entries(clips: AnimationClip[], model: string | null): ClipEntry[] {
    const ids = new Set(this.clips.map((c) => c.id))
    const names = new Set([this.scene.name, ...this.clips.map((c) => c.clip.name)])
    return clips
      .filter((clip) => clip.tracks.length)
      .map((clip, i) => {
        clip.name = this.uniqueName(clip.name, names)
        return {
          id: this.mintClipId(ids),
          clip,
          model,
          start: 0,
          end: round(clip.duration),
          loop: true,
          speed: 1,
          playing: i === 0,
        }
      })
  }

  /** adds `entries` (from `entries()`) as one change */
  addEntries(entries: ClipEntry[]): AnimChange {
    return this.change(
      [],
      () => this.clips.push(...entries),
      () => {
        this.clips = this.clips.filter((c) => !entries.includes(c))
      },
    )
  }

  /** copies of the clips of the nodes `ids` maps (old id to new id), objects by `uuids` */
  copiesFor(ids: Map<string, string>, uuids: Map<string, string>): ClipEntry[] {
    const source = this.clips.filter((c) => c.model !== null && ids.has(c.model))
    const out = this.entries(
      source.map((c) => retarget(c.clip, uuids)),
      null,
    )
    out.forEach((entry, i) => {
      const from = source[i]!
      Object.assign(entry, {
        model: ids.get(from.model!)!,
        start: from.start,
        end: from.end,
        loop: from.loop,
        speed: from.speed,
        playing: from.playing,
      })
    })
    return out
  }

  /** the node id every track of `clip` is under, or null */
  private ownerOf(clip: AnimationClip, objects: Map<string, Object3D>): string | null {
    const owners = new Set<string>()
    for (const track of clip.tracks) {
      let o: Object3D | null | undefined = objects.get(trackNode(track.name))
      while (o && !dataOf(o)) o = o.parent
      owners.add(o ? dataOf(o)!.id : '')
    }
    return owners.size === 1 && !owners.has('') ? [...owners][0]! : null
  }

  // ----- the file

  /** the clips to write (model clips, then the scene clip) and the scene's extras */
  toFile(): { animations: AnimationClip[]; extras: AnimExtras } {
    const objects = byUuid(this.host.root)
    const animations: AnimationClip[] = []
    const clips: NonNullable<AnimExtras['clips']> = []
    for (const entry of this.clips) {
      if (!this.present(entry)) continue
      const tracks = entry.clip.tracks.filter((t) => objects.has(trackNode(t.name)))
      if (!tracks.length) continue
      animations.push(new AnimationClip(entry.clip.name, entry.clip.duration, tracks))
      const { start, end, loop, speed, playing } = entry
      clips.push({ name: entry.clip.name, start, end, loop, speed, playing })
    }
    const tracks = this.tracks.filter((t) => this.host.node(t.id))
    const written = tracks.flatMap((t) => exportTracks(t, this.host.node(t.id)!))
    if (written.length) animations.push(new AnimationClip(this.scene.name, -1, written))
    const plain =
      !tracks.length &&
      !clips.length &&
      this.scene.duration === DEFAULT_SCENE.duration &&
      this.scene.fps === DEFAULT_SCENE.fps &&
      this.scene.name === DEFAULT_SCENE.name
    const extras: AnimExtras = plain
      ? {}
      : {
          sceneClip: this.scene.name,
          duration: this.scene.duration,
          fps: this.scene.fps,
          tracks: tracks.map((t) => ({ id: t.id, property: t.property, keys: copyKeys(t.keys) })),
          clips,
        }
    return { animations, extras }
  }

  /** reads a file's animation (after its nodes are in the document); no undo step */
  open(animations: AnimationClip[], extras: AnimExtras | undefined) {
    const x = extras && typeof extras === 'object' ? extras : {}
    if (typeof x.sceneClip === 'string' && x.sceneClip.trim()) this.scene.name = x.sceneClip
    if (
      finite(x.duration) &&
      x.duration >= ANIM_LIMITS.minDuration &&
      x.duration <= ANIM_LIMITS.maxDuration
    )
      this.scene.duration = x.duration
    if (FRAME_RATES.includes(x.fps as (typeof FRAME_RATES)[number])) this.scene.fps = x.fps!
    const ours = typeof x.sceneClip === 'string' && Array.isArray(x.tracks)
    let rest = animations
    if (ours) {
      const i = animations.findIndex((a) => a.name === x.sceneClip)
      if (i >= 0) rest = animations.filter((_, j) => j !== i)
      for (const t of x.tracks!) this.openTrack(t)
    }
    const objects = byUuid(this.host.root)
    const settings = Array.isArray(x.clips) ? x.clips : []
    // as when a model is added, only a model's first clip plays unless the file says
    const owners = new Set<string | null>()
    rest.forEach((clip, i) => {
      const owner = this.ownerOf(clip, objects)
      const [entry] = this.entries([clip], owner)
      if (!entry) return
      entry.playing = !owners.has(owner)
      owners.add(owner)
      const s =
        settings[i]?.name === clip.name ? settings[i] : settings.find((c) => c?.name === clip.name)
      if (s && typeof s === 'object') {
        const length = clip.duration
        if (finite(s.start) && s.start >= 0 && s.start < length) entry.start = s.start
        if (finite(s.end) && s.end > entry.start && s.end <= length + EPS) entry.end = s.end
        if (typeof s.loop === 'boolean') entry.loop = s.loop
        if (finite(s.speed) && s.speed >= ANIM_LIMITS.minSpeed && s.speed <= ANIM_LIMITS.maxSpeed)
          entry.speed = s.speed
        if (typeof s.playing === 'boolean') entry.playing = s.playing
      }
      this.clips.push(entry)
    })
  }

  /** one track of a file's extras, kept when it is well formed */
  private openTrack(t: unknown) {
    const track = t as Partial<AnimTrack> | null
    if (!track || typeof track.id !== 'string' || !Array.isArray(track.keys)) return
    const o = this.host.node(track.id)
    if (!o || propertyError(o, track.property) || this.track(track.id, track.property!)) return
    const property = track.property!
    const keys: AnimKey[] = []
    for (const k of track.keys as Partial<AnimKey>[]) {
      if (!k || !finite(k.time) || k.time < 0 || valueError(property, k.value)) continue
      if (keys.some((other) => Math.abs(other.time - k.time!) < EPS)) continue
      const ease = property === 'visible' ? 'step' : EASES.includes(k.ease!) ? k.ease! : 'linear'
      keys.push({ time: k.time, value: cleanValue(k.value!), ease })
    }
    if (keys.length)
      this.tracks.push({ id: track.id, property, keys: keys.sort((a, b) => a.time - b.time) })
  }
}
