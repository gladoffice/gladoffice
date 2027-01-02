// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { PmDocSource, PmNode } from './editor/convert'
import { SLICE_BUDGET_MS } from './slice-budget'

/**
 * Word-style progressive open for large documents.
 *
 * Mounting a 60-page document in one setContent keeps the "Opening…" screen up
 * until the whole ProseMirror DOM is built and laid out — the dominant share of
 * cold-open time. Instead, mount enough blocks to overfill the first screens,
 * let the browser paint them, then append the tail in frame-sized chunks while
 * the user already reads page 1 (the page count in the status bar grows as the
 * tail streams in, like Word's background pagination). A chunk holds as many
 * blocks as fit the slice budget at the cost per block measured on the previous
 * mount, and its blocks are converted only then (docs/spec/docs-document-runtime.md,
 * Progressive open).
 *
 * While the tail streams the document is incomplete, so:
 * - the editor stays editable except at the append boundary (the streaming
 *   tail guard refuses edits in or after the last mounted block),
 * - saves must wait on waitForFullContent() — a mid-stream save would
 *   serialize, and write to disk, a truncated document,
 * - appends bypass undo history and restore the dirty flag, so streaming is
 *   not an edit; history resets once the tail lands unless the user edited
 *   meanwhile (their undo stack must survive).
 */
export interface PhasedContentHost {
  /** Stable editor view; omitted only by legacy standalone callers. */
  owner?: object
  /** full replace (Tiptap setContent) */
  setContent(doc: PmNode): void
  /** append top-level nodes at the document end, outside undo history */
  appendNodes(nodes: PmNode[]): void
  isDestroyed(): boolean
  resetHistory(): void
  /** read-only + save-gate flag while the tail streams */
  setLoading(loading: boolean): void
  getDirty(): boolean
  setDirty(dirty: boolean): void
}

/** dispatched on document once a streamed tail has fully landed (layout
 *  measurers skip the tail's chunks and measure the whole document once) */
export const PHASED_CONTENT_SETTLED_EVENT = 'gladoffice:phased-content-settled'

/** blocks in the first synchronous mount: overfills the first screens at any zoom */
export const PHASE1_BLOCKS = 64
/** a streamed chunk holds at least this many blocks, however slow they are, so it progresses */
export const PHASE_CHUNK_MIN_BLOCKS = 8
/** nor less than this part of the blocks already there: each chunk walks and lays out the document
 *  around it, so chunks of one size would cost the square of a long document */
const PHASE_CHUNK_MIN_PART = 1 / 32
/** and at most this many: the browser lays the chunk out after the measured task */
export const PHASE_CHUNK_MAX_BLOCKS = 512
/** documents at or below this many top-level blocks mount in one pass as before */
export const PHASED_MIN_BLOCKS = 192

interface StreamState {
  token: number
  settled: Promise<void>
  cancelPending: (() => void) | null
}
const legacyOwner = {}
const streams = new WeakMap<object, StreamState>()
const pendingStreams = new Set<StreamState>()
function streamFor(owner: object = legacyOwner): StreamState {
  let state = streams.get(owner)
  if (!state) {
    state = { token: 0, settled: Promise.resolve(), cancelPending: null }
    streams.set(owner, state)
  }
  return state
}
/** owners whose content still misses a paste (docs/spec/docs-native-clipboard.md, Loading) */
const held = new WeakMap<object, { done: Promise<void>; late: () => void }>()
/** the longest a waiting paste holds a save, an export or a recovery copy */
const HOLD_LIMIT_MS = 5000
/** The owner's content is incomplete until the returned function is called, by `late` at the limit. */
export function holdContent(owner: object, late: () => void): () => void {
  let release!: () => void
  held.set(owner, { done: new Promise((resolve) => (release = resolve)), late })
  return () => {
    held.delete(owner)
    release()
  }
}
export const isContentHeld = (owner: object | undefined) => !!owner && held.has(owner)

/** Resolves the owning stream and its waiting pastes, or every active stream for legacy callers. */
export function waitForFullContent(owner?: object): Promise<void> {
  if (owner)
    return streamFor(owner).settled.then(() => {
      const paste = held.get(owner)
      const timer = paste && setTimeout(paste.late, HOLD_LIMIT_MS)
      return paste?.done.then(() => clearTimeout(timer))
    })
  return Promise.all([...pendingStreams].map((stream) => stream.settled)).then(() => {})
}
/** A legacy unscoped stream retains the original guard behavior. */
export function isPhasedContentPending(owner?: object): boolean {
  if (owner) return streamFor(owner).cancelPending !== null || streamFor().cancelPending !== null
  return pendingStreams.size > 0
}
/** Any full replacement cancels only its owning stream. No owner cancels all. */
export function cancelPhasedContent(owner?: object): void {
  const targets = owner ? [streamFor(owner)] : [...pendingStreams, streamFor()]
  for (const state of targets) {
    state.token++
    state.cancelPending?.()
    state.cancelPending = null
    pendingStreams.delete(state)
  }
}

/**
 * Double-rAF: the browser paints the previous mount between the two callbacks.
 * A timer races the frames: a background tab (a hidden shell view keeps
 * document.hidden false but is handed about one frame a second) would
 * otherwise stretch a long open into hours, one chunk per second.
 */
export const PAINTED_FRAME_FALLBACK_MS = 80
const nextPaintedFrame = (cb: () => void): void => {
  let done = false
  let raf2 = 0
  const fire = (): void => {
    if (done) return
    done = true
    clearTimeout(timer)
    cancelAnimationFrame(raf1)
    cancelAnimationFrame(raf2)
    cb()
  }
  const raf1 = requestAnimationFrame(() => {
    raf2 = requestAnimationFrame(fire)
  })
  const timer = setTimeout(fire, PAINTED_FRAME_FALLBACK_MS)
}

/** a whole document as a source that hands out slices of its content */
function sourceOf(doc: PmNode | PmDocSource): PmDocSource {
  if ('nodes' in doc) return doc
  const content = doc.content ?? []
  return { size: content.length, nodes: (from, to) => content.slice(from, to), doc: () => doc }
}

/** blocks that fit the slice budget at `msPerBlock`, behind `mounted` blocks */
function chunkSize(msPerBlock: number, mounted: number): number {
  const fit = msPerBlock > 0 ? Math.floor(SLICE_BUDGET_MS / msPerBlock) : PHASE_CHUNK_MAX_BLOCKS
  const least = Math.max(PHASE_CHUNK_MIN_BLOCKS, Math.floor(mounted * PHASE_CHUNK_MIN_PART))
  return Math.min(PHASE_CHUNK_MAX_BLOCKS, Math.max(least, fit))
}

export function setContentPhased(
  host: PhasedContentHost,
  doc: PmNode | PmDocSource,
  schedule: (cb: () => void) => void = nextPaintedFrame,
  now: () => number = () => performance.now(),
): void {
  const owner = host.owner ?? legacyOwner
  const stream = streamFor(owner)
  cancelPhasedContent(owner)
  const source = sourceOf(doc)
  const total = source.size
  const my = ++stream.token
  if (total <= PHASED_MIN_BLOCKS) {
    host.setContent(source.doc())
    return
  }
  const start = now()
  host.setContent({ type: 'doc', content: source.nodes(0, PHASE1_BLOCKS) })
  let size = chunkSize((now() - start) / PHASE1_BLOCKS, PHASE1_BLOCKS)
  let settle!: () => void
  stream.settled = new Promise<void>((resolve) => (settle = resolve))
  host.setLoading(true)
  pendingStreams.add(stream)
  stream.cancelPending = () => {
    host.setLoading(false)
    settle()
  }
  let index = PHASE1_BLOCKS
  // a refused chunk remounted the whole document: whatever the user typed
  // before is gone with it, and an undo must not bring the truncated
  // pre-remount document back
  let remounted = false
  const finish = () => {
    if (my !== stream.token) return
    // still "pending" through the history reset: it re-creates the plugin
    // views, whose constructors would otherwise measure the whole document
    // once before the settled event asks for the same pass again
    if (!host.isDestroyed() && (remounted || !host.getDirty())) host.resetHistory()
    stream.cancelPending = null
    pendingStreams.delete(stream)
    host.setLoading(false)
    settle()
    if (typeof document !== 'undefined')
      document.dispatchEvent(new Event(PHASED_CONTENT_SETTLED_EVENT))
  }
  const appendChunk = () => {
    if (my !== stream.token) return
    if (host.isDestroyed()) return finish()
    const t0 = now()
    const end = Math.min(total, index + size)
    const chunk = source.nodes(index, end)
    const wasDirty = host.getDirty()
    try {
      host.appendNodes(chunk)
    } catch {
      // a refused chunk falls back to the one-pass mount instead of leaving the file truncated
      remounted = true
      try {
        host.setContent(source.doc())
      } catch {
        /* same failure as the one-pass path */
      }
      host.setDirty(wasDirty)
      return finish()
    }
    host.setDirty(wasDirty)
    size = chunkSize((now() - t0) / (end - index), end)
    index = end
    if (index < total) schedule(appendChunk)
    else finish()
  }
  schedule(appendChunk)
}
