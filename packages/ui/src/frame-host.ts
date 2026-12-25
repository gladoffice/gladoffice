// SPDX-License-Identifier: Apache-2.0

/**
 * The outermost window of the same origin above `view` (the shell above an editor's frame), and
 * where `view` lies in it; `view` itself when it is no frame or its parent is another origin.
 */
export function hostOf(view: Window): { view: Window; offset: () => { x: number; y: number } } {
  const frames: Element[] = []
  let at = view
  for (;;) {
    let frame: Element | null = null
    try {
      frame = at.frameElement
    } catch {
      // a parent of another origin
    }
    if (!frame?.ownerDocument.defaultView) break
    frames.push(frame)
    at = frame.ownerDocument.defaultView
  }
  return {
    view: at,
    offset: () => {
      let x = 0
      let y = 0
      for (const frame of frames) {
        const box = frame.getBoundingClientRect()
        x += box.left + frame.clientLeft
        y += box.top + frame.clientTop
      }
      return { x, y }
    },
  }
}
