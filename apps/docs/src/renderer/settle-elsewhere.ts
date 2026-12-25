// SPDX-License-Identifier: Apache-2.0
import {
  readSections,
  readSectionSettings,
  type FindHits,
  type ParsedDocFull,
  type settleOutside,
} from '@gladoffice/docx-engine'
import { pmDocOptions } from '@gladoffice/docs-core/editor/convert'
import { hfDocStrips, trailingTitlePg } from '@gladoffice/docs-core/editor/hf-sections'
import {
  holdsElsewhere,
  takenHits,
  takeSettled,
} from '@gladoffice/docs-core/editor/settle-elsewhere'
import type { Transaction } from '@tiptap/pm/state'
import {
  captureDocsStores,
  DocsStoreStep,
  draftDocsContext,
  equalStoreValue,
  installDocsStores,
} from './ai/document-stores'
import type { FileActionContext } from './file-actions'
import { parseDocxOffThread } from './parse-off-thread'

/** what the stores hold of a file nobody has edited, by place */
function storesOf(parsed: ParsedDocFull) {
  const { header, footer, variants: hfVariants } = hfDocStrips(parsed)
  const { comments, footnotes, endnotes } = parsed
  const sections = readSections(parsed)
  const section = readSectionSettings(parsed)
  return {
    'header footer': { header, footer, hfVariants, sectionHfEdits: {}, hfLinks: {} },
    'footnotes endnotes': { footnotes, endnotes },
    comments: { comments },
    sections: { sections, section, titlePg: trailingTitlePg(parsed) },
  }
}

export const sourceOf = ({ doc, source }: FileActionContext) =>
  doc?.sources?.[source] ?? doc?.parsed

/** Settles the changes the editor does not list. */
export async function settleElsewhere(
  file: FileActionContext,
  mode: 'accept' | 'reject',
): Promise<Transaction | null> {
  const was = sourceOf(file)
  if (!was || !holdsElsewhere(was)) return null
  const { settleOutside } = await import('./engine-on-use')
  const done = await rewriteElsewhere(file, (bytes, kept) => settleOutside(bytes, mode, kept))
  return done && done.tr
}

/**
 * Changes the places outside the text that the session has not edited: in the file's source and in
 * the stores of `file`, and in the text by the transaction it gives. With `hits`, how many of them
 * were replaced; when none, nothing changes.
 */
export async function rewriteElsewhere(
  file: FileActionContext,
  rewrite: (bytes: Uint8Array, kept: string) => ReturnType<typeof settleOutside>,
  hits?: FindHits,
): Promise<{ tr: Transaction; count: number } | null> {
  const was = sourceOf(file)
  if (!was) return null
  const edited = Object.entries(storesOf(was)).flatMap(([place, stores]) =>
    Object.entries(stores).every(([key, value]) =>
      equalStoreValue(file[key as keyof FileActionContext], value),
    )
      ? []
      : [place],
  )
  const done = await rewrite(was.internal.originalBytes, edited.join(' '))
  if (!done) return null
  const now = await parseDocxOffThread(done.bytes, { owned: true })
  const tr = takeSettled(file.editor!.state.tr, was, now, pmDocOptions)
  const count = done.count + (hits ? takenHits(tr.before, tr.doc, hits) : 0)
  if (hits && !count) return null
  const next = Object.entries(storesOf(now)).filter(([place]) => !edited.includes(place))
  const source = (file.doc!.sources ??= [was]).push(now) - 1
  installDocsStores(
    file,
    Object.assign(captureDocsStores(file), { source }, ...next.map(([, stores]) => stores)),
  )
  return { tr, count }
}

/**
 * The transaction with the change of the stores in it, so that one Undo takes all back; none if
 * they were edited meanwhile.
 */
export async function asOneStep(
  file: () => FileActionContext,
  change: (draft: FileActionContext) => Promise<Transaction | null>,
): Promise<Transaction | undefined> {
  const draft = draftDocsContext(file(), file().editor!)
  const before = draft.snapshot()
  const tr = await change(draft.context)
  // edited while the file was read: the places stay as they are, and are named
  if (!tr || !equalStoreValue(before, captureDocsStores(file()))) return undefined
  return tr.step(new DocsStoreStep({ before, after: draft.snapshot() }))
}
