// SPDX-License-Identifier: Apache-2.0
// The stroke of a press with the Brush, Eraser or Smudge (docs/spec/image-editor.md, Brush
// engine › Loading). The stroke engine and the media its brush names load after the first open
// (the long actions, fetched while idle), so a press before they have arrived keeps the
// pen's points and paints them all once they have; the release waits for that. A stroke so
// never paints without its tip or paper, and the first open carries none of the engine.

/** what a press paints with: the engine's Stroke, or the pixel-art eraser's */
export interface Painting {
  to(x: number, y: number, pressure?: number, time?: number): void
  finish?(): void
  box: [number, number, number, number]
}

const NONE: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity]

type Begin = typeof import('../brush/begin')
let begin: Begin | undefined
/** the engine's module, loaded once */
export const loadStrokeEngine = (): Promise<Begin> =>
  begin ? Promise.resolve(begin) : import('../brush/begin').then((m) => (begin = m))

export class PressedStroke implements Painting {
  private painting: Painting | null = null
  private points: [number, number, number | undefined, number | undefined][] = []
  private dropped = false
  /** settles once the stroke paints (at once when everything had loaded); false: it never will */
  readonly ready: Promise<boolean>
  private settle: (painted: boolean) => void = () => {}

  /** `open` makes the stroke from the engine; `caught` is called once a waiting stroke has painted its points */
  constructor(open: (begin: Begin) => Painting | Promise<Painting>, caught: () => void) {
    const made = begin ? open(begin) : loadStrokeEngine().then(open)
    if (!(made instanceof Promise)) {
      this.painting = made
      this.ready = Promise.resolve(true)
      return
    }
    // a drop settles it at once: a release waiting on it must not wait for the network
    const dropped = new Promise<boolean>((resolve) => (this.settle = resolve))
    const painted = made.then(
      (painting) => {
        if (this.dropped) return false
        for (const point of this.points) painting.to(...point)
        this.points = []
        this.painting = painting
        caught()
        return true
      },
      // the engine could not load (offline before it was cached): the press paints nothing
      () => {
        this.failedToLoad = true
        return false
      },
    )
    this.ready = Promise.race([painted, dropped])
  }

  /** the stroke is still waiting for its engine or media (`ready` has not settled) */
  get waiting(): boolean {
    return !this.painting && !this.dropped && !this.failedToLoad
  }
  /** the engine could not load: the press paints nothing */
  failedToLoad = false

  get box(): [number, number, number, number] {
    return this.painting?.box ?? NONE
  }

  to(x: number, y: number, pressure?: number, time?: number): void {
    if (this.painting) this.painting.to(x, y, pressure, time)
    else this.points.push([x, y, pressure, time])
  }

  /** ends the stroke; call once `ready` has settled */
  finish(): void {
    this.painting?.finish?.()
  }

  /** a second finger or a cancel: what arrives later paints nothing */
  drop(): void {
    this.dropped = true
    this.settle(false)
  }
}
