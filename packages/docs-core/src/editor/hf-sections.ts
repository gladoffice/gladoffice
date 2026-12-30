// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * The header/footer model every consumer shares (canvas strips, page gaps,
 * pagination heights, print preview, the AI tool, the save path).
 *
 * A section is identified by its break paragraph (lastBlockIndex): positions
 * shift when breaks are inserted or deleted, the paragraph does not. Per
 * (section, kind, variant) the pending state is one of:
 *   - an own part with pending content   → `edits[editKey(...)]`
 *   - an own part deleted (Link to Previous switched on) → `links[linkKey(...)]`
 *   - nothing pending → the parsed reference decides
 * A section with no own part inherits the nearest earlier section's (Word).
 * The part before a new break shows the strip of the part after it (`homeOf`): Word copies the
 * section, so both parts name one header; here it is written once, with the section that stays.
 * Link to Previous tells them apart: the break then holds the strip of the part before it.
 * Sections referencing the same parsed part show one another's pending edit,
 * since the save rewrites that shared part; a copy made by Link to Previous off
 * is saved into a new part, so it is no one else's. No section is special-cased.
 */
import {
  readSections,
  type HeaderFooter,
  type HfImage,
  type HfPartInfo,
  type ParsedDocFull,
  type SectionInfo,
} from '@gladoffice/docx-engine'
import type { TextSection } from './sections-in-text'

/** first-page / even-page header & footer variants */
export type HfVariantKey = 'headerFirst' | 'footerFirst' | 'headerEven' | 'footerEven'
export type HfVariantsState = Record<HfVariantKey, HeaderFooter | null>
export type HfView = 'default' | 'first' | 'even'

export function hfFromPart(part: HfPartInfo | null | undefined): HeaderFooter | null {
  // image-only parts (logo headers/footers) are not empty — the canvas path
  // (hfHasVisibleContent) already counts images; keep both checks aligned
  if (
    !part ||
    (!part.text && !part.hasPageNumber && part.paras.length === 0 && !part.images?.length)
  )
    return null
  return {
    text: part.text,
    pageNumber: part.hasPageNumber,
    paras: part.paras.length > 0 ? part.paras : undefined,
  }
}

export type HfKind = 'header' | 'footer'

/** parsed document-level strips: what a lone section without references shows */
export interface HfDocStrips {
  header: HeaderFooter | null
  footer: HeaderFooter | null
  variants: HfVariantsState
}

export function hfDocStrips(parsed: ParsedDocFull): HfDocStrips {
  const strip = (text?: string | null, number?: boolean, paras?: HfPartInfo['paras'] | null) =>
    hfFromPart({ text: text ?? '', hasPageNumber: !!number, paras: paras ?? [] })
  return {
    header: strip(parsed.headerText, parsed.headerHasPageNumber, parsed.headerParas),
    footer: strip(parsed.footerText, parsed.footerHasPageNumber, parsed.footerParas),
    variants: {
      headerFirst: hfFromPart(parsed.headerFirst),
      footerFirst: hfFromPart(parsed.footerFirst),
      headerEven: hfFromPart(parsed.headerEven),
      footerEven: hfFromPart(parsed.footerEven),
    },
  }
}

export interface HfParsedParts {
  headerImages?: HfImage[] | null
  footerImages?: HfImage[] | null
  headerFirst?: { images?: HfImage[] } | null
  footerFirst?: { images?: HfImage[] } | null
  headerEven?: { images?: HfImage[] } | null
  footerEven?: { images?: HfImage[] } | null
  hfParts?: Record<string, HfPartInfo>
}

/** what is pending for the sections' own strips */
export interface HfStrips {
  /** pending own-part content, keyed by editKey */
  edits: Record<string, HeaderFooter>
  /** own part deleted (Link to Previous), keyed by linkKey */
  links: Record<string, true>
}

export interface HfSectionState extends HfStrips {
  sections: TextSection[]
  docStrips?: HfDocStrips | null
  parsed?: HfParsedParts | null
}

export interface HfResolved {
  value: HeaderFooter | null
  images?: HfImage[]
  /** section whose part is shown; an edit of this strip writes there */
  owner: number
}

interface HfCommitTarget {
  /** editKey of the owner's own part */
  key: string
  owner: number
}

function variantKey(kind: HfKind, variant: Exclude<HfView, 'default'>): HfVariantKey {
  return `${kind}${variant === 'first' ? 'First' : 'Even'}`
}

export function editKey(sectionEnd: number, kind: HfKind, variant: HfView): string {
  return variant === 'default' ? `${sectionEnd}:${kind}` : `${sectionEnd}:${kind}:${variant}`
}

/** @alias the same key, read as "own part deleted" */
export const linkKey = editKey

export function parseEditKey(key: string): {
  sectionEnd: number
  kind: HfKind
  variant: HfView
} {
  const [end, kind, variant] = key.split(':')
  return {
    sectionEnd: Number(end),
    kind: kind as HfKind,
    variant: (variant as HfView) ?? 'default',
  }
}

function refOf(sec: SectionInfo | undefined, kind: HfKind, variant: HfView): string | undefined {
  return sec ? (kind === 'header' ? sec.headerRefs : sec.footerRefs)[variant] : undefined
}

function docStrip(strips: HfDocStrips | null | undefined, kind: HfKind, variant: HfView) {
  if (!strips) return null
  return variant === 'default' ? strips[kind] : strips.variants[variantKey(kind, variant)]
}

function docImages(
  parsed: HfParsedParts | null | undefined,
  kind: HfKind,
  variant: HfView,
): HfImage[] | undefined {
  if (!parsed) return undefined
  if (variant === 'default')
    return (kind === 'header' ? parsed.headerImages : parsed.footerImages) ?? undefined
  const part =
    variant === 'first'
      ? kind === 'header'
        ? parsed.headerFirst
        : parsed.footerFirst
      : kind === 'header'
        ? parsed.headerEven
        : parsed.footerEven
  return part?.images ?? undefined
}

/** the section whose strip section `si` shows as its own */
function homeOf(state: HfSectionState, si: number, kind: HfKind, variant: HfView): number {
  const sec = state.sections[si]
  if (!sec?.pendingBreak) return si
  const key = editKey(sec.lastBlockIndex, kind, variant)
  return key in state.edits || key in state.links ? si : homeOf(state, si + 1, kind, variant)
}

/** the state with the strips the new breaks hold among the stores' edits and links */
export function withStrips(state: HfSectionState): HfSectionState {
  const edits = { ...state.edits }
  const links = { ...state.links }
  for (const { lastBlockIndex, strips = {} } of state.sections)
    for (const [slot, strip] of Object.entries(strips)) {
      if (strip) edits[`${lastBlockIndex}:${slot}`] = strip
      else links[`${lastBlockIndex}:${slot}`] = true
    }
  return { ...state, edits, links }
}

/**
 * pending edit of the parsed part `rId`, made on any section that references it; a copy
 * (`sourcePart`) is saved into a part of its own, so it is not that part's edit
 */
function pendingForRef(
  state: HfSectionState,
  kind: HfKind,
  variant: HfView,
  rId: string,
): HeaderFooter | undefined {
  for (const sec of state.sections) {
    if (refOf(sec, kind, variant) !== rId) continue
    if (state.links[linkKey(sec.lastBlockIndex, kind, variant)]) continue
    const edited = state.edits[editKey(sec.lastBlockIndex, kind, variant)]
    if (edited && !edited.sourcePart) return edited
  }
  return undefined
}

/** edit keys of the other sections whose reference names the same part as section `si`'s */
function sharedPartKeys(
  state: HfSectionState,
  si: number,
  kind: HfKind,
  variant: HfView,
): string[] {
  // a pending copy (relinked, then unlinked) is saved into its own part, shared with no one
  const copy = (sec: SectionInfo | undefined) =>
    !!sec && state.edits[editKey(sec.lastBlockIndex, kind, variant)]?.sourcePart !== undefined
  const rId = refOf(state.sections[si], kind, variant)
  if (!rId || copy(state.sections[si])) return []
  return state.sections
    .filter((sec, j) => j !== si && !copy(sec) && refOf(sec, kind, variant) === rId)
    .map((sec) => editKey(sec.lastBlockIndex, kind, variant))
}

/**
 * The pending edits after writing `next` to `key`. Sections sharing the part are written once
 * on save, so the newest edit is the only one kept. An unlinked copy keeps naming the part it
 * was copied from: a strip rebuilt from its text has no `sourcePart`, and that part still
 * supplies the pictures and tables the save keeps.
 */
function hfCommitEdits(
  edits: Record<string, HeaderFooter>,
  key: string,
  shared: readonly string[],
  next: HeaderFooter,
): Record<string, HeaderFooter> {
  const sourcePart = next.sourcePart ?? edits[key]?.sourcePart
  const out = { ...edits }
  for (const k of shared) delete out[k]
  out[key] = sourcePart ? { ...next, sourcePart } : next
  return out
}

/**
 * Different First Page as the hosts keep it: the last section's flag, the one the save
 * writes (`parsed.titlePg` is the first flag anywhere in the document)
 */
export function trailingTitlePg(parsed: ParsedDocFull): boolean {
  return readSections(parsed).at(-1)?.titlePg ?? parsed.titlePg ?? false
}

/** the section's own strip; undefined = it has none and inherits, or shows its home's */
export function ownHf(
  state: HfSectionState,
  si: number,
  kind: HfKind,
  variant: HfView,
): { value: HeaderFooter | null; images?: HfImage[] } | undefined {
  const sec = state.sections[si]
  const single = state.sections.filter((s) => !s.pendingBreak).length <= 1
  if ((!sec && !single) || homeOf(state, si, kind, variant) !== si) return undefined
  if (sec && state.links[linkKey(sec.lastBlockIndex, kind, variant)]) return undefined
  const rId = refOf(sec, kind, variant)
  const parts = state.parsed?.hfParts
  const images = rId
    ? parts?.[rId]?.images
    : single
      ? docImages(state.parsed, kind, variant)
      : undefined
  const own = sec ? state.edits[editKey(sec.lastBlockIndex, kind, variant)] : undefined
  // a copy made by Link to Previous off shows the pictures of the part it copies, not those of
  // a part the section named before it was relinked
  if (own) return { value: own, images: own.sourcePart ? parts?.[own.sourcePart]?.images : images }
  if (rId) {
    const shared = pendingForRef(state, kind, variant, rId)
    return { value: shared ?? hfFromPart(parts?.[rId]), images }
  }
  // a lone section carries the document-level parse (no reference to look up)
  return single ? { value: docStrip(state.docStrips, kind, variant), images } : undefined
}

/** the strip a page of section `si` shows, following inheritance */
export function resolveHf(
  state: HfSectionState,
  si: number,
  kind: HfKind,
  variant: HfView,
): HfResolved {
  const start = Math.min(si, Math.max(0, state.sections.length - 1))
  for (let j = homeOf(state, start, kind, variant); j >= 0; j--) {
    const own = ownHf(state, j, kind, variant)
    if (own) return { ...own, owner: j }
  }
  // linked all the way up: what is written is the first section's, and shows in all of them
  return { value: null, owner: homeOf(state, 0, kind, variant) }
}

/** Word's Link to Previous state; null when there is no previous section */
export function hfLinked(
  state: HfSectionState,
  si: number,
  kind: HfKind,
  variant: HfView,
): boolean | null {
  if (si <= 0 || state.sections.length <= 1) return null
  const home = homeOf(state, si, kind, variant)
  // cut from the part before it, whose strip it then shares
  if (homeOf(state, si - 1, kind, variant) === home) return true
  return ownHf(state, home, kind, variant) === undefined
}

/**
 * Where an edit made on section `si`'s strip lands: the owning section's own
 * part (linked sections write through, like Word). `ownerAtOpen` refuses a write
 * whose owner moved to an earlier section since the editor opened — Link to
 * Previous switched on under an open editor must not overwrite the strip it
 * reconnects to.
 */
export function hfCommitTarget(
  state: HfSectionState,
  si: number,
  kind: HfKind,
  variant: HfView,
  ownerAtOpen?: number,
): HfCommitTarget | null {
  const { owner } = resolveHf(state, si, kind, variant)
  if (ownerAtOpen !== undefined && owner !== ownerAtOpen && owner !== si) return null
  const sec = state.sections[owner]
  if (!sec) return null
  return { key: editKey(sec.lastBlockIndex, kind, variant), owner }
}

/**
 * The pending-edit update for writing `next` to section `si`'s strip, or null when
 * `hfCommitTarget` refuses it: the app's strip editor and `set_header_footer` both commit
 * this way. A function of the edits so two commits in one turn both land.
 */
export function hfCommit(
  state: HfSectionState,
  si: number,
  kind: HfKind,
  variant: HfView,
  next: HeaderFooter,
  ownerAtOpen?: number,
): ((edits: Record<string, HeaderFooter>) => Record<string, HeaderFooter>) | null {
  const target = hfCommitTarget(state, si, kind, variant, ownerAtOpen)
  if (!target) return null
  const shared = sharedPartKeys(state, target.owner, kind, variant)
  return (edits) => hfCommitEdits(edits, target.key, shared, next)
}

/**
 * Link to Previous: on = delete the section's own part (its pending edit goes
 * with it; the part it now inherits is untouched); off = the inherited part is
 * copied whole into the section's own part, as Word does (`sourcePart`: the save
 * starts from that part's XML and relationships, in a new part even when the section
 * still names one). Between the two parts of a new break: off gives the part before a copy (a
 * link when it inherits), on gives the part after what the part before has.
 */
export function withHfLink(
  state: HfSectionState,
  si: number,
  kind: HfKind,
  variant: HfView,
  on: boolean,
): HfStrips | null {
  if (!state.sections[si] || si === 0) return null
  const at = homeOf(state, si, kind, variant)
  const before = homeOf(state, si - 1, kind, variant)
  const key = editKey(state.sections[at]!.lastBlockIndex, kind, variant)
  const previous = editKey(state.sections[si - 1]!.lastBlockIndex, kind, variant)
  const own = ownHf(state, at, kind, variant)
  const edits = { ...state.edits }
  const links = { ...state.links }
  // as it is already; unlinked, a copy would split a part shared with others
  if (on ? before === at : before !== at && own) return state
  if (on) {
    delete edits[key]
    links[key] = true
    if (state.sections[si - 1]!.pendingBreak) {
      if (state.edits[previous]) {
        edits[key] = state.edits[previous]
        delete links[key]
      }
      delete edits[previous]
      delete links[previous]
    }
    return { edits, links }
  }
  const { value, owner } = resolveHf(state, at, kind, variant)
  // an unsaved copy names the part it came from; the owner's own reference may be the part
  // it was relinked away from
  const sourcePart = value?.sourcePart ?? refOf(state.sections[owner], kind, variant)
  const copy = { ...(value ?? { text: '' }), ...(sourcePart ? { sourcePart } : {}) }
  if (before === at) {
    if (own) edits[previous] = copy
    else if (si === 1) edits[previous] = { text: '' }
    else links[previous] = true
  }
  // the empty strip of a file's one section is in no part yet
  if (!own?.value) {
    edits[key] = copy
    delete links[key]
  }
  return { edits, links }
}

interface HfSaveOptions {
  sectionHf?: Array<{
    lastBlockIndex: number
    kind: HfKind
    variant: Exclude<HfView, 'default'> | 'default'
    hf: HeaderFooter
  }>
  sectionHfUnlink?: Array<{
    lastBlockIndex: number
    kind: HfKind
    variant: Exclude<HfView, 'default'> | 'default'
  }>
  header?: HeaderFooter
  footer?: HeaderFooter
  headerFirst?: HeaderFooter
  footerFirst?: HeaderFooter
  headerEven?: HeaderFooter
  footerEven?: HeaderFooter
}

/**
 * The engine's save options for the pending state. The final section's parts
 * go through the trailing-sectPr options (they also carry the watermark and
 * the first/even parts); every other section through `sectionHf`, keyed by
 * its break paragraph. Deleted own parts drop their references.
 * A strip that parts cut from one section share goes to the first of them, as Word writes it,
 * and the rest are linked to it: a new part, or the reference to the file's own, whose tags
 * `refs` takes by the end of that section.
 */
export function hfSaveOptions(
  state: HfSectionState,
  refs = new Map<number, string>(),
): HfSaveOptions {
  const out: HfSaveOptions = {}
  const last = state.sections[state.sections.length - 1]
  const lastEnd = last?.lastBlockIndex
  const edits = { ...state.edits }
  const unlinked = new Set(Object.keys(state.links))
  state.sections.forEach((sec, si) => {
    for (const kind of ['header', 'footer'] as const)
      for (const variant of ['default', 'first', 'even'] as const) {
        const home = homeOf(state, si, kind, variant)
        if (home === si || (si > 0 && homeOf(state, si - 1, kind, variant) === home)) continue
        const end = sec.lastBlockIndex
        const key = editKey(state.sections[home]!.lastBlockIndex, kind, variant)
        const rId = refOf(state.sections[home], kind, variant)
        const edit = edits[key]
        if (state.links[key] || (!rId && !edit)) continue
        unlinked.add(key)
        if (rId && !edit?.sourcePart) {
          const tag = `<w:${kind}Reference w:type="${variant}" r:id="${rId}"/>`
          refs.set(end, (refs.get(end) ?? '') + tag)
        } else {
          edits[editKey(end, kind, variant)] = edit!
          delete edits[key]
        }
      }
  })
  const sectionHf: NonNullable<HfSaveOptions['sectionHf']> = []
  for (const [key, hf] of Object.entries(edits)) {
    const { sectionEnd, kind, variant } = parseEditKey(key)
    if (state.links[key]) continue
    if (sectionEnd === lastEnd) {
      const slot =
        variant === 'default' ? kind : (`${kind}${variant === 'first' ? 'First' : 'Even'}` as const)
      out[slot] = hf
    } else sectionHf.push({ lastBlockIndex: sectionEnd, kind, variant, hf })
  }
  if (sectionHf.length) out.sectionHf = sectionHf
  const unlink = [...unlinked].flatMap((key) => {
    const { sectionEnd, kind, variant } = parseEditKey(key)
    // a new section names no part
    return sectionEnd < 0 ? [] : [{ lastBlockIndex: sectionEnd, kind, variant }]
  })
  if (unlink.length) out.sectionHfUnlink = unlink
  return out
}
