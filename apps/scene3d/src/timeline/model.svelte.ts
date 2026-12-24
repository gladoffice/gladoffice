// SPDX-License-Identifier: Apache-2.0
/**
 * The timeline's state (docs/spec/scene3d.md, Phase 2: animation › Timeline): the player,
 * the playhead, the zoom, the selected keys, Auto key and the described animation. Every
 * gesture becomes operations through `doc.apply`, one undo step each (a drag applies once,
 * on release). It knows the editor only through `TimelineHost`.
 */
import { Player, animationFrames, FRAME_RATES } from '@gladoffice/scene3d-core/anim'
import { letterKey } from '@gladoffice/ui/letter-key'
import type {
  AnimKey,
  AnimProperty,
  AnimTrack,
  AnimationInfo,
  ClipInfo,
  Ease,
  KeyValue,
  SceneChange,
  SceneDoc,
  SceneNode,
  SceneOp,
} from '@gladoffice/scene3d-core/doc'
import { timelineStrings, type TimelineStrings } from './strings.en'

/** what the timeline needs of the editor */
export interface TimelineHost {
  doc: SceneDoc
  /** the selected node ids */
  selection(): string[]
  /** after every pose, with the playhead's time */
  onTime?(time: number): void
  /** the scene was posed: the view should draw again */
  onPose?(): void
  /** drives the player while playing; `animationFrames` by default (tests pass their own) */
  frames?(player: Player): () => void
}

/** one key of one track */
export interface KeyRef {
  id: string
  property: AnimProperty
  time: number
}

export type Row =
  | { type: 'node'; id: string; name: string; tracks: AnimTrack[]; times: number[] }
  | { type: 'track'; id: string; name: string; track: AnimTrack }
  | { type: 'clip'; id: string | null; clip: ClipInfo }
  | { type: 'heading'; id: null; name: string }

export const ZOOM = { min: 10, max: 2000, step: 1.5 }
/** two keys closer than this are the same key (the core's own rule) */
const EPS = 1e-4
const TRANSFORM: AnimProperty[] = ['position', 'rotation', 'scale']

export const refOf = (k: KeyRef) => `${k.id}\u0000${k.property}\u0000${k.time}`
const same = (a: KeyRef, b: KeyRef) =>
  a.id === b.id && a.property === b.property && Math.abs(a.time - b.time) < EPS

interface Copied {
  id: string
  property: AnimProperty
  /** seconds after the first copied key */
  offset: number
  value: KeyValue
  ease: Ease
}

export class TimelineState {
  readonly doc: SceneDoc
  readonly player: Player
  info = $state.raw<AnimationInfo>({ duration: 5, fps: 30, clips: [], tracks: [] })
  /** the scene's nodes by id (name, kind), from `doc.describe()` */
  nodes = $state.raw<Map<string, SceneNode>>(new Map())
  /** node ids in outliner order */
  private order: string[] = []
  time = $state(0)
  playing = $state(false)
  loop = $state(true)
  /** pixels per second */
  zoom = $state(100)
  selected = $state.raw<KeyRef[]>([])
  autoKey = $state(false)
  expanded = $state.raw<Set<string>>(new Set())
  message = $state('')
  strings = $state.raw<TimelineStrings>(timelineStrings)
  lang = $state('en')

  private clipboard: Copied[] = []
  private chain: Promise<void> = Promise.resolve()
  private stopFrames: (() => void) | null = null
  private readonly stops: (() => void)[] = []

  constructor(private readonly host: TimelineHost) {
    this.doc = host.doc
    this.player = new Player(host.doc)
    this.stops.push(
      this.player.onTick((t) => {
        this.time = t
        if (this.playing && !this.player.isPlaying) this.halt()
        host.onTime?.(t)
        host.onPose?.()
      }),
      host.doc.onChange((change) => this.changed(change)),
    )
    this.refresh()
  }

  /* ---------- reading ---------- */

  get fps() {
    return this.info.fps
  }
  get duration() {
    return this.info.duration
  }
  get frame() {
    return Math.round(this.time * this.fps)
  }

  refresh() {
    this.info = this.doc.describeAnimation()
    const nodes = new Map<string, SceneNode>()
    const order: string[] = []
    const walk = (list: SceneNode[]) => {
      for (const node of list) {
        nodes.set(node.id, node)
        order.push(node.id)
        walk(node.children)
      }
    }
    walk(this.doc.describe())
    this.nodes = nodes
    this.order = order
    const kept = this.selected.filter((k) => this.keyOf(k))
    if (kept.length !== this.selected.length) this.selected = kept
  }

  private changed(change: SceneChange) {
    this.refresh()
    // keys moved or went: show the pose at the playhead again
    if (change.animation && !this.playing) this.player.seek(this.time)
  }

  /** the rows top to bottom: each animated node, its tracks when expanded, its clips */
  get rows(): Row[] {
    const byNode = new Map<string, AnimTrack[]>()
    for (const track of this.info.tracks) {
      const list = byNode.get(track.id) ?? []
      list.push(track)
      byNode.set(track.id, list)
    }
    const clipsOf = new Map<string, ClipInfo[]>()
    const loose: ClipInfo[] = []
    for (const clip of this.info.clips) {
      if (clip.scene) continue
      if (clip.model && this.nodes.has(clip.model)) {
        const list = clipsOf.get(clip.model) ?? []
        list.push(clip)
        clipsOf.set(clip.model, list)
      } else loose.push(clip)
    }
    const rows: Row[] = []
    for (const id of this.order) {
      const tracks = byNode.get(id) ?? []
      const clips = clipsOf.get(id) ?? []
      if (!tracks.length && !clips.length) continue
      const name = this.nameOf(id)
      const times = [...new Set(tracks.flatMap((t) => t.keys.map((k) => k.time)))].sort(
        (a, b) => a - b,
      )
      rows.push({ type: 'node', id, name, tracks, times })
      if (this.expanded.has(id))
        for (const track of tracks) rows.push({ type: 'track', id, name, track })
      for (const clip of clips) rows.push({ type: 'clip', id, clip })
    }
    if (loose.length) {
      rows.push({ type: 'heading', id: null, name: this.strings.tlOtherClips })
      for (const clip of loose) rows.push({ type: 'clip', id: null, clip })
    }
    return rows
  }

  nameOf(id: string): string {
    return this.nodes.get(id)?.name || id
  }

  propertyName(property: AnimProperty): string {
    if (property.startsWith('morph:'))
      return this.strings.tlMorph.replace('{name}', property.slice(6))
    return this.strings[`prop_${property}` as keyof TimelineStrings] ?? property
  }

  keyOf(ref: KeyRef): AnimKey | undefined {
    return this.info.tracks
      .find((t) => t.id === ref.id && t.property === ref.property)
      ?.keys.find((k) => Math.abs(k.time - ref.time) < EPS)
  }

  isSelected(ref: KeyRef): boolean {
    return this.selected.some((k) => same(k, ref))
  }

  /** the keys of a node at a time (its summary diamond) */
  keysAt(id: string, time: number): KeyRef[] {
    return this.info.tracks
      .filter((t) => t.id === id && t.keys.some((k) => Math.abs(k.time - time) < EPS))
      .map((t) => ({ id, property: t.property, time }))
  }

  /* ---------- selection ---------- */

  /** a click on keys: replaces the selection, or with `add` toggles them in it */
  selectKeys(refs: KeyRef[], add = false) {
    if (!add) {
      this.selected = refs
      return
    }
    const all = refs.every((r) => this.isSelected(r))
    this.selected = all
      ? this.selected.filter((k) => !refs.some((r) => same(k, r)))
      : [...this.selected, ...refs.filter((r) => !this.isSelected(r))]
  }

  toggleExpanded(id: string) {
    const next = new Set(this.expanded)
    if (!next.delete(id)) next.add(id)
    this.expanded = next
  }

  /* ---------- the playhead ---------- */

  /** a time on the frame grid, within the timeline */
  snap(time: number): number {
    const t = Math.round(time * this.fps) / this.fps
    return Math.min(Math.max(t, 0), this.duration)
  }

  seek(time: number) {
    this.player.seek(time)
  }

  /** `,` and `.`: one frame back or on */
  step(frames: number) {
    if (this.playing) this.pause()
    this.seek((this.frame + frames) / this.fps)
  }

  play() {
    if (this.playing) return
    this.player.loop = this.loop
    this.player.play()
    this.playing = true
    this.stopFrames = (this.host.frames ?? animationFrames)(this.player)
  }

  pause() {
    this.player.pause()
    this.halt()
  }

  togglePlay() {
    if (this.playing) this.pause()
    else this.play()
  }

  setLoop(loop: boolean) {
    this.loop = loop
    this.player.loop = loop
  }

  private halt() {
    this.playing = false
    this.stopFrames?.()
    this.stopFrames = null
  }

  /* ---------- zoom ---------- */

  setZoom(zoom: number) {
    this.zoom = Math.min(Math.max(zoom, ZOOM.min), ZOOM.max)
  }

  zoomBy(factor: number) {
    this.setZoom(this.zoom * factor)
  }

  /* ---------- editing ---------- */

  /** run `task` after every edit before it; an error shows in the timeline */
  private run(task: () => void | Promise<void>): Promise<void> {
    this.chain = this.chain.then(task).catch((error: unknown) => {
      this.message = error instanceof Error ? error.message : String(error)
    })
    return this.chain
  }

  /** every queued edit has run */
  idle(): Promise<void> {
    return this.chain
  }

  private edit(ops: SceneOp[], label: string): Promise<void> {
    if (!ops.length) return Promise.resolve()
    this.message = ''
    return this.run(() => this.doc.apply(ops, label))
  }

  /** what the editor passes to its own `apply` calls: the playhead while Auto key is on */
  applyOptions(): { autoKey?: number } {
    return this.autoKey ? { autoKey: this.time } : {}
  }

  /** `K`: a key of position, rotation and scale of each selected node at the playhead */
  setKey(): Promise<void> {
    const time = this.snap(this.time)
    const ops: SceneOp[] = this.host
      .selection()
      .filter((id) => this.nodes.has(id))
      .flatMap((id) =>
        TRANSFORM.filter((p) => this.doc.keyable(id).includes(p)).map((property): SceneOp => ({
          op: 'key',
          id,
          property,
          time,
        })),
      )
    return this.edit(ops, this.strings.tlOpKey)
  }

  deleteKeys(refs: KeyRef[] = this.selected): Promise<void> {
    const ops = refs.map((k): SceneOp => ({ op: 'unkey', ...k }))
    this.selected = this.selected.filter((k) => !refs.some((r) => same(k, r)))
    return this.edit(ops, this.strings.tlOpDeleteKeys)
  }

  /** where keys land when moved by `dt` seconds: on the frame grid, within the timeline */
  movedTime(time: number, dt: number): number {
    return this.snap(time + dt)
  }

  /**
   * A finished key drag: the selected keys move by `dt` seconds in one undo step, each
   * snapped to a frame. Keys further along the move go first so none lands on one that
   * has not moved yet.
   */
  moveKeys(dt: number, refs: KeyRef[] = this.selected): Promise<void> {
    const moves = refs
      .map((k) => ({ ...k, to: this.movedTime(k.time, dt) }))
      .filter((m) => Math.abs(m.to - m.time) >= EPS)
      .sort((a, b) => (dt > 0 ? b.time - a.time : a.time - b.time))
    if (!moves.length) return Promise.resolve()
    const ops = moves.map((m): SceneOp => ({
      op: 'retime',
      id: m.id,
      property: m.property,
      from: m.time,
      to: m.to,
    }))
    this.selected = refs.map((k) => ({ ...k, time: this.movedTime(k.time, dt) }))
    return this.edit(ops, this.strings.tlOpMoveKeys)
  }

  copyKeys(refs: KeyRef[] = this.selected) {
    const keys = refs.flatMap((r) => {
      const key = this.keyOf(r)
      return key ? [{ ref: r, key }] : []
    })
    if (!keys.length) return
    const first = Math.min(...keys.map((k) => k.ref.time))
    this.clipboard = keys.map(({ ref, key }) => ({
      id: ref.id,
      property: ref.property,
      offset: ref.time - first,
      value: structuredClone(key.value),
      ease: key.ease,
    }))
  }

  get canPaste(): boolean {
    return this.clipboard.length > 0
  }

  /** the copied keys again, the first at the playhead; keys past the end are left out */
  pasteKeys(): Promise<void> {
    const start = this.snap(this.time)
    const pasted: KeyRef[] = []
    const ops = this.clipboard.flatMap((c): SceneOp[] => {
      const time = start + c.offset
      if (time > this.duration + EPS || !this.nodes.has(c.id)) return []
      pasted.push({ id: c.id, property: c.property, time })
      return [{ op: 'key', id: c.id, property: c.property, time, value: c.value, ease: c.ease }]
    })
    if (ops.length) this.selected = pasted
    return this.edit(ops, this.strings.tlOpPasteKeys)
  }

  /** the ease to the next key (`visible` keys are always `step`) */
  setEase(ease: Ease, refs: KeyRef[] = this.selected): Promise<void> {
    const ops = refs.flatMap((r): SceneOp[] => {
      const key = this.keyOf(r)
      if (!key || r.property === 'visible' || key.ease === ease) return []
      return [{ op: 'key', ...r, value: key.value, ease }]
    })
    return this.edit(ops, this.strings.tlOpEase)
  }

  /** a model clip's play toggle, loop, speed or trim */
  setClip(
    clip: string,
    settings: Partial<Pick<ClipInfo, 'name' | 'start' | 'end' | 'loop' | 'speed' | 'playing'>>,
  ): Promise<void> {
    return this.edit([{ op: 'clip', clip, ...settings }], this.strings.tlOpClip)
  }

  /** the scene clip's length; the playhead stays within it */
  setDuration(seconds: number): Promise<void> {
    if (!Number.isFinite(seconds) || Math.abs(seconds - this.duration) < EPS)
      return Promise.resolve()
    return this.edit([{ op: 'duration', seconds }], this.strings.tlOpDuration).then(() => {
      if (this.time > this.duration) this.seek(this.duration)
    })
  }

  /** the frame rate changes the grid only: keys stay where they are */
  setFps(fps: number): Promise<void> {
    if (!(FRAME_RATES as readonly number[]).includes(fps) || fps === this.fps)
      return Promise.resolve()
    return this.edit([{ op: 'duration', fps }], this.strings.tlOpDuration)
  }

  /* ---------- keys ---------- */

  /**
   * The timeline's keys: Space, `K`, `,` and `.`; Delete and copy and paste of keys.
   * Returns whether it handled the event (the caller then stops it).
   */
  keydown(event: KeyboardEvent): boolean {
    const target = event.target as HTMLElement | null
    // a Select's trigger and its open list keep their keys
    if (target?.closest?.('input, select, textarea, [role="combobox"], [role="listbox"]'))
      return false
    const mod = event.ctrlKey || event.metaKey
    const key = event.key
    const letter = letterKey(event)
    let handled = true
    if (mod && letter === 'c' && this.selected.length) this.copyKeys()
    else if (mod && letter === 'v' && this.canPaste) void this.pasteKeys()
    else if (mod || event.altKey) handled = false
    else if (key === ' ') this.togglePlay()
    else if (letter === 'k') void this.setKey()
    else if (key === ',') this.step(-1)
    else if (key === '.') this.step(1)
    else if ((key === 'Delete' || key === 'Backspace') && this.selected.length)
      void this.deleteKeys()
    else handled = false
    if (handled) event.preventDefault()
    return handled
  }

  dispose() {
    this.halt()
    for (const stop of this.stops) stop()
    this.player.dispose()
  }
}
