// SPDX-License-Identifier: Apache-2.0
// PowerPoint's presets on text: played letter by letter, and those that change the look of
// the letters (docs/spec/pptx-mapping.md, Animation presets, Letters and Text styles).
import type { CanvasElement } from '@gladoffice/artboard/model'
import type { EffectContext } from '@gladoffice/artboard/animation/registry'
import { animatedSegments } from '@gladoffice/artboard/animation/segment'
import { textOf } from '@gladoffice/artboard/animation/timeline-compile'
import type { AnimEffectProgram } from '@gladoffice/pptx-engine/anim-behaviors'
import { tinting } from './preset-colours'

/** whether a program changes the size, weight or underline of its text */
export const styling = ({ behaviors }: AnimEffectProgram) =>
  behaviors.some((b) => ['fontSize', 'textStyle', 'textStyleSteps'].includes(b.type))

/** whether its letters stay in their line: they change their look, not their place */
export const inLine = (program: AnimEffectProgram) =>
  styling(program) || tinting(program).length > 0

/**
 * ms from one letter of a text to the next; undefined: the text plays whole. A preset set
 * otherwise than the gallery's (`#`) does not say its wait.
 */
export function letterWait(
  program: AnimEffectProgram,
  key: string,
  duration: number,
): number | undefined {
  const step = key.includes('#') ? 0 : (program.build?.stepMs ?? 0)
  if (!step && !styling(program)) return undefined
  return program.durMs ? (step * duration) / program.durMs : step
}

export const letterCount = (text: string | undefined) =>
  animatedSegments(text ?? '', 'grapheme').length

/** ms from the start of the first letter to that of the last */
export const lettersWait = (wait: number | undefined, text: string | undefined) =>
  (wait ?? 0) * Math.max(0, letterCount(text) - 1)

/**
 * ms the letters of an element's text, or of one paragraph, wait for one another. A shape with
 * text is a group: its text plays by letters where only their look changes, else it moves whole.
 */
export function textWait(
  el: CanvasElement,
  program: AnimEffectProgram,
  wait: number | undefined,
  paragraph?: number,
): number {
  const texts = el.type !== 'group' ? [el] : inLine(program) ? el.children : []
  return Math.max(
    0,
    ...texts.map((t) =>
      t.type === 'text' && !t.warp
        ? lettersWait(wait, textOf(t, t === el ? paragraph : undefined))
        : 0,
    ),
  )
}

/** where a letter stands on the slide, as near as is known before the text is laid out */
export function letterContext(ctx: EffectContext): EffectContext {
  const { box, em = 0, turned = 0 } = ctx
  const [width, height] = [em * 0.5, em * 1.2]
  return {
    ...ctx,
    // it moves along the sides of its text, turned or not
    turned: turned + box.rotation,
    box: {
      x: box.x + (box.width - width) / 2,
      y: box.y + (box.height - height) / 2,
      width,
      height,
      rotation: 0,
    },
  }
}
