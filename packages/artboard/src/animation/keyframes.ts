// SPDX-License-Identifier: Apache-2.0
// From artboard (same author as GladOffice); see NOTICE.
import type { AnimationEffect, TransitionEffect } from '../types'

export const ANIMATION_EFFECTS: AnimationEffect[] = [
  'fade',
  'fly-up',
  'fly-down',
  'fly-left',
  'fly-right',
  'zoom',
  'wipe',
  'typewriter',
]

/** Keyframes for the entrance, emphasis and exit effects and page transitions. Only `from` frames: the
 * element animates to its own styles, so its rotation and opacity are kept (the motion
 * uses the individual `translate` / `scale` properties, not `transform`). */
export const ANIMATION_CSS = `
.oab-anim-hidden{opacity:0!important;pointer-events:none}
@keyframes oab-fade{from{opacity:0}}
@keyframes oab-fly-up{from{opacity:0;translate:0 120px}}
@keyframes oab-fly-down{from{opacity:0;translate:0 -120px}}
@keyframes oab-fly-left{from{opacity:0;translate:-160px 0}}
@keyframes oab-fly-right{from{opacity:0;translate:160px 0}}
@keyframes oab-zoom{from{opacity:0;scale:.6}}
@keyframes oab-wipe{from{clip-path:inset(0 100% 0 0)}to{clip-path:inset(0 0 0 0)}}
@keyframes oab-typewriter{from{clip-path:inset(0 100% 0 0)}to{clip-path:inset(0 0 0 0)}}
@keyframes oab-pulse{50%{scale:1.1}}
@keyframes oab-spin{to{rotate:360deg}}
@keyframes oab-grow{50%{scale:1.5}}
@keyframes oab-teeter{20%{rotate:-6deg}40%{rotate:6deg}60%{rotate:-6deg}80%{rotate:6deg}}
@keyframes oab-disappear{to{opacity:0}}
@keyframes oab-fade-out{to{opacity:0}}
@keyframes oab-fly-out-down{to{opacity:0;translate:0 120px}}
@keyframes oab-fly-out-up{to{opacity:0;translate:0 -120px}}
@keyframes oab-fly-out-left{to{opacity:0;translate:-160px 0}}
@keyframes oab-fly-out-right{to{opacity:0;translate:160px 0}}
@keyframes oab-wipe-out{from{clip-path:inset(0 0 0 0)}to{clip-path:inset(0 0 0 100%)}}
@keyframes oab-zoom-out{to{opacity:0;scale:.6}}
@keyframes oab-shrink-turn{to{opacity:0;scale:.1;rotate:-90deg}}
@keyframes oab-tr-fade{from{opacity:0}}
@keyframes oab-tr-push{from{translate:100% 0}}
@keyframes oab-tr-zoom{from{opacity:0;scale:.92}}
@keyframes oab-tr-wipe{from{clip-path:inset(0 100% 0 0)}to{clip-path:inset(0 0 0 0)}}
@keyframes oab-tr-split{from{clip-path:inset(0 50% 0 50%)}to{clip-path:inset(0 0 0 0)}}
@keyframes oab-tr-circle{from{clip-path:circle(0% at 50% 50%)}to{clip-path:circle(75% at 50% 50%)}}
@keyframes oab-tr-cover{from{translate:100% 0}}
@keyframes oab-tr-uncover{from{clip-path:inset(0 0 0 100%)}to{clip-path:inset(0 0 0 0)}}
@keyframes oab-tr-dissolve{from{opacity:0}}
@media (prefers-reduced-motion:reduce){[data-el-id],.oab-tr{animation:none!important}}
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
  return `oab-tr-${played} ${duration}ms ${easing} both`
}
