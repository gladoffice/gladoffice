// SPDX-License-Identifier: Apache-2.0
// The show of presenter view (docs/spec/editors/presentation.md, Presenter view): one source
// of truth on the editor's page, which shows the slides to the audience; the presenter window
// draws the same session (notes, next slide, timer, tools) and its controls drive it.
import { untrack } from 'svelte'
import { editor } from '../../store/editorStore.svelte'
import { policyMotionLevel } from '../../animation/reduce'
import { createSoundPlayer } from '../../sound/player'
import { documentSounds, nearSounds } from '../../sound/sounds'
import {
  hiddenNext,
  nextShown,
  pageHeight,
  showEnd,
  showOrder,
  showStart,
  stepShown,
} from '../../utils/pages'
import { CalcLive, fieldKey } from '../../calc/live.svelte'
import { ui } from '../uiState.svelte'
import { ShowTools, showMove, type ShowMove } from './tools.svelte'
import { ShowWheel } from './wheel'
import { ShowClips } from './show-clips'
import { showEscapeDown, showEscapeUp } from './escape-lock'
import { SlideClock, stepsFrom } from './slide-clock'
import {
  firedSteps,
  followLink,
  showSession,
  showSounds,
  showTimeline,
  triggerAt,
  zoomReturn,
  type ShowStep,
  type ZoomReturn,
} from './stage'

export class PresenterSession {
  /** a custom show plays only its slides, in its order */
  readonly order = untrack(() => showOrder(editor.doc, ui.customShow))
  readonly show = $state<ShowStep>({
    doc: untrack(() => editor.doc),
    // a custom show Present hands over (Alt+F5) goes on at the slide on show
    index: untrack(() => {
      const at = editor.pageIndex
      return this.order?.includes(at) ? at : (showStart(editor.doc.pages, this.order) ?? at)
    }),
    nav: 'forward',
    clicks: 0,
  })
  /** the motion level, read when the show starts (docs/spec/motion.md, 1.5 and 9.26) */
  readonly motion = policyMotionLevel(untrack(() => editor.doc.motion?.policy))
  /**
   * the values typed into number inputs: this show's own, from the defaults, the same object
   * in both windows (docs/spec/editors/presentation.md, Interactive slides)
   */
  readonly live = new CalcLive(() => this.show.doc)
  readonly number = ++showSession.count
  /** the pen, the laser and the blank screen: drawn in either window, shown on both */
  readonly tools = new ShowTools()
  /** the slide's clips, one player state for both windows */
  readonly clips = new ShowClips()

  readonly count = $derived(this.show.doc.pages.length)
  readonly page = $derived(this.show.doc.pages[this.show.index]!)
  /** the zooms being followed, and the one whose slide or section ends here */
  #returns = $state.raw<ZoomReturn[]>([])
  readonly #back = $derived.by(() => {
    const last = this.#returns.at(-1)
    return last?.after === this.show.index ? last : undefined
  })
  /** the next and previous slides the talk shows (hidden ones are skipped); a show that
   * loops until Esc goes on from its last slide to its first */
  readonly #following = $derived(
    nextShown(this.show.doc.pages, this.show.index, !!this.show.doc.show?.loop, this.order),
  )
  /** where the show goes on: the end of a followed zoom comes back to its slide */
  readonly nextIndex = $derived(this.#back?.to ?? this.#following)
  readonly prevIndex = $derived(stepShown(this.show.doc.pages, this.show.index, -1, this.order))
  // a looping show never ends: one slide alone comes round again
  readonly next = $derived(
    this.nextIndex === this.show.index && !this.show.doc.show?.loop
      ? undefined
      : this.show.doc.pages[this.nextIndex],
  )
  readonly timeline = $derived(showTimeline(this.show.doc, this.page, this.motion))
  readonly height = $derived(pageHeight(this.show.doc, this.page))
  /** the segments whose notes show (docs/spec/editors/design-animation.md, Animated presentations) */
  readonly segments = $derived.by(() => {
    const all = this.page.timeline?.segments ?? []
    return all.some((s) => s.notes) ? all : []
  })

  /** the sounds play on this page, the audience's; the presenter window stays silent */
  readonly #sounds = createSoundPlayer()
  muted = $state(showSession.muted)
  readonly #soundByKey = $derived(documentSounds(this.show.doc))
  readonly #effects = showSounds(this.#sounds, this.motion, () => this.#soundByKey)

  /** the talk's time: what ran before a pause, plus the run since */
  #banked = 0
  #since: number | null = Date.now()
  elapsed = $state(0)
  now = $state(Date.now())
  timerPaused = $state(false)
  readonly #timer: ReturnType<typeof setInterval>

  /** Advance Slide › After: counted from when the page appeared, once its automatic steps played */
  #advance: ReturnType<typeof setTimeout> | undefined
  /** S or +: an automatic show waits until it is resumed */
  #paused = false
  #appeared = Date.now()
  readonly #wheel = new ShowWheel()
  readonly #end: (index: number) => void

  /** `end`: the show ends at a slide (End show, Esc in either window) */
  constructor(end: (index: number) => void) {
    this.#end = end
    this.tools.ink = ui.showInk
    ui.showInk = {}
    this.#sounds.muted = showSession.muted
    this.#timer = setInterval(() => {
      this.now = Date.now()
      this.elapsed = this.#banked + (this.#since === null ? 0 : this.now - this.#since)
    }, 1000)
  }

  toggleMute = () => {
    this.muted = !this.muted
    showSession.muted = this.muted
    this.#sounds.muted = this.muted
    if (!this.muted) this.#sounds.prepare(nearSounds(this.show.doc, this.show.index))
  }
  toggleTimer = () => {
    if (this.#since === null) this.#since = Date.now()
    else {
      this.#banked += Date.now() - this.#since
      this.#since = null
    }
    this.timerPaused = this.#since === null
  }
  restartTimer = () => {
    this.#banked = 0
    this.#since = this.timerPaused ? null : Date.now()
    this.elapsed = 0
  }

  /** a slide with a timeline: its clock, and the segment on show */
  #clock: SlideClock | null = null
  segment = $state(0)
  #timed() {
    this.#clock?.close()
    this.#clock = null
    this.segment = 0
    delete this.show.clock
    const { timeline } = this.page
    if (!timeline) return
    const clock = new SlideClock(
      timeline,
      (moment) => {
        clearTimeout(this.#advance)
        this.#effects.quiet()
        this.#effects.steps(stepsFrom(this.timeline.auto, moment))
        this.show.clock = moment
        this.segment = clock.segment
      },
      () => this.#wait(this.page.advanceAfter),
    )
    this.#clock = clock
  }

  /** a page comes in: going forward, its own sound and its automatic steps' sounds */
  arrive = () => {
    this.#effects.quiet()
    clearTimeout(this.#advance)
    this.#timed()
    this.#appeared = Date.now()
    ui.talk?.slide(this.page.id, { back: this.show.nav === 'back', zoom: !!this.show.zoomed })
    if (this.show.nav !== 'forward') return
    this.#sounds.play(this.page.transitionSound)
    if (!this.#clock) this.#effects.steps(this.timeline.auto)
  }
  /** the page and its automatic steps played: Advance Slide › After starts counting */
  played = () => {
    if (this.#clock) return this.show.nav === 'back' ? this.#clock.finish() : this.#clock.start()
    const wait = this.page.advanceAfter
    if (wait !== undefined) this.#wait(wait, Math.max(0, wait - (Date.now() - this.#appeared)))
  }
  #wait(wait: number | undefined, first = wait) {
    const shown = this.show.index
    clearTimeout(this.#advance)
    if (wait === undefined || first === undefined) return
    const tick = (ms: number) => {
      this.#advance = setTimeout(() => {
        if (this.show.index !== shown) return
        if (this.#paused || this.tools.tool !== 'arrow' || this.tools.screen !== 'none')
          return tick(wait)
        const clicks = this.show.clicks
        this.forward()
        // still on this slide (a build played): wait again
        if (this.show.index === shown && this.show.clicks !== clicks) tick(wait)
      }, ms)
    }
    tick(first)
  }
  /** the slides shown and next are readied in idle time (sound-effects.md, Ready before they play) */
  prepare = () => this.#sounds.prepare(nearSounds(this.show.doc, this.show.index))

  /** the slide shown before this one (Last Slide Viewed) */
  #lastViewed: number | null = null
  go = (
    i: number,
    how: ShowStep['nav'] = i < this.show.index ? 'back' : 'forward',
    zoomed = false,
  ) => {
    const to = Math.max(0, Math.min(this.count - 1, i))
    if (to === this.show.index) return
    this.show.nav = how
    this.show.clicks = 0
    this.show.fired = []
    this.show.zoomed = zoomed
    this.#lastViewed = this.show.index
    this.show.index = to
    this.arrive()
  }
  /** the next click build in both windows, or the next page once the builds are used up */
  forward = () => {
    const back = this.#back
    if (this.#clock?.forward()) return
    if (this.show.nav === 'forward' && this.show.clicks < this.timeline.clicks.length) {
      this.#effects.steps(this.timeline.clicks[this.show.clicks])
      this.show.clicks += 1
      ui.talk?.click()
    } else if (back) {
      this.#returns = this.#returns.slice(0, -1)
      this.go(back.to, 'back')
    } else if (this.nextIndex !== this.show.index) this.go(this.nextIndex, 'forward')
  }
  /** the pause point before on a slide with a timeline, else the previous slide */
  back = () => {
    if (!this.#clock?.back()) this.go(this.prevIndex, 'back')
  }
  end = () => this.#end(this.show.index)
  /**
   * a click on the slide in either window, unless a tool is up: its link, as in Present, else
   * the effects a click on its element starts, in both windows
   */
  follow = (e: MouseEvent) => {
    if (this.tools.tool !== 'arrow') return
    const { prevIndex, moves } = this
    const { index, doc } = this.show
    const nextIndex = this.#following
    const place = { pages: doc.pages, index, nextIndex, prevIndex, lastViewed: this.#lastViewed }
    const go = (i: number, how: ShowStep['nav'], linked?: Element) => {
      const back = zoomReturn(doc, index, i, linked)
      if (back) this.#returns = [...this.#returns, back]
      this.go(i, how, linked?.hasAttribute('data-zoom'))
    }
    const at = e.target as Element
    if (followLink(at, { ...place, moves, go })) return
    const on = triggerAt(at, this.timeline)
    if (on === null) return
    const fired = [...(this.show.fired ?? []), on]
    this.#effects.steps(firedSteps(this.timeline, fired, fired.length - 1))
    this.show.fired = fired
    ui.talk?.fired(on)
  }

  /** what each of the keys' moves does; the wheel's steps are two of them */
  readonly moves: Record<ShowMove, () => void> = {
    next: () => this.forward(),
    previous: () => this.back(),
    first: () => this.go(showEnd(this.show.doc.pages, 1, this.show.index, this.order)),
    last: () => this.go(showEnd(this.show.doc.pages, -1, this.show.index, this.order)),
    end: () => this.end(),
    pause: () => (this.#paused = !this.#paused),
    hidden: () => {
      const at = hiddenNext(this.show.doc.pages, this.show.index, this.order)
      if (at !== null) this.go(at, 'forward')
    },
  }

  /** a short Escape ends the show on its release (Keyboard Lock on the audience page only) */
  #escWaiting = false

  /**
   * a key in either window; `escapeLocked`: the audience page holds Escape through Keyboard
   * Lock, so Escape waits for its release (`escapeUp`) and a held one never ends the show
   */
  onKey = (e: KeyboardEvent, escapeLocked = false) => {
    // a key typed into a number input on a slide is the input's
    if (fieldKey(e)) return
    if ((e.target as HTMLElement).closest?.('button') && (e.key === ' ' || e.key === 'Enter'))
      return
    if (this.tools.key(e, this.page.id)) {
      e.preventDefault()
      e.stopPropagation()
      return
    }
    const move = showMove(e)
    if (!move) return
    if (e.key === 'Escape') {
      const esc = showEscapeDown(escapeLocked, e.repeat)
      if (esc !== 'end') {
        if (esc === 'wait') this.#escWaiting = true
        e.preventDefault()
        e.stopPropagation()
        return
      }
    }
    this.moves[move]()
    e.preventDefault()
    e.stopPropagation()
  }
  /** Escape released on the audience page: a short press (still full screen) ends the show */
  escapeUp = (e: KeyboardEvent, fullScreen: boolean) => {
    if (e.key !== 'Escape') return
    const end = showEscapeUp(this.#escWaiting, fullScreen)
    if (this.#escWaiting) {
      e.preventDefault()
      e.stopPropagation()
    }
    this.#escWaiting = false
    if (end) this.end()
  }
  /** full screen left: a held Escape that left it ends nothing */
  escapeCancel = () => {
    this.#escWaiting = false
  }
  /**
   * the mouse wheel steps the show as PowerPoint's does (docs/spec/editors/design-slide-tools.md,
   * Mouse wheel), in either window; the notes and the filmstrip scroll under it
   */
  onWheel = (e: WheelEvent, stop: Element) => {
    const step = this.#wheel.step(e, stop)
    if (step) this.step(step)
  }
  /** a step of the wheel or of the phone: like any key, it first brings a blanked screen back */
  step = (move: 'next' | 'previous') => {
    if (this.tools.screen !== 'none') this.tools.screen = 'none'
    else this.moves[move]()
  }

  close() {
    clearInterval(this.#timer)
    this.#clock?.close()
    this.#effects.quiet()
    clearTimeout(this.#advance)
    this.#sounds.close()
  }
}
