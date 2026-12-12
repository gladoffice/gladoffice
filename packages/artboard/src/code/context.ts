// SPDX-License-Identifier: Apache-2.0
// The video preview stage's clock for the code elements drawn below it (docs/spec/code-layer.md,
// 6, Video): small, as the stage imports it with the video editor.
import { getContext, setContext } from 'svelte'
import { embedPlace } from '../embed/preview.svelte'
import { showLightFields } from '../lightfield/live.svelte'
import { mediaIsStill } from '../media/playing.svelte'

export interface CodeStageClock {
  /** the scene's local time, seconds */
  time(): number
}

const CLOCK = Symbol('artboard-code-clock')

export const provideCodeClock = (clock: CodeStageClock) => setContext(CLOCK, clock)
export const codeStageClock = (): CodeStageClock | undefined => getContext(CLOCK)
/** the same, as a `mount` context (tests) */
export const codeClockContext = (clock: CodeStageClock) => new Map([[CLOCK, clock]])

/**
 * Whether a code element drawn here may run (trust aside): on the editing canvas, in the
 * show and the presenter view, on the video stage; never in a picture (thumbnails, exports).
 * Read at a component's start.
 */
export const codeRunsHere = (): boolean =>
  !mediaIsStill() && (!!embedPlace() || !!showLightFields() || !!codeStageClock())
