// SPDX-License-Identifier: Apache-2.0
/**
 * The Subtitle editor's state (docs/spec/subtitles.md, 9): an immutable document, its history,
 * the selected cues and the linked media. Every edit is a function of the shared package.
 */
import type { Params } from '@gladoffice/i18n'
import { COMPARED, documentEdits } from '@gladoffice/platform/document-edits'
import { checkDocument, type CueIssue } from '@gladoffice/subtitles-core/check'
import type { Cue, SubtitleDoc } from '@gladoffice/subtitles-core/document'
import {
  addCue,
  deleteCues,
  findText,
  mergeCues,
  replaceText,
  setCue,
  sortCues,
  splitCue,
  SubtitleEditError,
  type FindOptions,
} from '@gladoffice/subtitles-core/edit'
import { en, text, uiLang, type Key, type Strings } from './i18n'

export type TimingTool = 'shift' | 'changeSpeed' | 'sync'

interface LinkedMedia {
  file: File
  /** an object URL, revoked when the media is unlinked */
  url: string
}

interface Step {
  doc: SubtitleDoc
  selected: ReadonlySet<number>
  current: number | undefined
}

const HISTORY = 500
/** a new cue shows this long when nothing follows it sooner */
const NEW_CUE_MS = 2000

export class SubtitleController {
  strings = $state.raw<Strings>(en)
  lang = $state('en')
  doc = $state.raw<SubtitleDoc>()!
  selected = $state.raw<ReadonlySet<number>>(new Set())
  /** the cue the fields edit, one of the selected */
  current = $state<number>()
  canUndo = $state(false)
  canRedo = $state(false)
  /** about the last command; the next one clears it */
  message = $state('')
  failed = $state(false)

  media = $state.raw<LinkedMedia>()
  playing = $state(false)
  /** ms */
  playhead = $state(0)
  /** the linked media's element, while the media pane shows it */
  player: HTMLMediaElement | undefined
  /** the caret in the text field while it is edited, for Split */
  caret: number | undefined

  readonly index: ReadonlyMap<number, number> = $derived(
    new Map(this.doc.cues.map((cue, i) => [cue.id, i])),
  )
  readonly cue: Cue | undefined = $derived(
    this.current === undefined ? undefined : this.doc.cues[this.index.get(this.current) ?? -1],
  )
  readonly issues: readonly CueIssue[] = $derived(checkDocument(this.doc))
  readonly issuesByCue: ReadonlyMap<number, CueIssue[]> = $derived.by(() => {
    const byCue = new Map<number, CueIssue[]>()
    for (const issue of this.issues) {
      const found = byCue.get(issue.cue)
      if (found) found.push(issue)
      else byCue.set(issue.cue, [issue])
    }
    return byCue
  })

  #past: Step[] = []
  #future: Step[] = []
  /** The document's changes; the mount gives the ones it tells the shell. */
  edits = documentEdits({ onDirty() {} })
  /** what the last step edited: the next edit of the same thing joins it */
  #joins: string | undefined

  constructor(
    doc: SubtitleDoc,
    /** the document is another one now: an edit, an undo or a redo */
    readonly changed: () => void,
  ) {
    this.doc = doc
    const first = doc.cues[0]?.id
    if (first !== undefined) this.select(first)
  }

  /** another reading of the same file: no edit, and the history belongs to the old one */
  reread(doc: SubtitleDoc) {
    this.#past = []
    this.#future = []
    this.canUndo = this.canRedo = false
    this.doc = doc
    const id = (this.cue ?? doc.cues[0])?.id
    this.selected = new Set(id === undefined ? [] : [id])
    this.current = id
    this.caret = this.#joins = undefined
    this.edits.replaced()
  }

  t = (key: Key, params?: Params): string => text(this.strings, uiLang(this.lang), key, params)

  say(message: string, failed = false) {
    this.message = message
    this.failed = failed
  }

  // ---- the selection

  select(id: number, how: { extend?: boolean; toggle?: boolean } = {}) {
    this.#joins = undefined
    if (how.toggle) {
      const next = new Set(this.selected)
      if (!next.delete(id)) next.add(id)
      if (!next.size) return
      this.selected = next
      this.current = next.has(id) ? id : [...next].at(-1)
    } else if (how.extend && this.current !== undefined) {
      // the end that does not move is the selection's other end
      const at = this.index.get(id)!
      const chosen = this.chosen().map((cue) => this.index.get(cue)!)
      const now = this.index.get(this.current)!
      const fixed = now === chosen[0] ? chosen.at(-1)! : chosen[0]!
      const [from, to] = fixed < at ? [fixed, at] : [at, fixed]
      this.selected = new Set(this.doc.cues.slice(from, to + 1).map((cue) => cue.id))
      this.current = id
    } else {
      this.selected = new Set([id])
      this.current = id
    }
    this.caret = undefined
    if (!this.playing && this.cue) this.seek(this.cue.start)
  }

  selectAll() {
    if (this.doc.cues.length) this.selected = new Set(this.doc.cues.map((cue) => cue.id))
  }

  /** the selected cues in the table's order */
  chosen(): number[] {
    return this.doc.cues.filter((cue) => this.selected.has(cue.id)).map((cue) => cue.id)
  }

  /** `by` rows on from the current cue; past the ends: the first or the last one */
  move(by: number, extend = false) {
    const { cues } = this.doc
    const at = this.cue ? this.index.get(this.cue.id)! : by > 0 ? -1 : cues.length
    const cue = cues[Math.max(0, Math.min(cues.length - 1, at + by))]
    if (cue) this.select(cue.id, { extend })
  }

  nextProblem() {
    const from = this.cue ? this.index.get(this.cue.id)! : -1
    const ids = [...this.issuesByCue.keys()]
    const next = ids.find((id) => this.index.get(id)! > from) ?? ids[0]
    if (next !== undefined) this.select(next)
  }

  // ---- edits

  /**
   * Makes `doc` the document as one undo step; edits in a row with the same `joins` are one.
   * False when nothing changed.
   */
  commit(doc: SubtitleDoc, { select, joins }: { select?: number[]; joins?: string } = {}): boolean {
    if (doc === this.doc) return false
    if (!joins || joins !== this.#joins) this.#past = [...this.#past, this.#step()].slice(-HISTORY)
    this.#future = []
    this.#show({
      doc,
      selected: select ? new Set(select) : this.selected,
      current: select ? select.at(-1) : this.current,
    })
    this.#joins = joins
    return true
  }

  /** `edit`, or its reason in the message when it cannot be done */
  try<T>(edit: () => T): T | undefined {
    try {
      return edit()
    } catch (error) {
      if (!(error instanceof SubtitleEditError)) throw error
      this.say(this.t(`problem_${error.code}`), true)
      return undefined
    }
  }

  #step = (): Step => ({ doc: this.doc, selected: this.selected, current: this.current })

  #show({ doc, selected, current }: Step) {
    this.doc = doc
    const kept = [...selected].filter((id) => this.index.has(id))
    this.selected = new Set(kept)
    this.current = current !== undefined && this.index.has(current) ? current : kept.at(-1)
    this.#joins = undefined
    this.canUndo = this.#past.length > 0
    this.canRedo = this.#future.length > 0
    this.edits.changed(COMPARED)
    this.changed()
  }

  undo(): boolean {
    const step = this.#past.at(-1)
    if (!step) return false
    this.#past = this.#past.slice(0, -1)
    this.#future = [...this.#future, this.#step()]
    this.#show(step)
    return true
  }

  /** undoes these documents' steps when they are the latest ones, in this order */
  undoSteps(docs: readonly SubtitleDoc[]): boolean {
    const latest = [...this.#past.slice(1).map((step) => step.doc), this.doc].slice(-docs.length)
    if (latest.length !== docs.length || latest.some((doc, i) => doc !== docs[i])) return false
    for (let i = 0; i < docs.length; i++) this.undo()
    return true
  }

  redo(): boolean {
    const step = this.#future.at(-1)
    if (!step) return false
    this.#future = this.#future.slice(0, -1)
    this.#past = [...this.#past, this.#step()]
    this.#show(step)
    return true
  }

  setText(id: number, value: string) {
    this.commit(setCue(this.doc, id, { text: value }), { joins: `text ${id}` })
  }

  setTimes(id: number, times: { start?: number; end?: number }) {
    this.commit(setCue(this.doc, id, times))
  }

  /** after the current cue, or at the playhead of the linked media */
  add() {
    const { cue, doc } = this
    const start = this.media ? this.playhead : (cue?.end ?? 0)
    const later = doc.cues.filter((other) => other.start >= start)
    const end = later.reduce((to, other) => Math.min(to, other.start), start + NEW_CUE_MS)
    const made = addCue(doc, { start, end, text: '' }, this.media ? undefined : cue?.id)
    this.commit(made.doc, { select: [made.id] })
  }

  split() {
    const { cue, caret } = this
    if (!cue) return
    // a caret at either end splits near the middle, as without one
    const inside = caret !== undefined && caret > 0 && caret < cue.text.length
    const made = this.try(() => splitCue(this.doc, cue.id, inside ? { offset: caret } : {}))
    if (made) this.commit(made.doc, { select: [made.id] })
  }

  merge() {
    const ids = this.chosen()
    const doc = this.try(() => mergeCues(this.doc, ids))
    if (doc) this.commit(doc, { select: ids.slice(0, 1) })
  }

  remove() {
    const ids = this.chosen()
    if (!ids.length) return
    const at = this.index.get(ids[0]!)!
    const doc = deleteCues(this.doc, ids)
    const next = doc.cues[Math.min(at, doc.cues.length - 1)]
    this.commit(doc, { select: next ? [next.id] : [] })
  }

  sort() {
    this.commit(sortCues(this.doc))
  }

  findNext(find: string, options: FindOptions) {
    const ids = this.try(() => findText(this.doc, find, options))
    if (!ids) return
    const from = this.cue ? this.index.get(this.cue.id)! : -1
    const next = ids.find((id) => this.index.get(id)! > from) ?? ids[0]
    if (next === undefined) this.say(this.t('notFound'))
    else this.select(next)
  }

  replace(find: string, replacement: string, options: FindOptions & { ids?: number[] }) {
    const done = this.try(() => replaceText(this.doc, find, replacement, options))
    if (!done) return
    this.commit(done.doc)
    this.say(done.count ? this.t('replaced', { count: done.count }) : this.t('notFound'))
  }

  // ---- the linked media

  link(file: File) {
    this.unlink()
    this.media = { file, url: URL.createObjectURL(file) }
  }

  unlink() {
    if (!this.media) return
    this.pause()
    URL.revokeObjectURL(this.media.url)
    this.media = undefined
    this.player = undefined
    // the pause event would come after its element is gone
    this.playing = false
    this.playhead = 0
  }

  seek(ms: number) {
    if (!this.media) return
    this.playhead = Math.max(0, ms)
    if (this.player) this.player.currentTime = this.playhead / 1000
  }

  play() {
    // a refused play (no user press yet, a file that failed) leaves the player paused
    this.player?.play().catch(() => {})
  }

  pause() {
    this.player?.pause()
  }

  togglePlay() {
    if (this.playing) this.pause()
    else this.play()
  }

  /** the current cue starts or ends at the playhead */
  timeHere(edge: 'start' | 'end') {
    if (this.media && this.cue) this.setTimes(this.cue.id, { [edge]: Math.round(this.playhead) })
  }
}
