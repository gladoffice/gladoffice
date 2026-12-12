// SPDX-License-Identifier: Apache-2.0
/**
 * The code elements of an exported page (docs/spec/code-layer.md, 7, Websites): each
 * `[data-code-run]` node gets a sandboxed srcdoc frame holding the code page under its own
 * policy, driven by `startCode` on the page's clock with its scroll and fly-through position.
 * Bundled with the code page into `site.gen.js` by tools/build-code-site-runtime.mjs.
 */
import { startCode } from './runner'
import type { CodeInfo, CodeInit } from './protocol'

/** the code page as a document: its window script under the code policy, by hash */
declare const GLADOFFICE_CODE_FRAME: string

interface SiteCode {
  init: CodeInit
  posterTime: number
}

/** starts the code under `root`: the page, or its section of a multipage single file */
export function runSiteCode(
  root: Document | Element = document,
  reduced = false,
  frameHtml: string = GLADOFFICE_CODE_FRAME,
): void {
  const doc = root.ownerDocument ?? (root as Document)
  const win = doc.defaultView!
  const start = win.performance.now()
  const info = (): CodeInfo => {
    const max = doc.documentElement.scrollHeight - win.innerHeight
    const flight = (win as { gladofficeFlight?: unknown }).gladofficeFlight
    return {
      scroll: max > 0 ? Math.min(1, Math.max(0, win.scrollY / max)) : 0,
      ...(typeof flight === 'number' ? { flight } : {}),
    }
  }
  for (const node of Array.from(root.querySelectorAll<HTMLElement>('[data-code-run]'))) {
    let code: SiteCode
    try {
      code = JSON.parse(node.getAttribute('data-code-run')!) as SiteCode
    } catch {
      continue
    }
    const poster = Array.from(node.children) as HTMLElement[]
    const show = (on: boolean) => poster.forEach((el) => (el.style.visibility = on ? '' : 'hidden'))
    const frame = doc.createElement('iframe')
    frame.setAttribute('aria-hidden', 'true')
    frame.tabIndex = -1
    frame.style.cssText =
      'position:absolute;inset:0;width:100%;height:100%;border:0;pointer-events:none;background:transparent'
    let stopped = false
    const runner = startCode(
      frame,
      { ...code.init, pixelRatio: win.devicePixelRatio || 1 },
      {
        load: (f) => {
          f.setAttribute('sandbox', 'allow-scripts')
          f.srcdoc = frameHtml
        },
        onError: () => {
          stopped = true
          show(true)
        },
      },
    )
    if (getComputedStyle(node).position === 'static') node.style.position = 'relative'
    node.append(frame)
    const drawn = () => show(false)
    if (reduced) {
      void runner.render(code.posterTime, info()).then(drawn, () => {})
      continue
    }
    let visible = false
    let looping = false
    const tick = () => {
      if (!visible || stopped) return void (looping = false)
      runner.render((win.performance.now() - start) / 1000, info()).then(
        () => {
          drawn()
          win.requestAnimationFrame(tick)
        },
        () => (looping = false),
      )
    }
    new IntersectionObserver(([entry]) => {
      visible = !!entry?.isIntersecting
      if (visible && !looping) {
        looping = true
        tick()
      }
    }).observe(node)
    const pointer = (type: 'down' | 'move' | 'up' | 'leave') => (e: PointerEvent) => {
      const box = node.getBoundingClientRect()
      if (!box.width || !box.height) return
      runner.pointer({
        type,
        x: ((e.clientX - box.left) * code.init.width) / box.width,
        y: ((e.clientY - box.top) * code.init.height) / box.height,
      })
    }
    for (const type of ['down', 'move', 'up', 'leave'] as const)
      node.addEventListener(`pointer${type}`, pointer(type))
  }
}
