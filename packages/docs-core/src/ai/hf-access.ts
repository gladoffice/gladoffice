// SPDX-License-Identifier: Apache-2.0
// set_header_footer against the section model, shared by the app and the CLI
// (docs/spec/docs-shared-agent.md, Header/footer formatting, Sections).
import type { HeaderFooter, HfParagraph } from '@gladoffice/docx-engine'
import {
  hfCommit,
  resolveHf,
  withHfLink,
  type HfKind,
  type HfSectionState,
  type HfView,
} from '../editor/hf-sections'
import {
  applyHfText,
  hfEditText,
  hfParasOf,
  hfPictureSize,
  type HfTextStyle,
} from '../editor/hf-text'
export { dateLang } from '../editor/hf-text'
import type { FindPlace } from './ops'
import type { AiHfState } from './protocol'

export interface HfRequest {
  kind: HfKind
  view: HfView
  text?: string
  format?: HfTextStyle
  section?: number
  linkToPrevious?: boolean
  /** with view first/even: switch that variant off */
  off?: boolean
  /** a picture to add as its own line (the host has read the bytes) */
  picture?: HfPicture
}

export interface HfPicture {
  base64: string
  mime: 'image/png' | 'image/jpeg' | 'image/gif'
  widthPx: number
  heightPx: number
}

/** a model's `picture` (read by the host from `image`): undefined when absent, null when not a
 *  png, jpg or gif with a size; only the four fields, so nothing else reaches the saved part */
export function hfPictureInput(value: unknown): HfPicture | undefined | null {
  if (value === undefined) return undefined
  const p = value as Partial<HfPicture> | null
  if (
    typeof p?.base64 !== 'string' ||
    !['image/png', 'image/jpeg', 'image/gif'].includes(p.mime as string) ||
    !(Number(p.widthPx) > 0 && Number.isFinite(p.widthPx)) ||
    !(Number(p.heightPx) > 0 && Number.isFinite(p.heightPx))
  )
    return null
  return { base64: p.base64, mime: p.mime!, widthPx: p.widthPx!, heightPx: p.heightPx! }
}

/** A host's pending header/footer state: the app's file stores, or the CLI's side state. */
export interface HfStore {
  state(): HfSectionState
  setEdits(edits: Record<string, HeaderFooter>): void
  setLinks(links: Record<string, true>): void
  variantOn(view: 'first' | 'even'): boolean
  setVariant(view: 'first' | 'even', on: boolean): void
  /** the language of the dates written into a part (dateLang) */
  lang?(): string | undefined
}

// a header goes to the first section and a footer to the last unless a section is named
const defaultSection = (kind: HfKind, count: number) =>
  kind === 'header' ? 0 : Math.max(0, count - 1)

export function readHf(store: HfStore): AiHfState {
  const state = store.state()
  const text = (kind: HfKind, view: HfView) => {
    const value = resolveHf(state, defaultSection(kind, state.sections.length), kind, view).value
    return value ? hfEditText(value) : ''
  }
  const titlePg = store.variantOn('first')
  const evenOddHf = store.variantOn('even')
  return {
    header: text('header', 'default'),
    footer: text('footer', 'default'),
    headerFirst: titlePg ? text('header', 'first') : null,
    footerFirst: titlePg ? text('footer', 'first') : null,
    headerEven: evenOddHf ? text('header', 'even') : null,
    footerEven: evenOddHf ? text('footer', 'even') : null,
    titlePg,
    evenOddHf,
    multiSection: state.sections.length > 1,
  }
}

/** Every header and footer the document holds, each section's own, for findReplace's answer. */
export function hfTexts(store: HfStore, numbers?: readonly number[]): FindPlace[] {
  const state = store.state()
  const count = Math.max(1, state.sections.length)
  return Array.from({ length: count }, (_, si) =>
    (['header', 'footer'] as const).flatMap((kind) =>
      (['default', 'first', 'even'] as const).flatMap((view) => {
        const { value, owner } = resolveHf(state, si, kind, view)
        if (!value || owner !== si) return []
        const name = view === 'default' ? kind : `${view}-page ${kind}`
        const section = count > 1 ? ` of section ${numbers?.[si] ?? si}` : ''
        return [{ name: name + section, text: hfEditText(value) }]
      }),
    ),
  ).flat()
}

/** Applies one set_header_footer request; returns an error message, or null. */
export function setHf(store: HfStore, req: HfRequest): string | null {
  const { kind, view } = req
  const count = store.state().sections.length
  const last = Math.max(0, count - 1)
  const si = req.section ?? defaultSection(kind, count)
  if (si < 0 || si > last) return `section must be 0-${last}`
  // the first-page flag the hosts keep is the last section's; an earlier section has its own
  const ownsFlag = view === 'even' || (req.off ? (req.section ?? last) : si) === last
  if (req.off) {
    if (view === 'default') return 'off needs view "first" or "even"'
    if (!ownsFlag) return `use set_page_setup { section, titlePg: false }`
    store.setVariant(view, false)
    return null
  }
  // nothing reaches the store before the whole request is accepted
  let state = store.state()
  const write = () => {
    if (req.linkToPrevious !== undefined) store.setLinks(state.links)
    store.setEdits(state.edits)
  }
  if (req.linkToPrevious !== undefined) {
    const next = withHfLink(state, si, kind, view, req.linkToPrevious)
    if (!next) return 'linkToPrevious needs a section after the first'
    state = { ...state, ...next }
  }
  if (req.text === undefined && !req.picture) {
    if (req.linkToPrevious !== undefined) write()
    return null
  }
  const current = resolveHf(state, si, kind, view).value
  let next =
    req.text === undefined
      ? (current ?? { text: '' })
      : applyHfText(current, req.text, req.format, store.lang?.())
  const tracked = (p: HfParagraph) => p.runs.some((r) => r.ins || r.del || r.rPrChange)
  const lost = current?.paras?.find((p) => (p.locked || tracked(p)) && !next.paras?.includes(p))
  if (lost) {
    const line = JSON.stringify(hfEditText({ text: '', paras: [lost] }))
    return tracked(lost)
      ? `the line ${line} holds tracked changes an edit would lose: keep that line as it is, at its place, without format, or settle them first (accept_changes or reject_changes with all: true)`
      : `the line ${line} holds a field or drawing an edit would lose: keep that line as it is, at its place, without format`
  }
  if (req.picture) next = withPicture(next, req.picture, req.format?.align)
  const commit = hfCommit(state, si, kind, view, next)
  if (!commit) return 'The header/footer section no longer exists.'
  state = { ...state, edits: commit(state.edits) }
  write()
  if (view !== 'default' && ownsFlag && !store.variantOn(view)) store.setVariant(view, true)
  return null
}

/** the picture as its own line at the end of the strip (hf-text.ts keeps it out of the text) */
export function withPicture(
  value: HeaderFooter,
  picture: HfPicture,
  align: HfParagraph['align'] = 'center',
): HeaderFooter {
  const { widthPx, heightPx } = hfPictureSize(picture.widthPx, picture.heightPx)
  const newImage = { ...picture, widthPx, heightPx }
  const dataUrl = `data:${picture.mime};base64,${picture.base64}`
  const run = { text: '', image: { dataUrl, widthPx, heightPx, xml: '', newImage } }
  return { ...value, paras: [...hfParasOf(value), { align, runs: [run] }] }
}
