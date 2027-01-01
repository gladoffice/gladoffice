// SPDX-License-Identifier: Apache-2.0
// What the packs load when a tool, an option or a command is first chosen, in the long-actions
// chunk, which the editor fetches while idle (docs/spec/image-editor.md, Budgets): each dynamic
// import carries the list of every file its part needs, and those lists were the first open's.
import '../late/words'
import type { ToolContext } from '../tools/context'

export const gradient = () => import('../tools/gradient.svelte').then((m) => m.gradient)
export const bucket = () => import('../tools/bucket.svelte').then((m) => m.bucket)
export const focus = () => import('../tools/focus.svelte')
export const tone = () => import('../tools/tone.svelte')
export const shapes = () => import('../tools/shapes.svelte')
export const pen = () => import('../tools/pen').then((m) => m.pen)
export const pencil = () => import('../pixel/pencil.svelte').then((m) => m.pencil)
export const pixelOptions = () => import('../pixel/options')
export const spotHeal = () =>
  import('../tools/spot-heal').then((m) => (ctx: ToolContext) => m.spotHeal(ctx))
export const heal = () => import('../tools/heal').then((m) => m.heal)
export const stamp = () => import('../tools/stamp').then((m) => m.stamp)
export const ellipse = () => import('../tools/ellipse').then((m) => m.ellipse)
export const polygonLasso = () => import('../tools/polygon-lasso').then((m) => m.polygonLasso)
export const magnetic = () => import('../tools/magnetic').then((m) => m.magnetic)
export const crop = () => import('../tools/crop.svelte').then((m) => m.crop)
export const quickSelect = () => import('../tools/quick-select').then((m) => m.quickSelect)
export const subject = () => import('../tools/select2/subject')
export const mesh = () => import('../warp/mesh').then((m) => m.meshWarp)
export const liquify = () => import('../warp/liquify.svelte')
export const fingerOption = () => import('../warp/FingerOption.svelte').then((m) => m.default)
export const textOptions = () => import('../text/TextOptions.svelte').then((m) => m.default)
export const adjustments = () => import('../adjust/session.svelte')
export const filter = () => import('../filters/filter')
export const blurBackground = () => import('../photo/blur-background-command')
export const replaceSky = () => import('../photo/replace-sky-command.svelte')
