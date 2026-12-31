// SPDX-License-Identifier: Apache-2.0
// The assistant translates the whole document itself (docs/spec/translate-document.md, Outside
// agents): get_document_context gives every text, apply_ops' writeTexts writes them back.
import type { TranslatableText } from '@gladoffice/i18n/translate-texts'
import type { Transaction } from '@tiptap/pm/state'

export interface TextsToWrite {
  texts: Record<string, string>
  lang: string
}

export interface DocumentTexts {
  read(): Promise<readonly TranslatableText[]>
  /** the edit, or why there is none */
  write(given: TextsToWrite): Promise<Transaction | string>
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

/** What an apply_ops call with writeTexts writes, or why it is refused. */
export function textsToWrite(
  { ops, dryRun }: Record<string, unknown>,
  narrowed: boolean,
): TextsToWrite | string {
  const [op, ...others] = ops as unknown[]
  if (others.length || !isTextsOp(op)) return 'writeTexts goes alone in its apply_ops call.'
  if (dryRun === true) return 'writeTexts has no dry run.'
  if (narrowed) return 'writeTexts writes the whole document, and not with Track Changes on.'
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
