// SPDX-License-Identifier: Apache-2.0
import { readSections, readSectionSettings, type ParsedDocFull } from '@gladoffice/docx-engine'
import { pmDocOptions } from '@gladoffice/docs-core/editor/convert'
import { hfDocStrips, trailingTitlePg } from '@gladoffice/docs-core/editor/hf-sections'
import {
  editedInText,
  holdsElsewhere,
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

/**
 * Settles the changes the editor does not list, in the places the session has not edited: in the
 * file's source and in the stores of `file`, and in the text by the transaction it gives.
 */
export async function settleElsewhere(
  file: FileActionContext,
  mode: 'accept' | 'reject',
): Promise<Transaction | null> {
  const was = sourceOf(file)
  if (!was || !holdsElsewhere(was)) return null
  const inText = editedInText(file.editor!.state.doc)
  const edited = Object.entries(storesOf(was)).flatMap(([place, stores]) =>
    !inText.includes(place) &&
    Object.entries(stores).every(([key, value]) =>
      equalStoreValue(file[key as keyof FileActionContext], value),
    )
      ? []
      : [place],
  )
  const { settleOutside } = await import('./engine-on-use')
  const bytes = await settleOutside(was.internal.originalBytes, mode, edited.join(' '))
  if (!bytes) return null
  const now = await parseDocxOffThread(bytes, { owned: true })
  const next = Object.entries(storesOf(now)).filter(([place]) => !edited.includes(place))
  const source = (file.doc!.sources ??= [was]).push(now) - 1
  installDocsStores(
    file,
    Object.assign(captureDocsStores(file), { source }, ...next.map(([, stores]) => stores)),
  )
  return takeSettled(file.editor!.state.tr, was, now, mode, pmDocOptions)
}

/** For Accept All itself, which goes on from this transaction, so that one Undo takes all back. */
export async function settledElsewhere(
  file: { readonly current: FileActionContext },
  mode: 'accept' | 'reject',
): Promise<Transaction | undefined> {
  const draft = draftDocsContext(file.current, file.current.editor!)
  const before = draft.snapshot()
  const tr = await settleElsewhere(draft.context, mode)
  // edited while the file was read: the changes stay, and are named
  if (!tr || !equalStoreValue(before, captureDocsStores(file.current))) return undefined
  return tr.step(new DocsStoreStep({ before, after: draft.snapshot() }))
}
