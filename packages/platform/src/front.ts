// SPDX-License-Identifier: Apache-2.0
/**
 * Whether an editor's tab is in front (docs/spec/shell.md, Background tabs rest). Every tab
 * lives in one page, so the browser never slows a tab that is only hidden: behind, an editor
 * stops its loops, observers and previews itself and resumes when the tab comes back.
 */
export interface FrontSignal {
  readonly front: boolean
  /** Called on every change, never for a repeated value; returns the unwatch. */
  watch(listener: (front: boolean) => void): () => void
}

/** The shell's (or a frame runtime's) side: a signal and its setter. */
export function createFront(initial: boolean): {
  signal: FrontSignal
  set(front: boolean): void
} {
  let front = initial
  const listeners = new Set<(front: boolean) => void>()
  return {
    signal: {
      get front() {
        return front
      },
      watch(listener) {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
    },
    set(next) {
      if (next === front) return
      front = next
      for (const listener of [...listeners]) listener(front)
    },
  }
}

/**
 * Runs `start` while the tab is in front and its returned stop when the tab goes behind or
 * the returned release is called. Without a signal (a test, a host that sends none) the task
 * runs as for a tab in front.
 */
export function whileFront(
  signal: FrontSignal | undefined,
  start: () => (() => void) | void,
): () => void {
  let stop: (() => void) | void = undefined
  const apply = (front: boolean) => {
    if (front && !stop) stop = start() ?? (() => {})
    else if (!front && stop) {
      stop()
      stop = undefined
    }
  }
  apply(signal?.front ?? true)
  const unwatch = signal?.watch(apply)
  return () => {
    unwatch?.()
    apply(false)
  }
}
