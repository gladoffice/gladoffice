// SPDX-License-Identifier: Apache-2.0
// The Animate panel's previews on the canvas (docs/spec/editors.md, Animate panel): one
// player per panel; a new preview, or closing the pane (stop), ends the one playing.
import { playsPreset } from '../../../animation/preset-player'
import { effectsOf } from '../../../animation/effects'
import { artboardPlayer } from '../../../animation/player'
import { livePieces } from '../../../animation/pieces'
import { pageContext, previewTimeline, type Timeline } from '../../../animation/timeline'
import { motionLevel, reduceTimeline } from '../../../animation/reduce'
import { editor, findElement } from '../../../store/editorStore.svelte'
import type { ElementAnimation } from '../../../types'
import { lightFieldUi, previewFieldsMs } from '../../../lightfield/live.svelte'

export function canvasPreview() {
  /** the preview playing on the canvas: a new preview, or closing the pane, ends it */
  let stopPreview: (() => void) | null = null

  /**
   * play a timeline on the canvas (the editor's own page view), then settle; the page's
   * preview (`fields`) also plays its light fields until they have played their keys
   * (docs/spec/editors/design-objects.md, Light fields)
   */
  function previewOnCanvas(timeline: Timeline, fields = false) {
    stopPreview?.()
    const root = document.querySelector<HTMLElement>('.artboard-viewport')
    if (!root) return
    const player = artboardPlayer(root, reduceTimeline(timeline, motionLevel()), livePieces)
    const fieldsMs = fields ? previewFieldsMs(editor.page) : 0
    const started = Date.now()
    let timer: ReturnType<typeof setTimeout> | undefined
    const stop = () => {
      if (stopPreview !== stop) return
      stopPreview = null
      clearTimeout(timer)
      player.cancel()
      if (fieldsMs) lightFieldUi.preview = false
    }
    stopPreview = stop
    if (fieldsMs) lightFieldUi.preview = true
    // the steps are done: the light fields may still be playing their keys
    const settle = () => {
      const left = fieldsMs - (Date.now() - started)
      if (left > 0) timer = setTimeout(stop, left)
      else stop()
    }
    player.reset()
    void player.playAuto().then(() => {
      const step = () => {
        if (stopPreview !== stop) return
        timer = setTimeout(player.next() ? step : settle, 900)
      }
      step()
    })
  }

  /** a page colour's preview: the canvas page fades to it and back */
  function previewColor(ids: string[]) {
    const el = findElement(editor.page, ids[0] ?? '')
    const color = el ? effectsOf(el).find((a) => a.effect === 'scroll-theme')?.params?.color : null
    const node = document.querySelector<HTMLElement>('.artboard-viewport [data-artboard-page]')
    if (typeof color !== 'string' || !node || typeof node.animate !== 'function') return
    const was = getComputedStyle(node).backgroundColor
    node.animate(
      [
        { backgroundColor: was },
        { backgroundColor: color, offset: 0.3 },
        { backgroundColor: color, offset: 0.7 },
        { backgroundColor: was },
      ],
      { duration: 1800, easing: 'ease-in-out' },
    )
  }

  const preview = (
    ids: string[],
    a: Pick<ElementAnimation, 'effect' | 'duration' | 'path' | 'params' | 'easing' | 'pptxPreset'> &
      Partial<Pick<ElementAnimation, 'trigger'>>,
  ) =>
    a.effect === 'scroll-theme'
      ? previewColor(ids)
      : previewOnCanvas(
          previewTimeline(
            editor.page,
            ids,
            {
              effect: a.effect,
              duration: a.duration,
              ...(a.path ? { path: a.path } : {}),
              ...(a.params ? { params: a.params } : {}),
              ...(a.easing ? { easing: a.easing } : {}),
              ...(playsPreset(a) ? { pptxPreset: a.pptxPreset } : {}),
            },
            pageContext(editor.doc, editor.page),
          ),
        )

  return { previewOnCanvas, preview, stop: () => stopPreview?.() }
}
