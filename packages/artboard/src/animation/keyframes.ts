// SPDX-License-Identifier: Apache-2.0
// From artboard (same author as GladOffice); see NOTICE.
import type { TransitionEffect } from '../types'

/** Keyframes for the entrance, emphasis and exit effects and page transitions. Only `from` frames: the
 * element animates to its own styles, so its rotation and opacity are kept (the motion
 * uses the individual `translate` / `scale` properties, not `transform`). */
export const ANIMATION_CSS = `
.artboard-anim-hidden{opacity:0!important;pointer-events:none}
@keyframes artboard-fade{from{opacity:0}}
@keyframes artboard-fly-up{from{opacity:0;translate:0 120px}}
@keyframes artboard-fly-down{from{opacity:0;translate:0 -120px}}
@keyframes artboard-fly-left{from{opacity:0;translate:-160px 0}}
@keyframes artboard-fly-right{from{opacity:0;translate:160px 0}}
@keyframes artboard-zoom{from{opacity:0;scale:.6}}
@keyframes artboard-wipe{from{clip-path:inset(0 100% 0 0)}to{clip-path:inset(0 0 0 0)}}
@keyframes artboard-count-up{from{opacity:0}20%{opacity:1}}
@keyframes artboard-typewriter{from{clip-path:inset(0 100% 0 0)}to{clip-path:inset(0 0 0 0)}}
@keyframes artboard-pulse{50%{scale:1.1}}
@keyframes artboard-spin{to{rotate:360deg}}
@keyframes artboard-grow{50%{scale:1.5}}
@keyframes artboard-teeter{20%{rotate:-6deg}40%{rotate:6deg}60%{rotate:-6deg}80%{rotate:6deg}}
@keyframes artboard-disappear{to{opacity:0}}
@keyframes artboard-fade-out{to{opacity:0}}
@keyframes artboard-fly-out-down{to{opacity:0;translate:0 120px}}
@keyframes artboard-fly-out-up{to{opacity:0;translate:0 -120px}}
@keyframes artboard-fly-out-left{to{opacity:0;translate:-160px 0}}
@keyframes artboard-fly-out-right{to{opacity:0;translate:160px 0}}
@keyframes artboard-wipe-out{from{clip-path:inset(0 0 0 0)}to{clip-path:inset(0 0 0 100%)}}
@keyframes artboard-zoom-out{to{opacity:0;scale:.6}}
@keyframes artboard-shrink-turn{to{opacity:0;scale:.1;rotate:-90deg}}
@keyframes artboard-tr-fade{from{opacity:0}}
@keyframes artboard-tr-push{from{translate:100% 0}}
@keyframes artboard-tr-zoom{from{opacity:0;scale:.92}}
@keyframes artboard-tr-wipe{from{clip-path:inset(0 100% 0 0)}to{clip-path:inset(0 0 0 0)}}
@keyframes artboard-tr-split{from{clip-path:inset(0 50% 0 50%)}to{clip-path:inset(0 0 0 0)}}
@keyframes artboard-tr-circle{from{clip-path:circle(0% at 50% 50%)}to{clip-path:circle(75% at 50% 50%)}}
@keyframes artboard-tr-cover{from{translate:100% 0}}
@keyframes artboard-tr-uncover{from{clip-path:inset(0 0 0 100%)}to{clip-path:inset(0 0 0 0)}}
@keyframes artboard-tr-dissolve{from{opacity:0}}
@media (prefers-reduced-motion:reduce){[data-el-id],.artboard-tr{animation:none!important}}
`

const PLAYED = ['fade', 'push', 'zoom', 'wipe', 'split', 'circle', 'cover', 'uncover', 'dissolve']

/** CSS `animation` value for a page transition (`random` picks one each time) */
export function transitionAnimation(effect: TransitionEffect, duration: number): string {
  // Morph tweens the shared elements in the show; anywhere else it is a fade
  const played =
    effect === 'random'
      ? PLAYED[Math.floor(Math.random() * PLAYED.length)]
      : effect === 'morph'
        ? 'fade'
        : effect
  // a dissolve appears in coarse steps, as PowerPoint's speckles do
  const easing = played === 'dissolve' ? 'steps(8,end)' : 'cubic-bezier(.2,.7,.2,1)'
  return `artboard-tr-${played} ${duration}ms ${easing} both`
}
