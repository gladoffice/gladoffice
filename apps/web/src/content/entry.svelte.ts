// SPDX-License-Identifier: Apache-2.0
// One entry while it is edited: its values, its draft and its save (docs/spec/site-content.md, 1, C, 3, 9).
import { PublishError } from '@gladoffice/cloud-storage/site'
import type { Collection, Field, SingleFile } from '@gladoffice/site-content/config'
import { isOutdated, type Draft } from '@gladoffice/site-content/drafts'
import {
  DataError,
  localNow,
  newValues,
  readEntry,
  same,
  withLineEnds,
  withoutEmpty,
  writeEntry,
  type Data,
} from '@gladoffice/site-content/entry'
import {
  freed,
  localeOf,
  newEntryPath,
  pathInLocale,
  shownIn,
} from '@gladoffice/site-content/files'
import type { Added } from '@gladoffice/site-content/preview'
import { isData } from '@gladoffice/site-content/data'
import { placesOf, type Places } from '@gladoffice/site-content/places'
import { ContentConflict } from '@gladoffice/site-content/repository'
import { problemsIn, type Problem } from '@gladoffice/site-content/validate'
import { SvelteSet } from 'svelte/reactivity'
import { messageForError } from '../lib/error-message'
import { notify, dismiss } from '../lib/notices.svelte'
import { asideOf, blame, failureText, sayFailure, type Site } from './site.svelte'
import { t, type EntryState } from './strings'

/** the notice of a save that did not reach GitHub, until one does */
const OFFLINE = 'content-offline'

const notKept = (error: unknown) =>
  notify(() => t('draftNotKept', { error: messageForError(error) }), error)

export class EntryForm {
  values = $state.raw<unknown>({})
  /** pictures that go with the next save */
  files = $state.raw<Added[]>([])
  problems = $state.raw<Problem[]>([])
  /** the text of a file that cannot be read, or of a format that is only text here */
  text = $state<string>()
  mistake = $state<string>()
  /** a name the person writes for a new entry */
  name = $state('')
  saving = $state(false)
  /** what the draft on this device has */
  private kept: Draft | undefined
  /** own versions a person left for the one on GitHub, the oldest first */
  asides = $state.raw<Draft[]>([])
  conflict = $state.raw<ContentConflict>()
  /** the language that is shown of fields with several */
  code = $state('')
  /** a language of an entry whose file is not there yet */
  missing = $state(false)
  gone = $state(false)
  /** the file as it was read; none for a new one */
  private file = $state.raw<{ text: string; sha: string }>()
  private started = $state.raw<unknown>({})
  /** fields that hand their value over a moment later */
  readonly pending = new Set<() => Promise<void>>()
  /** those of them whose text has no Markdown: `values` has what they had before */
  readonly stuck = new SvelteSet<unknown>()
  /** '' for a new one */
  path = $state('')
  private newKey = ''

  /** no `$derived`, which would be stale once the page went and the last draft is written */
  get dirty(): boolean {
    if (this.stuck.size || (!this.path && this.name.trim())) return true
    return this.text === undefined
      ? !same(this.values, this.started)
      : this.written() !== this.file?.text
  }

  readonly places: Places
  /** the last save, for its page on GitHub and the way to the website */
  saved = $state.raw<string>()
  /** whether the last save was to be a draft */
  private asked: boolean | undefined

  constructor(
    readonly site: Site,
    readonly content: Collection | SingleFile,
    path: string,
    private readonly from?: string,
    private readonly draft?: string,
  ) {
    this.path = path
    this.places = placesOf(content)
    this.code = content.locales?.default ?? ''
  }

  get isNew(): boolean {
    return !this.file
  }
  /** by the file as it was saved: a publishing that failed leaves the entry what it was */
  get state(): EntryState {
    if (this.isNew) return 'new'
    const { places, started } = this
    if (places.draft && isData(started) && started[places.draft.name] === true) return 'draft'
    return this.dirty ? 'changed' : 'live'
  }
  get draftKey(): string {
    return this.path || this.newKey
  }
  /** waits until every field has handed over what it shows */
  settle(): Promise<unknown> {
    return Promise.all([...this.pending].map((flush) => flush()))
  }
  /** the fields; a file that is a list is one field for all of it */
  get fields(): Field[] {
    const { content } = this
    if (content.type !== 'file' || !content.list) return content.fields
    const whole = { type: 'object', list: {}, fields: content.fields, options: {} } as const
    const flags = { required: false, readonly: false, hidden: false, localized: false }
    return [{ ...whole, ...flags, name: '', label: content.label }]
  }
  /** the path of this entry in another language, where each has its own file */
  pathIn(code: string): string {
    return pathInLocale(localeOf(this.path, this.content).path, code, this.content)
  }

  async open(): Promise<void> {
    const { site, content } = this
    await site.leaving
    const all = await site.drafts.all().catch(() => [])
    if (!this.path) this.newKey = await site.newDraft(content.name, this.from, all, this.draft)
    // it was left while its save runs, and a new one has a file then
    this.path = (await site.saves.get(this.draftKey)) ?? this.path
    await this.look()
    if (this.from) await site.content.read(this.from)
    this.asides = all.filter(({ entry }) => entry.startsWith(asideOf(this.draftKey)))
    const draft =
      (await site.drafts.get(this.draftKey).catch(() => undefined)) ??
      (this.gone ? this.asides.at(-1) : undefined)
    if (this.gone && !draft) return
    this.begin()
    if (!draft) return
    this.missing = this.gone = false
    this.kept = draft
    this.name = draft.name ?? ''
    if (isOutdated(draft, this.file?.sha)) {
      this.conflict = new ContentConflict(this.path, this.file?.text, this.file?.sha)
      this.file = draft.base ? { sha: draft.base, text: draft.text ?? '' } : undefined
      this.begin()
    }
    if (typeof draft.values === 'string' && this.text !== undefined) this.text = draft.values
    else this.values = draft.values
    this.files = draft.files
  }

  /** the file as it is in the repository now */
  private async look(): Promise<void> {
    const { site, path } = this
    const { locales, type } = this.content
    this.file = path ? await site.content.read(path) : undefined
    const absent = !!path && !this.file
    this.missing =
      absent &&
      !!locales?.place &&
      locales.codes.some(({ code }) => site.content.shaOf(this.pathIn(code)) !== undefined)
    this.gone = absent && !this.missing && type === 'collection'
  }

  /** the values of the file, or those a new one starts with */
  private begin(): void {
    const { file, content, from, site } = this
    this.text = this.mistake = undefined
    if (file && (content.format === 'other' || content.format === 'text')) this.text = file.text
    try {
      const copied = from ? site.content.textAt(from) : undefined
      this.values = this.started = file
        ? readEntry(file.text, content)
        : copied
          ? readEntry(copied, content)
          : content.type === 'file' && content.list
            ? []
            : newValues(content.fields, localNow())
    } catch (error) {
      if (!(error instanceof DataError)) throw error
      this.mistake = error.message
      this.text = file!.text
    }
  }

  /** a language's file from that of the default one */
  async create(): Promise<void> {
    const { content, site } = this
    const paths = content.locales!.codes.map(({ code }) => this.pathIn(code))
    const from = [this.pathIn(content.locales!.default), ...paths].find((path) =>
      site.content.shaOf(path),
    )
    this.values = readEntry((await site.content.read(from!))!.text, content)
    this.missing = false
  }

  change(name: string, value: unknown): void {
    this.values = name ? { ...(this.values as Data), [name]: value } : value
    this.problems = this.problems.filter(({ at }) => at.split(/[.[]/)[0] !== name)
  }

  /**
   * What is typed goes to this device, and leaves it once it is as in the file. Only what differs from
   * what this form kept last is written: another tab may have written since.
   */
  keepDraft(): void {
    const { site, draftKey: entry, file, files, kept } = this
    if (!this.dirty) return kept && this.dropDraft()
    const name = this.path ? undefined : this.name.trim() || undefined
    const now = { entry, name, base: file?.sha, values: this.text ?? this.values, files }
    if (kept && Object.entries(now).every(([key, value]) => kept[key as keyof Draft] === value))
      return
    this.kept = { ...now, text: file?.text, at: Date.now() }
    site.drafted.add(entry)
    site.drafts.keep(this.kept, notKept)
  }
  private dropDraft(): void {
    this.kept = undefined
    this.site.forgetOwn(this.draftKey)
  }
  /** back to the file of now: the one the draft began from may be an older one */
  async discard(): Promise<void> {
    await this.look()
    this.reset()
  }
  private reset(): void {
    this.files = []
    this.problems = []
    this.begin()
  }

  /** the file's text with what is in the form, or was when it was to be saved */
  written({ values, text }: Pick<EntryForm, 'values' | 'text'> = this): string {
    const { content, file } = this
    const old = file?.text ?? ''
    if (text !== undefined) return withLineEnds(text, old)
    const was = file && readEntry(old, content)
    const kept = Array.isArray(values) ? values : withoutEmpty(values as Data, was, content.fields)
    return writeEntry(old, kept, content)
  }

  private check(): Problem[] {
    const { content, values, file } = this
    const was = file && readEntry(file.text, content)
    if (!Array.isArray(values)) return problemsIn(content.fields, values, was, content.locales)
    return values.flatMap((item, i) =>
      problemsIn(content.fields, item, Array.isArray(was) ? was[i] : undefined).map((each) => ({
        ...each,
        at: `[${i}].${each.at}`,
      })),
    )
  }

  /**
   * The path of the saved entry; none when it was not saved, which was said, or had no change.
   * `draft` says whether the website leaves it out, where the collection has a field for that.
   */
  async save(draft?: boolean): Promise<string | undefined> {
    if (this.saving) return undefined
    this.saving = true
    this.asked = draft
    const run = this.commit().finally(() => (this.saving = false))
    this.site.saves.set(this.draftKey, run)
    return run
  }

  /** a picture whose path is taken by now gets another; `freed` gives what was read from the form before its address */
  freePictures(taken: string[]): <V>(value: V) => V {
    const { files, renamed } = freed(this.files, taken, this.site.config.media)
    this.files = files
    this.values = renamed(this.values)
    this.text = renamed(this.text)
    return renamed
  }

  /**
   * It was saved at `path` with `pictures`. Only what the form is compared with moves on, never the form: what was
   * typed meanwhile is still to be saved, whether the entry is on the screen or not.
   */
  landed(path: string, file: { text: string; sha: string }, started: unknown, pictures: Added[]) {
    this.file = file
    this.started = started
    this.files = this.files.filter((each) => !pictures.includes(each))
    if (!this.path) this.dropDraft()
    this.path = path
  }

  private async commit(): Promise<string | undefined> {
    try {
      await this.settle()
      if (this.stuck.size) return void notify(() => t('notMarkdown'), true)
      const { asked, places } = this
      if (asked !== undefined && places.draft && this.text === undefined) {
        const { name, required } = places.draft
        const own = this.values as Data
        // no mark is no draft, but one that is required has to be said
        if ((own[name] ?? (required ? undefined : false)) !== asked)
          this.values = { ...own, [name]: asked }
      }
      if (this.file && !this.dirty) return undefined
      const { site, content, file } = this
      let { values, text: said } = this
      this.mistake = undefined
      if (said === undefined) this.problems = this.check()
      // a file that was mended has to be one again
      else if (content.format !== 'other') readEntry(said, content)
      if (this.problems.length) return undefined
      const name = this.name.trim() || undefined
      let used: Added[] = []
      const send = async (): Promise<string> => {
        const taken = site.content.paths()
        const renamed = this.freePictures(taken)
        values = renamed(values)
        said = renamed(said)
        const text = this.written({ values, text: said })
        used = shownIn(text, this.files, site.config.media)
        const path =
          this.path || newEntryPath(content as Collection, values, localNow(), taken, name)
        const entry = { path, base: file?.sha, content: text }
        try {
          this.saved = await site.save([...used, entry], `${file ? 'Update' : 'Add'} ${path}`)
          return path
        } catch (error) {
          // another person's new entry or picture has the name: what Save was pressed for takes the next
          if (error instanceof ContentConflict && error.path !== this.path) return send()
          throw error
        }
      }
      const path = await send()
      dismiss(OFFLINE)
      this.landed(path, (await site.content.read(path))!, values, used)
      // mended: it has fields again
      if (said !== undefined && said === this.text && content.format !== 'text') this.begin()
      this.keepDraft()
      return path
    } catch (error) {
      if (error instanceof ContentConflict && error.path === this.path) this.conflict = error
      else if (error instanceof DataError) this.mistake = error.message
      else if (error instanceof PublishError && error.reason === 'offline')
        notify(`${failureText(error)} ${t('keptDraft')}`, blame(error), [], { key: OFFLINE })
      else sayFailure(error)
      return undefined
    }
  }

  /** a conflict: the own version over what is there now */
  async keepMine(): Promise<string | undefined> {
    const { theirs, sha } = this.conflict!
    this.conflict = undefined
    this.file = sha ? { sha, text: theirs ?? '' } : undefined
    return this.save(this.asked)
  }

  /** Keeps the own version as a draft of its own, which no later one writes over. */
  private setAside(): Draft {
    const { site, draftKey, files } = this
    const at = Date.now()
    const entry = `${asideOf(draftKey)}${at}-${crypto.randomUUID()}`
    const draft = { entry, values: this.text ?? this.values, files, at }
    this.asides = [...this.asides, draft]
    site.drafted.add(entry)
    site.drafts.keep(draft, notKept)
    void site.drafts.flush().catch(notKept)
    return draft
  }

  /** a version that was set aside comes back; what is in the form takes its place */
  async bringBack(draft: Draft): Promise<void> {
    await this.settle()
    if (!this.asides.includes(draft)) return
    if (this.dirty) this.setAside()
    if (typeof draft.values === 'string') this.text = draft.values
    else {
      this.text = this.mistake = undefined
      this.values = draft.values
    }
    this.files = draft.files
    this.problems = []
    // it is the entry's draft before it stops being one that was set aside
    this.keepDraft()
    await this.site.drafts.flush().then(() => this.dropAside(draft), notKept)
  }

  dropAside({ entry }: Draft): void {
    this.asides = this.asides.filter((each) => each.entry !== entry)
    this.site.forget(entry)
  }

  /** a conflict: what is there now; the own version stays as a draft, which Undo brings back */
  takeTheirs(): void {
    const { theirs, sha } = this.conflict!
    const mine = this.setAside()
    this.conflict = undefined
    this.file = { sha: sha!, text: theirs ?? '' }
    this.reset()
    const run = () => {
      dismiss('content-theirs')
      void this.bringBack(mine)
    }
    const action = { label: () => t('undo'), run }
    notify(() => t('tookTheirs'), false, action, { key: 'content-theirs' })
  }

  /** a conflict: the entry is gone on GitHub, and so is the own version */
  drop(): void {
    this.conflict = undefined
    this.values = this.started
    this.text = undefined
    this.name = ''
    this.dropDraft()
  }
}
