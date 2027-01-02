// SPDX-License-Identifier: Apache-2.0
// Files and documents that become articles (docs/spec/site-content.md, 12). Each is a draft of this device
// from the moment it was read; the list of them stays while the website is open.
import type { Collection } from '@gladoffice/site-content/config'
import { replayed, type Data } from '@gladoffice/site-content/data'
import { localNow, readEntry } from '@gladoffice/site-content/entry'
import {
  articleFrom,
  articlePath,
  articleText,
  inLanguage,
  type Left,
  type Source,
} from '@gladoffice/site-content/import'
import type { Added } from '@gladoffice/site-content/preview'
import { ContentConflict } from '@gladoffice/site-content/repository'
import type { Change } from '@gladoffice/site-content/store'
import { problemsIn } from '@gladoffice/site-content/validate'
import { wordFacts } from '@gladoffice/site-content/word'
import { messageForError } from '../lib/error-message'
import { notify } from '../lib/notices.svelte'
import { EntryForm } from './entry.svelte'
import { sayFailure, type Site } from './site.svelte'
import { t } from './strings'

const WORD = /\.(?:doc[xm]|dot[xm])$/i
const MARKDOWN = /\.(?:md|markdown)$/i
/** these become Word files first */
const OTHERS = /\.(?:gladdoc|doc|odt|rtf|html?)$/i
const PICTURE = /\.(?:png|jpe?g|gif|webp|avif|svg|bmp|tiff?)$/i

export interface AddedFile {
  key: string
  /** the file's name */
  name: string
  /** when it was added: the day in its path stays that one */
  now: string
  state: 'waiting' | 'reading' | 'ready' | 'failed'
  reason?: string
  form?: EntryForm
  left: Left[]
  language?: string | undefined
  /** what of its values the file did not say itself */
  start?: Data
  /** the entry, as it was then, that the person lets it replace; another one is asked about anew */
  agreed?: { path: string; sha: string | undefined } | undefined
  /** the fields it has to be asked for, which stay while they are filled in */
  asks: string[]
}

/** through the editor of Docs, as Batch convert */
async function converted(file: File, ext: 'docx' | 'md'): Promise<File> {
  const { convertFiles } = await import('../convert/runner')
  const choice = { kind: 'docs', target: { id: ext, ext, via: 'save' } } as const
  const { files, skipped } = await convertFiles([{ file, choice }])
  const [made] = files
  if (!made) throw new Error(skipped[0]?.reason)
  return new File([made.bytes as BlobPart], made.name)
}

/** a picture in a format the library takes */
async function fit(bytes: Uint8Array, to: string, from: string) {
  const { convertPictures, pictureCodec } = await import('@gladoffice/image-editor/batch')
  const { files } = await convertPictures(
    [new File([bytes as BlobPart], `picture.${from}`)],
    { target: to === 'jpg' ? 'jpeg' : (to as 'png' | 'webp'), resize: { mode: 'none' } },
    pictureCodec,
  )
  return files[0]?.bytes
}

async function sourceOf(file: File, pictures: File[], fromDocs: boolean): Promise<Source> {
  const { documentLanguage } = await import('@gladoffice/templates/detect-lang')
  const spoken = (text: string) =>
    documentLanguage(text.replace(/data:image\/[^)"]*/g, ''), '').lang || undefined
  const { name } = file
  if (MARKDOWN.test(name)) {
    const text = await file.text()
    return {
      name,
      text,
      language: spoken(text),
      async beside(path) {
        const wanted = path.split(/[\\/]/).pop()!.normalize()
        const found = pictures.find((each) => each.name.normalize() === wanted)
        return found && new Uint8Array(await found.arrayBuffer())
      },
    }
  }
  const word = WORD.test(name) ? file : await converted(file, 'docx')
  const text = await (await converted(word, 'md')).text()
  const { info, left } = wordFacts(new Uint8Array(await word.arrayBuffer()))
  // a document that is open is of today
  if (fromDocs) delete info.created
  return { name, text, info, left, language: spoken(text) }
}

export class Adding {
  rows = $state<AddedFile[]>([])
  saving = $state(false)
  private running: Promise<void> = Promise.resolve()

  constructor(
    readonly site: Site,
    readonly collection: Collection,
  ) {}

  get reading(): boolean {
    return this.rows.some(({ state }) => state === 'waiting' || state === 'reading')
  }

  /** one is read after the other; pictures are those that Markdown files name */
  add(files: File[], fromDocs = false): Promise<void> {
    const pictures = files.filter(({ name }) => PICTURE.test(name))
    const hasMarkdown = files.some(({ name }) => MARKDOWN.test(name))
    const added = files
      .filter((file) => !hasMarkdown || !pictures.includes(file))
      .map((file) => {
        const known = [WORD, MARKDOWN, OTHERS].some((each) => each.test(file.name))
        const row: AddedFile = {
          key: crypto.randomUUID(),
          name: file.name,
          now: localNow(),
          state: known ? 'waiting' : 'failed',
          ...(known ? {} : { reason: t('notAnArticle') }),
          left: [],
          asks: [],
        }
        return { row, file }
      })
    this.rows.push(...added.map(({ row }) => row))
    const run = async () => {
      for (const { row, file } of added) {
        // the list's own, which is followed on the screen
        const listed = this.rows.find(({ key }) => key === row.key)
        if (listed?.state === 'waiting') await this.read(listed, file, pictures, fromDocs)
      }
    }
    return (this.running = this.running.then(run))
  }

  private async read(row: AddedFile, file: File, pictures: File[], fromDocs: boolean) {
    const { site, collection } = this
    row.state = 'reading'
    try {
      const source = await sourceOf(file, pictures, fromDocs)
      const made = await articleFrom(source, collection, site.config, {
        taken: site.content.paths(),
        now: row.now,
        fit: (...picture) => fit(...picture).catch(() => undefined),
      })
      const form = await this.formOf(row)
      form.values = made.values
      form.files = made.files
      form.keepDraft()
      row.form = form
      row.start = made.start
      row.left = made.left
      row.language = made.language
      row.asks = this.missing(row)
      row.state = 'ready'
    } catch (error) {
      row.state = 'failed'
      row.reason = messageForError(error)
    }
  }

  private async formOf({ key }: AddedFile): Promise<EntryForm> {
    const form = new EntryForm(this.site, this.collection, '', undefined, key)
    await form.open()
    return form
  }

  /** the names of the fields that keep a new article from being saved */
  missing({ form }: AddedFile): string[] {
    if (!form) return []
    const { fields, locales } = this.collection
    const found = problemsIn(fields, form.values, undefined, locales)
    return [...new Set(found.map(({ at }) => at.split(/[.[]/)[0]!))]
  }

  /**
   * Where each goes beside those before it, the entry that has the name, and whether it is to be written over. The
   * list and the commit both go by it; one that stays in the list keeps its name for the others.
   */
  places() {
    const { content } = this.site
    const beside: string[] = []
    const all = new Map<string, { path: string; there: string | undefined; over: boolean }>()
    for (const { key, state, form, language, agreed, now } of this.rows) {
      if (state !== 'ready' || !form) continue
      const { path, there } = articlePath(this.collection, form.values, now, content.paths(), {
        ...(language ? { language } : {}),
        beside,
      })
      const over = !!there && agreed?.path === there && agreed.sha === content.shaOf(there)
      const place = { path: over ? there : path, there, over }
      beside.push(place.path)
      all.set(key, place)
    }
    return all
  }

  replace(row: AddedFile, path: string | undefined): void {
    row.agreed = path ? { path, sha: this.site.content.shaOf(path) } : undefined
  }

  /** the leave to replace ends where the article no longer meets that entry */
  lapse(): void {
    const places = this.places()
    for (const row of this.rows)
      if (row.agreed && places.get(row.key)?.there !== row.agreed.path) row.agreed = undefined
  }

  speak(row: AddedFile, code: string): void {
    row.language = code
    const form = row.form!
    form.values = inLanguage(this.collection, form.values as Data, code)
  }

  /** takes back each consent to replace what somebody changed since, and says one of them */
  private outdated(): string | undefined {
    const { content } = this.site
    const found = this.rows.filter(
      ({ agreed }) => agreed && agreed.sha !== content.shaOf(agreed.path),
    )
    const path = found[0]?.agreed?.path
    for (const row of found) row.agreed = undefined
    return path
  }

  /** after an article was open: what was saved or thrown away there is not here any more */
  async resume(): Promise<void> {
    await this.site.leaving
    // one that is opened waits for the save: the list still has the last word
    if (this.saving) return
    for (const row of [...this.rows]) {
      if (!row.form) continue
      const form = this.site.drafted.has(row.form.draftKey) ? await this.formOf(row) : undefined
      // saved on its own meanwhile, it has a file
      if (form && !form.path) row.form = form
      else this.rows = this.rows.filter(({ key }) => key !== row.key)
    }
  }

  async leave(): Promise<void> {
    for (const { form } of this.rows) {
      await form?.settle()
      form?.keepDraft()
    }
    await this.site.drafts.flush().catch(() => {})
  }

  remove({ key, form }: AddedFile): void {
    this.rows = this.rows.filter((each) => each.key !== key)
    if (form) this.site.forget(form.draftKey)
  }

  /** All that are complete, as one commit: how many, and its name. */
  async save(draft: boolean): Promise<{ count: number; commit?: string | undefined } | undefined> {
    if (this.saving) return undefined
    this.saving = true
    const paths = new Map<string, string>()
    const run = this.commit(draft, paths)
    for (const { form } of this.rows) {
      const key = form?.draftKey
      const path = () => key && paths.get(key)
      if (key) this.site.saves.set(key, run.then(path, path))
    }
    try {
      return await run
    } catch (error) {
      sayFailure(error)
      return undefined
    } finally {
      this.saving = false
    }
  }

  /** `paths` gets the file of each draft that was saved */
  private async commit(draft: boolean, paths: Map<string, string>): ReturnType<Adding['save']> {
    const { site, collection } = this
    await Promise.all(this.rows.map(({ form }) => form?.settle()))
    this.lapse()
    const changed = this.outdated()
    if (changed) throw new ContentConflict(changed, undefined, site.content.shaOf(changed))
    // All is decided before anything is waited for again: what is typed from here on is for a later save.
    const places = this.places()
    const taken = [...site.content.paths(), ...[...places.values()].map(({ path }) => path)]
    const all = this.rows.flatMap((row) => {
      const { form, agreed } = row
      const place = places.get(row.key)
      if (!form || !place) return []
      if (form.stuck.size) {
        notify(() => t('notMarkdown'), true)
        return []
      }
      form.freePictures(taken)
      const { files, values } = form
      taken.push(...files.map(({ path }) => path))
      const base = place.over ? agreed!.sha : undefined
      return [{ row, form, files, values: values as Data, base, ...place }]
    })
    const changes: Change[] = []
    const done: ((typeof all)[number] & { pictures: Added[] })[] = []
    for (const each of all) {
      const { row, form, files, values, base, path, over } = each
      const made = articleText(collection, values, {
        draft,
        old: over ? (await site.content.read(path))?.text : undefined,
        start: row.start ?? {},
        files,
        media: site.config.media,
      })
      form.problems = made.problems
      if (made.problems.length) {
        row.asks = [...new Set([...row.asks, ...this.missing(row)])]
        continue
      }
      changes.push(...made.files, { path, base, content: made.text })
      done.push({ ...each, pictures: made.files })
    }
    if (!done.length) return undefined
    const count = done.length
    const what = count === 1 ? changes.at(-1)!.path : `${count} entries to ${collection.name}`
    try {
      const commit = await site.save(changes, `Add ${what}`)
      for (const { row, form, values, path, pictures } of done) {
        const file = (await site.content.read(path))!
        await form.settle()
        // what was typed since is a change of the article that is there now
        const started = readEntry(file.text, collection) as Data
        form.values = replayed(form.values as Data, values, started)
        paths.set(form.draftKey, path)
        form.landed(path, file, started, pictures)
        form.keepDraft()
        this.rows = this.rows.filter(({ key }) => key !== row.key)
      }
      return { count, commit }
    } catch (error) {
      // somebody else took a name or changed what is replaced: the list shows it as it is now, and asks
      if (error instanceof ContentConflict) {
        this.outdated()
        this.rows = [...this.rows]
      }
      throw error
    }
  }
}
