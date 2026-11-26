// SPDX-License-Identifier: Apache-2.0
/**
 * Where a light field plays live outside a video (docs/spec/editors/design-objects.md, Light
 * fields): the show and the presenter view give their motion level; the Animate panel's page
 * preview plays the editing canvas's fields while it runs. Everywhere else a light field is
 * its picture.
 */
import { getContext, setContext } from 'svelte'
import { motionLevel, type MotionLevel } from '../animation/motion-level'
import type { Page } from '../types'
import { forEachElement } from '../utils/pages'

const LIVE = Symbol('artboard-lightfield-live')

/** the page preview on the editing canvas (the Animate panel's) is playing */
export const lightFieldUi = $state({ preview: false })

/** pages drawn below here play their light fields at the motion level `level` gives */
export const provideLiveLightFields = (level: () => MotionLevel) => setContext(LIVE, level)

/** the same, as a `mount` context (tests) */
export const liveLightFieldsContext = (level: MotionLevel = 'full') =>
  new Map([[LIVE, () => level]])

/**
 * The motion level a light field drawn here plays at, or null where it shows its picture:
 * the show's, or the viewer's own on the editing canvas (`onCanvas`) while the page preview
 * runs. Read it in a reactive context: the preview's start and end change it.
 */
export function liveLevel(show: (() => MotionLevel) | undefined, onCanvas: boolean) {
  if (show) return show()
  return onCanvas && lightFieldUi.preview ? motionLevel() : null
}

/** the show's level getter, if pages drawn here are a show's (read once, at the component's start) */
export const showLightFields = (): (() => MotionLevel) | undefined => getContext(LIVE)

/** the longest a page preview waits for its light fields, ms */
const PREVIEW_MAX = 8000

/**
 * How long the page preview should run for `page`'s light fields to play their keys: the
 * last key's time plus a second, at most 8 s; 0 without a light field.
 */
export function previewFieldsMs(page: Page): number {
  let ms = 0
  forEachElement(page, (el) => {
    if (el.type !== 'lightfield') return
    const last = Object.values(el.field.keys ?? {}).flatMap((keys) => keys.map((k) => k.at))
    ms = Math.max(ms, Math.max(0, ...last) / (el.field.speed ?? 1) + 1000)
  })
  return Math.min(PREVIEW_MAX, ms)
}
