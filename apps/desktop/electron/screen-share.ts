// SPDX-License-Identifier: Apache-2.0
// Sharing the screen with the page (docs/spec/desktop-electron.md, Security model): the person
// chooses a screen or a window each time, and while a screen is recorded the page may learn where
// the pointer was on it (docs/spec/video.md, 15).

export interface ShareSource {
  /** `screen:…` or `window:…` */
  id: string
  name: string
  /** the display a screen is; '' when the system does not say */
  display_id: string
}

interface Point {
  x: number
  y: number
}

export interface ShareHost<S extends ShareSource> {
  sources(): Promise<S[]>
  /** the person's choice; null when they close the menu */
  choose(sources: S[]): Promise<S | null>
  bounds(display: string): (Point & { width: number; height: number }) | undefined
  pointer(): Point
  /** the system has a picker of its own, and tells nobody where the pointer is */
  wayland: boolean
}

const EVERY = 100
/** ten minutes, the longest recording */
const MOST = 6000
/** ms after a choice in which the recording begins */
const SOON = 60_000

export class ScreenShare<S extends ShareSource> {
  /** the screen chosen last, until its recording begins */
  #chosen: { display: string; at: number } | null = null
  #timer: ReturnType<typeof setInterval> | undefined
  #notes: [ms: number, x: number, y: number][] = []

  constructor(private readonly host: ShareHost<S>) {}

  async pick(): Promise<S | null> {
    this.#chosen = null
    const { host } = this
    const sources = await host.sources()
    if (!sources.length) return null
    // Wayland's own picker has asked already, and gives the one thing chosen in it
    const asked = host.wayland && sources.length === 1
    const source = asked ? sources[0]! : await host.choose(sources)
    if (source?.id.startsWith('screen:') && source.display_id && !host.wayland)
      this.#chosen = { display: source.display_id, at: Date.now() }
    return source
  }

  /** notes where the pointer is on the screen just chosen; false when that cannot be known */
  start(): boolean {
    this.stop()
    const chosen = this.#chosen
    this.#chosen = null
    if (!chosen || Date.now() - chosen.at > SOON) return false
    const box = this.host.bounds(chosen.display)
    if (!box) return false
    const since = Date.now()
    let last = ''
    this.#timer = setInterval(() => {
      const at = Date.now() - since
      if (at > EVERY * MOST) return void clearInterval(this.#timer)
      const { x, y } = this.host.pointer()
      const spot = `${x} ${y}`
      const moved = last !== '' && spot !== last
      last = spot
      const [u, v] = [(x - box.x) / box.width, (y - box.y) / box.height]
      if (moved && u >= 0 && u <= 1 && v >= 0 && v <= 1) this.#notes.push([at, u, v])
    }, EVERY)
    return true
  }

  /** the notes: ms since `start` and the place, 0 to 1 of the screen, each time it had moved */
  stop() {
    clearInterval(this.#timer)
    const notes = this.#notes
    this.#notes = []
    return notes
  }
}
