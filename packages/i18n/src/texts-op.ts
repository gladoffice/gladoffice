// SPDX-License-Identifier: Apache-2.0
// The in-app assistant translates the whole document itself (docs/spec/translate-document.md,
// Outside agents): a read gives every text, the op writeTexts writes them back.
import type { TranslatableText } from './translate-texts'

export interface TextsToWrite {
  texts: Record<string, string>
  lang: string
}

/** characters of one answer */
const PAGE = 20_000

/** The texts from the one at `from` on, as many as one answer holds. */
export function textsPage(all: readonly TranslatableText[], from: unknown): string {
  const start = Number(from) || 0
  let size = 0
  const rest = all.slice(start)
  const over = rest.findIndex(
    ({ id, text }, i) => (size += id.length + text.length + 40) > PAGE && i > 0,
  )
  const shown = over < 0 ? rest : rest.slice(0, over)
  return JSON.stringify({
    texts: shown.map(({ id, place, text }) => ({ id, place, text })),
    ...(over < 0 ? {} : { next: start + over }),
  })
}

const isTextsOp = (op: unknown): op is Record<string, unknown> =>
  !!op && typeof op === 'object' && (op as { op?: unknown }).op === 'writeTexts'
export const hasTextsOp = (ops: unknown): boolean => Array.isArray(ops) && ops.some(isTextsOp)

/** What the ops of a call with writeTexts write, or why they are refused. */
export function textsToWrite(ops: unknown, call: string): TextsToWrite | string {
  const [op, ...others] = ops as unknown[]
  if (others.length || !isTextsOp(op)) return `writeTexts goes alone in its ${call} call.`
  const { texts, lang } = op
  if (
    !texts ||
    typeof texts !== 'object' ||
    Object.values(texts).some((text) => typeof text !== 'string') ||
    typeof lang !== 'string' ||
    !lang
  )
    return 'writeTexts takes texts, an object of id to text, and lang, their language.'
  return { texts: texts as Record<string, string>, lang }
}
