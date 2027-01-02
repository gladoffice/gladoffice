// SPDX-License-Identifier: Apache-2.0

/**
 * What the buttons did to a text, to take back and do again. The browser's own undo cannot hold
 * it: the command that would put a change there takes minutes for a megabyte. Typing stays the
 * browser's, until its undo is back at what a button made.
 */
export interface Steps {
  /** each text a button found or made, and what was typed when one was taken back */
  readonly texts: readonly string[]
  /** the one that stands in the field, unless something was typed since */
  readonly at: number
}

const MOST = 30

export const noSteps: Steps = { texts: [], at: 0 }

export function stepped({ texts, at }: Steps, before: string, after: string): Steps {
  const kept = texts.slice(0, at + 1)
  const all = [...kept, ...(kept.at(-1) === before ? [] : [before]), after].slice(-MOST)
  return { texts: all, at: all.length - 1 }
}

/** whether `text` is what the last step left, so that undo is the step's and not the typing's */
export const untyped = ({ texts, at }: Steps, text: string): boolean => texts[at] === text

export const canUndo = (steps: Steps, text: string): boolean =>
  steps.texts.length > 0 && (steps.at > 0 || !untyped(steps, text))

/** One step back: first over what was typed since. The text is `texts[at]` of the answer. */
export function undone(steps: Steps, text: string): Steps {
  const { texts, at } = steps
  if (untyped(steps, text)) return { texts, at: Math.max(0, at - 1) }
  return { texts: [...texts.slice(0, at + 1), text], at }
}

export const redone = ({ texts, at }: Steps): Steps => ({
  texts,
  at: Math.min(texts.length - 1, at + 1),
})
