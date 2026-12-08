// SPDX-License-Identifier: Apache-2.0
// The animation's state in the editor (docs/spec/image-editor.md, Animation): the canvas view
// of the current frame, the frame strip's selection, playback and onion skin. Loaded when
// the picture is an animation or the Animation button is first pressed (Budgets); made once
// per editor (`EditorState.loadAnimation`).
import type { Component } from 'svelte'
import { nextPaint } from '@gladoffice/platform/yield-to-main'
import { draw, recomposite } from '../editor/canvas'
import { enqueueLayer } from '../editor/command-queue.svelte'
import { selectLayer } from '../editor/commands'
import type { EditorState } from '../editor/state.svelte'
import type { Layer } from '../pixels'
import FrameStrip from './FrameStrip.svelte'
import * as model from './frames'
import { drawOnion } from './onion'
import { compose, run, type Shot } from './playback'

/** the preview speeds (editor-only, never saved) */
export const SPEEDS = [0.5, 1, 2] as const
/** above this many pixels in all, Play shows busy and lets a frame paint before composing */
const LONG = 4_000_000

export class Animator {
  readonly ed: EditorState
  readonly Strip = FrameStrip as unknown as Component<{ ed: EditorState; anim: Animator }>
  playing = $state(false)
  /** the frame being shown while playing */
  shown = $state.raw<Layer | null>(null)
  speed = $state(1)
  onionOn = $state(false)
  /** the strip's selection beyond the active frame (Ctrl/⌘- and Shift-click), by layer */
  picked = $state.raw<ReadonlySet<Layer>>(new Set())
  /** the frame shown last: the canvas keeps it while the active layer is a shared one */
  private last: Layer | undefined
  /** the frame the composite was last drawn with (set by the view) */
  private drawn: Layer | undefined
  private stopRun: (() => void) | null = null
  private readonly onionCache = new WeakMap<
    Layer,
    { version: number; picture: HTMLCanvasElement }
  >()

  /** the frames in play order, with the fields the strip shows (the layers are plain objects) */
  frames = $derived.by(() => {
    void this.ed.version
    const { layers } = this.ed.doc
    return model.framesOf(layers).map((layer) => ({
      layer,
      index: layers.indexOf(layer),
      delay: model.delayOf(layer),
      visible: layer.visible,
    }))
  })
  /** how many times it plays: 0 forever, 1 once */
  loop = $derived.by(() => {
    void this.ed.version
    return model.framesGroup(this.ed.doc.layers)?.anim?.loop ?? 0
  })
  /** the current frame: the one the active layer is (or is in), else the one shown last */
  current = $derived.by(() => {
    void this.ed.version
    return this.currentFrame()
  })
  /** the strip's selection: the current frame and the frames picked with it */
  selected = $derived.by(() => {
    const current = this.current
    const picked = this.frames.filter((f) => this.picked.has(f.layer)).map((f) => f.layer)
    return current && !picked.includes(current) ? [current, ...picked] : picked
  })

  constructor(ed: EditorState, opened: boolean) {
    this.ed = ed
    // the canvas shows the shared layers and the current frame only
    ed.doc.view = (layers) => {
      if (!model.isAnimation(layers)) return layers as Layer[]
      this.drawn = this.currentFrame()
      return model.frameView(layers, this.drawn)
    }
    recomposite(ed)
    if (opened && !globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      // opened behind its tab, it composes nothing until the tab comes to the front
      // (docs/spec/shell.md, Background tabs rest)
      const front = ed.host.front
      const shown =
        front && !front.front
          ? new Promise<void>((go) => {
              const unwatch = front.watch((now) => now && (unwatch(), go()))
            })
          : Promise.resolve()
      void shown.then(nextPaint).then(() => {
        const behind = front?.front === false
        if (!behind && model.isAnimation(ed.doc.layers) && !this.playing) void this.play()
      })
    }
  }

  private currentFrame(): Layer | undefined {
    const { layers, active } = this.ed.doc
    const frames = model.framesOf(layers)
    const own = model.frameOfLayer(layers, layers[active])
    if (own) this.last = own
    else if (!this.last || !frames.includes(this.last)) this.last = frames[0]
    return this.last
  }

  /** after the active layer changed (the Layers panel, the strip): the canvas follows the current frame */
  follow(): void {
    const now = this.currentFrame()
    if (now !== this.drawn) recomposite(this.ed)
    this.picked = new Set(
      [...this.picked].filter((l) => l !== now && this.ed.doc.layers.includes(l)),
    )
  }

  // ---- the strip's actions ----
  /** Make animation (the Animation button on a picture that is not one yet) */
  make(): void {
    this.stop()
    model.makeAnimation(this.ed.doc)
    this.ed.framesClosed = false
  }

  /** a click on a frame: selects it and its layer; with Ctrl/⌘ or Shift it joins the selection */
  pick(frame: Layer, add: boolean): void {
    this.stop()
    if (add) {
      if (frame === this.current) return
      const next = new Set(this.picked)
      if (next.has(frame)) next.delete(frame)
      else next.add(frame)
      this.picked = next
      return
    }
    this.picked = new Set()
    const index = this.ed.doc.layers.indexOf(frame)
    if (index >= 0) selectLayer(this.ed, index)
    this.follow()
  }

  setDelay(frames: readonly Layer[], ms: number): void {
    void this.ed.enqueue(() => model.setFrameDelay(this.ed.doc, frames, ms))
  }
  setLoop(plays: number): void {
    void this.ed.enqueue(() => model.setLoop(this.ed.doc, plays))
  }
  skip(frame: Layer): void {
    void enqueueLayer(
      this.ed.ctx,
      (i) => this.ed.doc.setLayer(i, { visible: !frame.visible }),
      frame,
    )
  }
  move(from: number, to: number): void {
    const frame = this.frames[from]?.layer
    if (frame)
      void this.ed.enqueue(() =>
        model.moveFrame(this.ed.doc, model.framesOf(this.ed.doc.layers).indexOf(frame), to),
      )
  }
  add(): void {
    const frame = this.current
    if (frame) void this.ed.enqueue(() => model.addFrame(this.ed.doc, frame))
  }
  remove(): void {
    const selected = this.selected
    void this.ed.enqueue(() => model.deleteFrames(this.ed.doc, selected))
    this.picked = new Set()
  }
  flatten(): void {
    this.stop()
    void this.ed.enqueue(() => model.flattenFrames(this.ed.doc))
  }
  setOnion(on: boolean): void {
    this.onionOn = on
    draw(this.ed)
  }

  // ---- playback ----
  async play(): Promise<void> {
    const { ed } = this
    this.stop()
    this.playing = true
    const { doc } = ed
    const long = model.framesOf(doc.layers).length * doc.width * doc.height > LONG
    let shots: Shot[]
    if (long) {
      ed.hold('animation')
      await nextPaint()
    }
    try {
      if (!this.playing) return
      shots = compose(doc)
    } finally {
      if (long) ed.release('animation')
    }
    if (!this.playing) return
    this.stopRun = run(
      shots,
      this.loop,
      () => this.speed,
      (shot) => {
        if (!shot) return this.stop()
        this.shown = shot.frame
        ed.showing = shot.picture
        draw(ed)
      },
      ed.host.front,
    )
  }
  /** Pause, and the first edit (a press on the canvas, a key that runs a command, any change) */
  stop(): void {
    if (!this.playing) return
    this.stopRun?.()
    this.stopRun = null
    this.playing = false
    this.shown = null
    this.ed.showing = null
    draw(this.ed)
  }
  /** the editor's hook: any change of the picture or an edit starting */
  edited(): void {
    this.stop()
  }

  /** the editor's hook: onion skin over the picture on the view canvas, while not playing */
  onion(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
    if (!this.onionOn || this.playing || !model.isAnimation(this.ed.doc.layers)) return
    drawOnion(ctx, this.ed.doc, this.currentFrame(), this.onionCache, [x, y, w, h])
  }
}

export const animator = (ed: EditorState, opened: boolean): Animator => new Animator(ed, opened)
