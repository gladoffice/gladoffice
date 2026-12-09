// SPDX-License-Identifier: Apache-2.0
// set_header_footer against the section model, shared by the app and the CLI
// (docs/spec/docs-shared-agent.md, Header/footer formatting, Sections).
import type { HeaderFooter, HfParagraph } from '@gladoffice/docx-engine'
import {
  hfCommitTarget,
  resolveHf,
  sharedPartKeys,
  withHfLink,
  type HfKind,
  type HfSectionState,
  type HfView,
} from '../editor/hf-sections'
import { applyHfText, hfEditText, hfParasOf, type HfTextStyle } from '../editor/hf-text'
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
    if (!ownsFlag) return `use set_page_setup { section: ${si}, titlePg: false }`
    store.setVariant(view, false)
    return null
  }
  if (req.linkToPrevious !== undefined) {
    const next = withHfLink(store.state(), si, kind, view, req.linkToPrevious)
    if (!next) return 'linkToPrevious needs a section after the first'
    store.setEdits(next.edits)
    store.setLinks(next.links)
  }
  if (req.text === undefined && !req.picture) return null
  if (view !== 'default' && ownsFlag && !store.variantOn(view)) store.setVariant(view, true)
  const state = store.state()
  const target = hfCommitTarget(state, si, kind, view)
  if (!target) return 'The header/footer section no longer exists.'
  const current = resolveHf(state, si, kind, view).value
  let next =
    req.text === undefined ? (current ?? { text: '' }) : applyHfText(current, req.text, req.format)
  if (req.picture) next = withPicture(next, req.picture, req.format?.align)
  // sections sharing the part are written once on save: the newest edit is the only one kept
  const edits = { ...state.edits }
  for (const key of sharedPartKeys(state, target.owner, kind, view)) delete edits[key]
  store.setEdits({ ...edits, [target.key]: next })
  return null
}

const MAX_PICTURE_HEIGHT_PX = 64 // 48 pt: a header logo, not a page-sized picture

/** the picture as its own line at the end of the strip (hf-text.ts keeps it out of the text) */
export function withPicture(
  value: HeaderFooter,
  picture: HfPicture,
  align: HfParagraph['align'] = 'center',
): HeaderFooter {
  const scale = Math.min(1, MAX_PICTURE_HEIGHT_PX / Math.max(1, picture.heightPx))
  const widthPx = Math.max(1, Math.round(picture.widthPx * scale))
  const heightPx = Math.max(1, Math.round(picture.heightPx * scale))
  const newImage = { ...picture, widthPx, heightPx }
  const dataUrl = `data:${picture.mime};base64,${picture.base64}`
  const run = { text: '', image: { dataUrl, widthPx, heightPx, xml: '', newImage } }
  return { ...value, paras: [...hfParasOf(value), { align, runs: [run] }] }
}
