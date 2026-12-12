// SPDX-License-Identifier: Apache-2.0
// Code elements in the video export (docs/spec/code-layer.md, 8, The video export): those
// the caller lets run are drawn frame by frame through the seek contract; the rest, and any
// frame whose capture fails, show the poster.
import type { ArtboardDocument, CodeElement } from '../../types'
import { codeInit, runnable } from '../../code/model'
import { startCode, type CodeRunner } from '../../code/runner'
import { forEachElement } from '../../utils/pages'
import type { Picture } from './draw'

/** whether an element's code may run in this export (the trust record, or `--run-code`) */
export type RunCode = (el: CodeElement) => boolean | Promise<boolean>

/** the code elements of `pages` that run, by id; `idle`: one of them does not */
export async function codeToRun(
  doc: ArtboardDocument,
  pages: readonly number[],
  runCode?: RunCode,
): Promise<{ run: Map<string, CodeElement>; idle: boolean }> {
  const found: CodeElement[] = []
  for (const i of pages) {
    const page = doc.pages[i]
    if (page) forEachElement(page, (el) => void (el.type === 'code' && found.push(el)))
  }
  const run = new Map<string, CodeElement>()
  for (const el of found) if (runnable(el) && runCode && (await runCode(el))) run.set(el.id, el)
  return { run, idle: run.size < found.length }
}

/**
 * One code element's frames at `scale` output px per page px: `t` seconds on the page clock
 * captured and handed to `paint`; null once the code has stopped (its poster shows then).
 * The frame is started on the first draw, off screen, and ended by `close`.
 */
export function codeFrames(
  code: CodeElement,
  scale: number,
  paint: (image: ImageBitmap) => Promise<Picture | null>,
): { draw(t: number): Promise<Picture | null>; close(): void } {
  let runner: CodeRunner | undefined
  let frame: HTMLIFrameElement | undefined
  return {
    async draw(t) {
      if (!runner) {
        frame = document.createElement('iframe')
        frame.setAttribute('aria-hidden', 'true')
        frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:1px;height:1px;border:0'
        runner = startCode(frame, codeInit(code, scale))
        document.body.append(frame)
      }
      const image = await runner.capture(t).catch(() => null)
      if (!image) return null
      try {
        return await paint(image)
      } finally {
        image.close()
      }
    },
    close() {
      runner?.close()
      frame?.remove()
    },
  }
}
