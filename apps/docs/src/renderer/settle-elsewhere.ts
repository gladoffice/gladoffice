// SPDX-License-Identifier: Apache-2.0
import {
  readSections,
  readSectionSettings,
  type ParsedDocFull,
  type settleOutside,
} from '@gladoffice/docx-engine'
import { pmDocOptions } from '@gladoffice/docs-core/editor/convert'
import { hfDocStrips, trailingTitlePg } from '@gladoffice/docs-core/editor/hf-sections'
import {
  editedInText,
  heldWhole,
  holdsElsewhere,
  takeSettled,
} from '@gladoffice/docs-core/editor/settle-elsewhere'
import type { Transaction } from '@tiptap/pm/state'
import {
  captureDocsStores,
  DocsStoreStep,
  draftDocsContext,
  equalStoreValue,
  installDocsStoreHistory,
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
  const done = await rewriteElsewhere(file, mode, (bytes, kept) =>
    settleOutside(bytes, mode, kept, heldWhole(was, file.editor!.state.doc)),
  )
  return done && done.tr
}

/**
 * Changes the places outside the text that the session has not edited: in the file's source and in
 * the stores of `file`, and in the text by the transaction it gives. `mode`: the changes are settled.
 */
export async function rewriteElsewhere(
  file: FileActionContext,
  mode: 'accept' | 'reject' | null,
  rewrite: (bytes: Uint8Array, kept: string) => ReturnType<typeof settleOutside>,
): Promise<{ tr: Transaction; count: number } | null> {
  const was = sourceOf(file)
  if (!was) return null
  const inText = editedInText(file.editor!.state.doc)
  const edited = Object.entries(storesOf(was)).flatMap(([place, stores]) =>
    !inText.includes(place) &&
    Object.entries(stores).every(([key, value]) =>
      equalStoreValue(file[key as keyof FileActionContext], value),
    )
      ? []
      : [place],
  )
  const done = await rewrite(was.internal.originalBytes, edited.join(' '))
  if (!done) return null
  const now = await parseDocxOffThread(done.bytes, { owned: true })
  const next = Object.entries(storesOf(now)).filter(([place]) => !edited.includes(place))
  const source = (file.doc!.sources ??= [was]).push(now) - 1
  installDocsStores(
    file,
    Object.assign(captureDocsStores(file), { source }, ...next.map(([, stores]) => stores)),
  )
  const tr = takeSettled(file.editor!.state.tr, was, now, mode, pmDocOptions)
  return { tr, count: done.count }
}

/**
 * The transaction with the change of the stores in it, so that one Undo takes all back; none if
 * they were edited meanwhile.
 */
export async function asOneStep(
  file: () => FileActionContext,
  change: (draft: FileActionContext) => Promise<Transaction | null>,
): Promise<Transaction | undefined> {
  // without it, as before the first use of an assistant, the step would change no store
  installDocsStoreHistory(file().editor!, {
    capture: () => captureDocsStores(file()),
    install: (next) => installDocsStores(file(), next),
  })
  const draft = draftDocsContext(file(), file().editor!)
  const before = draft.snapshot()
  const tr = await change(draft.context)
  // edited while the file was read: the places stay as they are, and are named
  if (!tr || !equalStoreValue(before, captureDocsStores(file()))) return undefined
  return tr.step(new DocsStoreStep({ before, after: draft.snapshot() }))
}
