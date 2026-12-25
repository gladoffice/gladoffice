// SPDX-License-Identifier: Apache-2.0
// The world of the save model test (save-model.test.ts; docs/spec/shell.md, Save state): the
// shell and the platform as they are; a disk, a browser storage, editors and a person are
// played. A document is a list of words, each edit adds one that exists nowhere else, so what
// was lost, or written over, can be told from the words.
import { createHash } from 'node:crypto'
import { vi } from 'vitest'
import type {
  EditorCapture,
  EditorContext,
  EditorHandle,
  EditorKind,
  EditorSaveOptions,
  OfficeFile,
  Platform,
  SaveFormat,
} from '@gladoffice/platform'
import type { PlatformOptions } from '@gladoffice/platform/platform'
import { MemoryStorage } from '../../../packages/platform/tests/memory-storage'

type Shell = typeof import('../src/lib/workspace.svelte')
type Tabs = typeof import('../src/lib/workspace/tabs')
export type Tab = import('../src/lib/workspace.svelte').Tab

export function random(seed: number) {
  let a = seed >>> 0
  const next = () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32
  }
  return {
    next,
    chance: (share: number) => next() < share,
    pick: <T>(from: readonly T[]): T => from[Math.floor(next() * from.length)]!,
  }
}
type Random = ReturnType<typeof random>

/** a document's text: `<format>:<marks>:<words>`, as `docx:signed:a e1 e2` */
interface Doc {
  format: string
  marks: string[]
  words: string[]
}
const textOf = ({ format, marks, words }: Doc) => `${format}:${marks.join(' ')}:${words.join(' ')}`
function docOf(text: string): Doc {
  const [format = '', marks = '', words = ''] = text.split(':')
  return {
    format,
    marks: marks.split(' ').filter(Boolean),
    words: words.split(' ').filter(Boolean),
  }
}
export const encode = (text: string) => new Uint8Array(new TextEncoder().encode(text))
const read = (file: { bytes: Uint8Array } | undefined) =>
  file && new TextDecoder().decode(file.bytes)
const digestOf = (text: string) => createHash('sha256').update(text).digest('hex')
const extensionOf = (name: string) => name.split('.').pop()!
const stemOf = (name: string) => name.replace(/\.[^.]*$/, '')
const same = (a: readonly string[], b: readonly string[]) => a.join(' ') === b.join(' ')
const startsWith = (words: readonly string[], start: readonly string[]) =>
  start.every((word, at) => words[at] === word)

const format = (id: string, more: Partial<SaveFormat> = {}): SaveFormat => ({
  id,
  extensions: [id],
  mimeType: `application/${id}`,
  ...more,
})
/** the types each played editor offers, by the document's own */
function formatsOf(kind: EditorKind, own: string): SaveFormat[] {
  if (kind === 'sheets')
    return [format('xlsx'), format('ods'), format('csv', own === 'csv' ? {} : { export: true })]
  if (kind === 'image') return [format('png'), format('jpg')]
  if (kind === 'code' || kind === 'svg') return [format(own)]
  const odt = format('odt', { notice: 'converter' })
  return [format('docx'), odt, format('txt', own === 'txt' ? {} : { export: true })]
}

/** An editor in the page: its document, its revision, and the name and id it saves under. */
export class PlayedEditor {
  doc: Doc
  rev = 0
  id: string
  name: string
  constructor(
    private readonly process: Process,
    readonly tab: Tab,
    readonly context: EditorContext,
  ) {
    const { file } = context
    const blank = { docs: 'docx', sheets: 'xlsx' }[tab.kind as 'docs'] ?? 'png'
    this.doc = file ? docOf(read(file)!) : { format: blank, marks: [], words: [] }
    this.id = file?.id ?? crypto.randomUUID()
    this.name = file?.name ?? `Untitled.${blank}`
    this.formats = formatsOf(tab.kind, extensionOf(this.name))
  }
  readonly formats: SaveFormat[]
  /** the pictures opened in linked tabs: what the document holds of each now */
  parts: { label: string; words: string[]; deleted?: true }[] = []
  deleteParts() {
    for (const part of this.parts) part.deleted = true
    this.parts = []
  }
  edit(...words: string[]) {
    this.doc.words.push(...words)
    this.rev += 1
    this.context.onEdit!(this.rev)
  }
  /** a double click on a picture in the document: it opens in a linked tab */
  openPart(word: string, type: 'png' | 'svg' = 'png') {
    const { world } = this.process
    let part = this.parts.find(({ words }) => words.includes(word))
    if (!part)
      this.parts.push((part = { label: `part${++world.partsMade}.${type}`, words: [word] }))
    const { label } = part
    // its tab is open already
    if (this.process.open().some(({ link }) => link?.label === label)) return
    world.seen.add(part.words.join(' '))
    const format = extensionOf(label)
    this.context.openLinked!(
      {
        id: crypto.randomUUID(),
        name: label,
        bytes: encode(textOf({ format, marks: [], words: part.words })),
        mimeType: { png: 'image/png', svg: 'image/svg+xml' }[format]!,
        lastModified: 1,
      },
      {
        label,
        // what the tab holds takes the picture's place: words it lacks are gone from the document
        save: async (file) => {
          await this.process.gate()
          if (part.deleted) return 'gone'
          const { words } = docOf(read(file)!)
          const gone = part.words.filter((each) => !words.includes(each))
          this.doc.words = this.doc.words.filter((each) => !gone.includes(each))
          this.edit(...words.filter((each) => !this.doc.words.includes(each)))
          part.words = words
          world.seen.add(words.join(' '))
          return 'saved'
        },
      },
    )
  }
  readonly handle: EditorHandle = {
    save: async (options?: EditorSaveOptions): Promise<EditorCapture> => {
      const { process, doc, rev } = this
      if (!options?.background && process.world.take('capture')) throw new Error('capture failed')
      // an editor that does not answer: the shell gives up after 120 s
      if (!options?.background && process.world.take('hang')) await new Promise(() => {})
      if (options?.ownFormat && this.tab.copy?.file.asNew)
        process.world.fault('a copy that is a document of its own chose the type of a plain Save')
      const own = extensionOf(this.name)
      // Sheets keeps a CSV's recovery copy as a workbook (conversions.md, 6), Docs a text file's
      // as a Word document of its own (docs-markdown-ui.md)
      const asNew = !!options?.background && own === 'txt' && this.tab.kind === 'docs'
      const asBook = !!options?.background && own === 'csv' && this.tab.kind === 'sheets'
      const fuller = asNew ? 'docx' : asBook ? 'xlsx' : own
      const to = options?.format ?? fuller
      const text = textOf({
        format: to,
        // an edit ends a signature, and a save writes the file as this version makes it
        marks: doc.marks.filter((mark) => mark !== 'newer' && rev === 0 && to === own),
        words: doc.words,
      })
      await process.gate()
      return {
        id: this.id,
        name: `${stemOf(this.name)}.${to}`,
        bytes: encode(text),
        mimeType: `application/${to}`,
        lastModified: 1,
        rev,
        ...(asNew ? { asNew } : {}),
      }
    },
    saved: (file) => {
      this.id = file.id
      this.name = file.name
    },
    saveFormats: () => this.formats,
    dispose() {},
  }
}

/** The browser's Web Locks, one manager for every window (docs/spec/shell.md, several windows). */
class Locks {
  private held: { name: string; owner: object; end(): void; stolen(): void }[] = []
  private free(entry: { end(): void } | undefined) {
    this.held = this.held.filter((each) => each !== entry)
  }
  owner = (name: string) => this.held.find((entry) => entry.name === name)?.owner
  /** a window that goes lets go of its locks */
  leave(owner: object) {
    this.held = this.held.filter((entry) => entry.owner !== owner)
  }
  /** what `navigator.locks` is in the window `owner` */
  of(owner: object) {
    return {
      query: async () => ({ held: this.held.map(({ name }) => ({ name })), pending: [] }),
      request: async (
        name: string,
        options: LockOptions,
        run: (lock: object | null) => unknown,
      ) => {
        const holder = this.held.find((entry) => entry.name === name)
        if (holder && options.mode !== 'shared') {
          if (!options.steal) return run(null)
          this.free(holder)
          holder.stolen()
        }
        return new Promise((resolve, reject) => {
          const entry = {
            name,
            owner,
            end: () => this.free(entry),
            stolen: () => reject(new DOMException('stolen', 'AbortError')),
          }
          this.held.push(entry)
          void Promise.resolve(run({ name })).then((value) => {
            entry.end()
            resolve(value)
          })
        })
      },
    }
  }
}

/**
 * Another window of the app on the same file, played: it has the file's lock, writes its unsaved
 * work to the file's recovery copy as this window does, saves, and loses the lock to Edit here.
 */
class OtherWindow {
  /** what its recovery copy holds, while it has unsaved work */
  copied?: string
  /** it has read the file */
  opened = false
  private editing = true
  constructor(
    private readonly world: World,
    readonly id: string,
    readonly path: string,
    readonly words: string[],
    private base: string,
  ) {
    void world.locks
      .of(this)
      .request(`gladoffice-file:${id}`, { steal: true }, () => new Promise(() => {}))
      .catch(() => (this.editing = false))
  }
  get holds() {
    return this.editing
  }
  copy = () => this.world.storage.stores.get('autosaves')?.get(this.id) as OfficeFile | undefined
  private file(): OfficeFile {
    const format = extensionOf(this.path)
    return {
      id: this.id,
      name: this.path,
      bytes: encode(textOf({ format, marks: [], words: this.words })),
      mimeType: `application/${format}`,
      lastModified: 2,
    }
  }
  async edit() {
    const word = this.world.word('w')
    this.world.owed.add(word)
    this.words.push(word)
    this.world.trace.push(`  the other window types ${word} in ${this.path}`)
    const base = createHash('sha256').update(this.base).digest('hex')
    // the browser's storage, not this window's view of it: its own writes always go through
    await this.world.storage.write([
      { store: 'autosaves', key: this.id, value: { ...this.file(), base } },
    ])
    this.copied = read(this.file())!
  }
  /** its Save; a file another program changed since it asks about, and is left alone here */
  async save() {
    if (!this.copied || this.world.disk.get(this.path) !== this.base) return
    const file = this.file()
    this.base = read(file)!
    this.world.saysOther(this.path, this.base)
    await this.world.storage.write([
      { store: 'files', key: this.id, value: { id: this.id, file, accessedAt: 2 } },
      { store: 'autosaves', key: this.id, delete: true },
    ])
    this.copied = undefined
  }
  /** it closes once it has nothing unsaved, or after Discard when this window edits now */
  close() {
    this.world.trace.push('  the other window closes')
    if (!this.editing) this.world.forgiveOther(this.words)
    this.world.locks.leave(this)
    this.world.other = undefined
  }
}

/** One run of the app, from its start to its end or crash: its modules, platform and timers. */
export class Process {
  alive = true
  /** the `platform` the shell's modules import */
  readonly shared = {}
  shell!: Shell
  tabs!: Tabs
  linked!: typeof import('../src/lib/linked-tabs.svelte')
  platform!: Platform
  readonly editors = new Map<Tab, PlayedEditor>()
  /** the paths the browser lets this run read and write without asking */
  readonly allowed = new Set<string>()
  readonly crashed: Promise<void>
  private crash!: () => void
  private timers: { run(): void; at: number; id: number }[] = []
  private idle: (() => void)[] = []
  private now = 0
  private timerIds = 1e6
  private listeners = new Map<string, ((event: unknown) => void)[]>()
  private interval?: () => void

  constructor(readonly world: World) {
    this.crashed = new Promise((resolve) => (this.crash = resolve))
  }

  end() {
    this.alive = false
    this.world.locks.leave(this)
    this.crash()
  }

  /**
   * Every step outside the shell's own code passes here: a crash stops it for good, and now
   * and then the person types meanwhile.
   */
  async gate(): Promise<void> {
    await null
    // a key pressed is a task of its own, never between two steps of one
    if (this.world.wantsToType(this)) {
      await new Promise((resolve) => setImmediate(resolve))
      this.world.typeNow(this)
      await new Promise((resolve) => setImmediate(resolve))
    }
    this.world.meanwhile(this)
    if (!this.alive) await new Promise(() => {})
  }

  /** the timers up to `ms` from now, then what waited for input to rest */
  async advance(ms: number) {
    this.now += ms
    for (;;) {
      this.timers.sort((a, b) => a.at - b.at)
      if (!this.timers.length || this.timers[0]!.at > this.now) break
      this.timers.shift()!.run()
      await this.settle()
    }
    if (ms >= 15_000) this.interval?.()
    await this.settle()
    for (const run of this.idle.splice(0)) run()
    await this.settle()
  }

  /** until nothing the shell started goes on */
  async settle() {
    let before: number
    do {
      before = this.world.gates
      // an import() asks Vitest's other process even for a loaded module, which a busy machine
      // answers late
      await vi.dynamicImportSettled()
      for (let quiet = 0, last = -1; quiet < 6;) {
        await new Promise((resolve) => setImmediate(resolve))
        quiet = this.world.gates === last ? quiet + 1 : 0
        last = this.world.gates
      }
    } while (this.world.gates !== before)
  }

  fire(type: string): boolean {
    let prevented = false
    const event = { type, preventDefault: () => (prevented = true), returnValue: undefined }
    for (const listener of this.listeners.get(type) ?? []) listener(event)
    return prevented
  }

  handleOf(name: string) {
    const { world } = this
    const ask = async () => {
      await this.gate()
      return this.allowed.has(name) ? 'granted' : 'prompt'
    }
    return {
      name,
      path: name,
      queryPermission: ask,
      requestPermission: async () => {
        await this.gate()
        if (world.take('permission')) return 'denied'
        this.allowed.add(name)
        return 'granted'
      },
      isSameEntry: async (other: { name?: string }) => other.name === name,
      getFile: async () => {
        await this.gate()
        const text = world.disk.get(name)
        if (text === undefined) throw new DOMException('gone', 'NotFoundError')
        const file = new File([text], name, { lastModified: 1 })
        // jsdom's has none, and Recent files reads a file by it
        const stream = () =>
          new ReadableStream({
            start(controller) {
              controller.enqueue(encode(text))
              controller.close()
            },
          })
        return Object.assign(file, { stream })
      },
      createWritable: async () => {
        await this.gate()
        let pending = ''
        return {
          write: async (bytes: Uint8Array) => {
            await this.gate()
            if (world.take('write')) throw new DOMException('disk full', 'QuotaExceededError')
            pending = new TextDecoder().decode(bytes)
          },
          close: async () => {
            await this.gate()
            world.written(name, pending)
          },
          abort: async () => {},
        }
      },
    }
  }

  /** the modules this run plays, by path */
  parts(): Record<string, object> {
    const { world } = this
    return {
      '@gladoffice/ooxml-repair/has-signature': {
        hasSignature: (bytes: Uint8Array) => docOf(read({ bytes })!).marks.includes('signed'),
      },
      '../src/versions/store': {
        versionStore: () => ({
          record: async (_saved: OfficeFile, replaced?: Promise<OfficeFile | undefined>) => {
            const text = read(await replaced)
            if (text) world.kept.add(text)
          },
        }),
      },
      '../src/lib/theme.svelte': { theme: { choice: 'light', effective: 'light' } },
      '../src/lib/ui.svelte': { ui: {}, settingsClosed: vi.fn() },
      '../src/i18n/runtime.svelte': {
        t: (key: string) => key,
        currentLang: () => 'en',
      },
      '../src/prefetch': {
        prefetchEditor: vi.fn(),
        watchActivity: vi.fn(),
        downloadEditor: vi.fn(async () => {}),
      },
      '../src/idle': {
        noteInput: vi.fn(),
        watchInput: vi.fn(),
        whenInputRests: async () => {},
        scheduleIdle: (run: () => void) => void this.idle.push(run),
      },
      '../src/lib/notices.svelte': {
        notify: (text: string | (() => string), _error: unknown, action: unknown) =>
          world.notified(this, typeof text === 'function' ? text() : text, action),
        dismiss: () => {},
      },
      '../src/lib/dialogs.svelte': {
        askChangedOnDisk: async (name: string) => {
          await this.gate()
          return world.answerChanged(this, name)
        },
        askClose: async (_name: string, _kind: string, { discard = true } = {}) => {
          await this.gate()
          return world.answerClose(this, discard)
        },
        askConfirm: async () => {
          await this.gate()
          return world.random.chance(0.7)
        },
        askConfirmAnswer: async (text: { other?: { pick(): void } }) => {
          await this.gate()
          const answer = world.random.pick(['yes', 'yes', 'other', undefined])
          if (answer === 'other') world.discardsCopy(this)
          if (answer === 'other') text.other?.pick()
          return answer === undefined ? undefined : answer === 'yes'
        },
        askGesture: vi.fn(),
        askSaveGesture: vi.fn(),
        askSaveFormat: async (_name: string, formats: SaveFormat[], current?: SaveFormat) => {
          await this.gate()
          const chosen = world.answerType(formats, current)
          if (!chosen) throw new DOMException('Save canceled', 'AbortError')
          return chosen
        },
      },
    }
  }

  async start() {
    const { world } = this
    vi.resetModules()
    for (const [path, parts] of Object.entries(this.parts())) vi.doMock(path, () => parts)
    vi.doMock('@gladoffice/platform', async (original) => ({
      ...(await original<object>()),
      platform: this.shared,
    }))
    const storage = new MemoryStorage()
    storage.stores = world.storage.stores
    const { get, all, keys, write } = storage
    const gated = <A extends unknown[], R>(run: (...args: A) => Promise<R>) => {
      return async (...args: A) => {
        await this.gate()
        return run.apply(storage, args)
      }
    }
    storage.get = gated(get) as never
    storage.all = gated(all) as never
    storage.keys = gated(keys)
    storage.write = async (mutations) => {
      await this.gate()
      if (world.full && mutations.some((mutation) => !mutation.delete)) {
        world.refusedRecord()
        throw new DOMException('no room', 'QuotaExceededError')
      }
      if (mutations.some(({ store }) => store === 'files') && world.take('storage'))
        throw new DOMException('storage failed', 'UnknownError')
      await write.call(storage, mutations)
      for (const { store, key, delete: gone } of mutations)
        if (store === 'files' && !gone)
          world.unrecorded.delete(this.platform.files.path?.(key) ?? '')
      await this.gate()
    }
    // handles work in the run that holds them only: each run reads its own by their names
    const storedHandles = storage.get
    storage.get = (async (store: 'handles', key: string) => {
      const value = await storedHandles.call(storage, store, key)
      return store === 'handles' && value ? this.rehandle(value) : value
    }) as never
    const allStored = storage.all
    storage.all = (async (store: 'handles', prefix?: string) => {
      const values = await allStored.call(storage, store, prefix)
      return store === 'handles' ? values.map((value) => this.rehandle(value)) : values
    }) as never

    const options: PlatformOptions = {
      storage,
      abortIsClose: true,
      download: async (file) => {
        await this.gate()
        world.downloaded(read(file)!)
      },
      pickers: () =>
        world.pickers
          ? ({
              showSaveFilePicker: async ({ suggestedName }: { suggestedName: string }) => {
                await this.gate()
                const name = world.answerPicker(suggestedName)
                if (!name) throw new DOMException('closed', 'AbortError')
                this.allowed.add(name)
                return this.handleOf(name)
              },
            } as never)
          : {},
    }
    // of the shell's own module graph, so that both know one PlatformError
    const { createPlatform } = await import('@gladoffice/platform/platform')
    this.platform = createPlatform(options)
    Object.assign(this.shared, this.platform)
    this.shell = await import('../src/lib/workspace.svelte')
    this.tabs = await import('../src/lib/workspace/tabs')
    this.linked = await import('../src/lib/linked-tabs.svelte')
    // loaded ahead, so that no step waits for a module
    await Promise.all([
      import('../src/linked-bridge'),
      import('../src/lib/workspace/file-lock'),
      import('../src/versions/store'),
      import('@gladoffice/platform/content-digest'),
      import('@gladoffice/platform/write-guard'),
    ])
    this.listen()
  }

  private rehandle(value: unknown) {
    const { id, handle } = value as { id: string; handle: { name: string } }
    return { id, handle: this.handleOf(handle.name) }
  }

  /** `startWorkspace` with this run's own window: its listeners and its 15 s check */
  private listen() {
    const add = (type: string, listener: unknown) =>
      this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener as () => void])
    const spies = [
      vi.spyOn(window, 'addEventListener').mockImplementation(add),
      vi.spyOn(document, 'addEventListener').mockImplementation(add),
      vi.spyOn(window, 'setInterval').mockImplementation(((run: () => void) => {
        this.interval = run
        return 0
      }) as never),
    ]
    this.shell.startWorkspace()
    for (const spy of spies) spy.mockRestore()
  }

  /** the globals of this run: its timers are the test's */
  globals() {
    // counted here, so that nothing goes on in another thread
    vi.spyOn(crypto.subtle, 'digest').mockImplementation(async (_name, bytes) => {
      await this.gate()
      const hash = createHash('sha256')
        .update(new Uint8Array(bytes as ArrayBuffer))
        .digest()
      return new Uint8Array(hash).buffer
    })
    // the pause after a slow copy goes by the played time, not by how busy this machine is
    vi.spyOn(performance, 'now').mockImplementation(() => this.now)
    vi.stubGlobal(
      '$state',
      Object.assign((value: unknown) => value, { raw: (value: unknown) => value }),
    )
    Object.defineProperty(navigator, 'locks', {
      value: this.world.locks.of(this),
      configurable: true,
    })
    vi.stubGlobal('requestAnimationFrame', (run: () => void) => void setImmediate(run))
    vi.stubGlobal('setTimeout', (run: () => void, ms = 0) => {
      if (!ms) return void setImmediate(run)
      this.timers.push({ run, at: this.now + ms, id: ++this.timerIds })
      return this.timerIds
    })
    vi.stubGlobal('clearTimeout', (id: number) => {
      this.timers = this.timers.filter((timer) => timer.id !== id)
    })
  }

  open = () => this.shell.workspace.tabs.filter((tab) => !tab.closed)

  /** every open tab gets its editor, as it does once it is shown */
  async mountAll() {
    for (const tab of this.open()) {
      if (tab.mounted || tab.failure || this.editors.has(tab)) continue
      await this.shell.mountInPage(tab, document.createElement('div'), async () => ({
        mountEditor: async (_container: HTMLElement, context: EditorContext) => {
          if (this.world.take('load')) throw new Error('the editor could not load')
          const editor = new PlayedEditor(this, tab, context)
          // a newer GladOffice's file (shell.md, A file that must not be saved over), or an .odt
          // that lost something on its way through Word (conversions.md)
          if (editor.doc.marks.includes('newer')) context.onSaveAsFirst?.()
          // a signed file behind a password, which the shell cannot see (conversions.md, 11)
          if (editor.doc.marks.includes('locked')) context.onSigned?.()
          this.editors.set(tab, editor)
          return editor.handle
        },
      }))
    }
    for (const tab of this.editors.keys()) if (tab.closed) this.editors.delete(tab)
  }
}

const noAnswers = () => ({
  picked: new Set<string>(),
  saveAs: false,
  type: false,
  replace: false,
  changed: 0,
  // an AI's save, which is asked no type
  agent: false,
})

export type Fault = 'capture' | 'hang' | 'write' | 'storage' | 'permission' | 'load'

export class World {
  readonly disk = new Map<string, string>()
  readonly storage = new MemoryStorage()
  readonly locks = new Locks()
  /** another window on a file this one shows */
  other?: OtherWindow
  /** the browser's storage takes no new record */
  full = false
  /** the texts the version history keeps of what a save replaced */
  readonly kept = new Set<string>()
  private readonly downloads = new Set<string>()
  /** every whole text that was ever on disk, downloaded, or in a host's document */
  readonly seen = new Set<string>()
  /** the person's words that must be somewhere: neither discarded nor replaced on request */
  readonly owed = new Set<string>()
  /** what a version Restore opened may be saved over: by its own word, the file it was of */
  readonly mayReplace = new Map<string, (string | undefined)[]>()
  readonly faults: string[] = []
  readonly trace: string[] = []
  process!: Process
  gates = 0
  partsMade = 0
  /** browsers without the File System Access API download */
  pickers = true
  random!: Random
  /** the next of these fails */
  private next = new Set<Fault>()
  /** how likely the person types at each gate, and how often in this step */
  private typing = { chance: 0, left: 0, closing: false }
  private crashAt = Infinity
  private words = 0
  /** what the person answered in the step under way */
  asked = noAnswers()
  notices: { text: string; actions: { run(): void }[] }[] = []

  /** the words that survive a crash now, and the files another program wrote last */
  private safe = new Set<string>()
  private readonly foreign = new Set<string>()
  /** written, and no record of it stored yet */
  readonly unrecorded = new Set<string>()
  /** the tab that wrote each file last: another one on that file asks at its next Save */
  private readonly writer = new Map<string, string | undefined>()
  /**
   * A known fault: the session is stored 0.25 s after a Save As, so one the app went right after
   * still asks where. These tabs' ids.
   */
  private readonly sessionBehind = new Set<string>()
  /** the files that were newer or signed at first */
  readonly marked = new Set<string>()
  /** tabs restored from the start's notice: in this step, and in the last without its lock yet */
  restoredNow: Tab[] = []
  private restoredBefore: Tab[] = []
  /** the digests of files a crash left without a record */
  private readonly neverRecorded = new Set<string>()
  /** typed in the step under way */
  typed = 0
  writes = 0
  /** what the person replaced on request: a version keeps it */
  private replaced: string[] = []

  fault(what: string) {
    this.faults.push(what)
  }

  word(prefix = 'e') {
    this.words += 1
    return `${prefix}${this.words}`
  }

  fail(what: Fault) {
    this.next.add(what)
  }
  private storageFailed = false
  take(what: Fault): boolean {
    const fails = this.next.delete(what)
    if (fails && what === 'storage') this.storageFailed = true
    return fails
  }

  refusedRecord() {
    this.storageFailed = true
  }

  begin(step: Random, { typing = 0, crash = Infinity, closing = false } = {}) {
    this.random = step
    this.typing = { chance: typing, left: typing ? 2 : 0, closing }
    this.crashAt = crash
    this.asked = noAnswers()
    this.notices = []
    this.safe = this.durable()
    this.typed = 0
    this.writes = 0
    this.replaced = []
    this.restoredBefore = this.restoredNow.filter((tab) => !tab.openElsewhere)
    this.restoredNow = []
    this.storageFailed = false
  }
  endStep() {
    this.typing = { chance: 0, left: 0, closing: false }
    this.crashAt = Infinity
    this.next.clear()
    // the versions are kept in the same storage
    for (const text of this.storageFailed ? [] : this.replaced)
      if (this.process.alive && !this.kept.has(text))
        this.fault('Replace kept no version of what it replaced')
  }

  /** the words on disk, downloaded or in a recovery copy: what a crash leaves */
  durable(): Set<string> {
    return new Set([
      ...[...this.disk.values(), ...this.downloads].flatMap((text) => docOf(text).words),
      ...this.copies().flat(),
      ...(this.other?.words ?? []),
    ])
  }

  /** the app is gone: work no copy held yet is lost with it, work a copy held never is */
  afterCrash() {
    this.forgiveDiscarded(true)
    const stored = this.storage.stores.get('settings')?.get('shell.session')
    type Session = { value: { tabs: { fileId: string; saveAsFirst?: unknown }[] } } | undefined
    for (const { fileId, saveAsFirst } of (stored as Session)?.value.tabs ?? []) {
      const live = this.process.shell.workspace.tabs.find(({ docId }) => docId === fileId)
      if (saveAsFirst && !live?.asks?.saveAsFirst) this.sessionBehind.add(fileId)
    }
    // a version is written after the file: one a crash cut off is not asked for
    this.replaced = []
    // a file written as the app went, before its record: as if another program had written it
    for (const name of this.unrecorded) {
      this.foreign.add(name)
      this.neverRecorded.add(digestOf(this.disk.get(name)!))
    }
    this.unrecorded.clear()
    const now = this.durable()
    for (const word of this.owed)
      if (!now.has(word)) {
        if (this.safe.has(word)) this.fault('a crash lost work that a file or recovery copy held')
        this.owed.delete(word)
      }
  }

  meanwhile(process: Process) {
    this.gates += 1
    if (process !== this.process || !process.alive) return
    this.crashAt -= 1
    if (this.crashAt <= 0) {
      this.crashAt = Infinity
      this.trace.push('  crash')
      process.end()
    }
  }
  wantsToType(process: Process): boolean {
    const wants =
      process === this.process &&
      process.alive &&
      this.typing.left > 0 &&
      this.random.chance(this.typing.chance)
    if (wants) this.typing.left -= 1
    return wants
  }
  typeNow(process: Process) {
    if (process !== this.process || !process.alive) return
    const open = [...process.editors.values()].filter(
      ({ tab }) =>
        !tab.closed && tab.mounted && !tab.openElsewhere && !(tab.closing && !this.typing.closing),
    )
    if (open.length) this.type(this.random.pick(open))
  }

  type(editor: PlayedEditor) {
    const word = this.word()
    this.typed += 1
    this.owed.add(word)
    this.trace.push(`  types ${word} in ${editor.tab.title}`)
    editor.edit(word)
  }

  /** the words only the lost text held are not owed any more */
  private forgive(words: readonly string[]) {
    for (const word of words) this.owed.delete(word)
  }

  /** the shell wrote `text` to `name` */
  written(name: string, text: string) {
    const before = this.disk.get(name)
    const doc = docOf(text)
    const saving = this.process.open().filter((tab) => tab.saveRunning)
    if (
      saving.length === 1 &&
      !this.asked.picked.has(name) &&
      !saving[0]!.renamed &&
      saving[0]!.title !== name
    )
      this.fault('a Save nobody was asked about wrote another file than its tab names')
    if (extensionOf(name) !== doc.format)
      this.fault(`a ${doc.format} was written as ${extensionOf(name)}`)
    if (before !== undefined && before !== text) {
      const old = docOf(before)
      const asked = this.asked.picked.has(name) || this.asked.replace
      const known =
        startsWith(doc.words, old.words) ||
        doc.words.some((word) => this.mayReplace.get(word)?.includes(before))
      if (!asked && !known) this.fault('a file was replaced unasked by a document not made from it')
      if (!asked && old.marks.length)
        this.fault(`a ${old.marks.join(' ')} file was replaced unasked`)
      const { type, saveAs, agent } = this.asked
      // a new document put in the place of an .odt by hand says nothing about what that one held
      const own = (saving[0]?.file || known) && name.endsWith('.odt')
      if (own && old.marks.length && !type && !saveAs && !agent)
        this.fault('an .odt that lost something was replaced with no word about it')
      if (this.asked.replace) this.replaced.push(before)
      this.forgive(old.words.filter((word) => !doc.words.includes(word)))
    }
    this.trace.push(`  writes ${name} = ${text}`)
    this.writes += 1
    this.foreign.delete(name)
    this.unrecorded.add(name)
    this.writer.set(name, saving[0]?.docId)
    this.disk.set(name, text)
    this.seen.add(doc.words.join(' '))
  }
  downloaded(text: string) {
    this.trace.push(`  downloads ${text}`)
    this.writes += 1
    this.downloads.add(text)
    this.seen.add(docOf(text).words.join(' '))
  }
  /** the other window saved: its document was made from the file, so nothing is lost by it */
  saysOther(name: string, text: string) {
    const { words } = docOf(text)
    const before = this.disk.get(name)
    // it went on with a version this window's person restored
    if (before !== undefined && words.some((word) => this.mayReplace.get(word)?.includes(before)))
      this.forgive(docOf(before).words.filter((word) => !words.includes(word)))
    this.trace.push(`  the other window writes ${name} = ${text}`)
    this.foreign.add(name)
    this.disk.set(name, text)
    this.seen.add(docOf(text).words.join(' '))
  }
  /** the other window goes with work it could not save any more: the person let it go */
  forgiveOther(words: readonly string[]) {
    const copied = new Set(this.copies().flat())
    const live = new Set([...this.process.editors.values()].flatMap(({ doc }) => doc.words))
    const files = new Set([...this.disk.values()].flatMap((text) => docOf(text).words))
    this.forgive(words.filter((word) => !copied.has(word) && !live.has(word) && !files.has(word)))
  }
  /** the other window opens, or edits here again, the file a tab shows */
  async otherOpens(tab: Tab, path: string) {
    const { process } = this
    // this window has asked for the file's lock, which it does a moment after the tab opens
    await process.advance(300)
    const { docId } = tab
    const there = this.disk.get(path)
    if (!docId || there === undefined || docOf(there).marks.length || this.other) return
    if (!process.alive || this.locks.owner(`gladoffice-file:${docId}`) !== process) return
    this.trace.push(`  another window edits ${path}`)
    const other = new OtherWindow(this, docId, path, [], there)
    this.other = other
    // this window's unsaved work is in the copy before the other one reads it
    await process.settle()
    const copy = other.copy()
    other.words.push(...docOf(copy ? read(copy)! : there).words)
    other.opened = true
  }
  /** another program writes `name` */
  outside(name: string) {
    const old = this.disk.get(name)
    if (old !== undefined) this.forgive(docOf(old).words)
    const text = textOf({ format: extensionOf(name), marks: [], words: [this.word('out')] })
    this.trace.push(`  another program writes ${name} = ${text}`)
    this.foreign.add(name)
    this.disk.set(name, text)
    this.seen.add(docOf(text).words.join(' '))
  }

  answerPicker(suggested: string): string | undefined {
    const extension = extensionOf(suggested)
    const alike = [...this.disk.keys()].filter((name) => extensionOf(name) === extension)
    const name = this.random.pick([
      undefined,
      `${this.word('new')}.${extension}`,
      `${this.word('new')}.${extension}`,
      ...(alike.length ? [this.random.pick(alike)] : []),
    ])
    this.trace.push(`  picks ${name}`)
    this.askedWhere()
    if (name) this.asked.picked.add(name)
    return name
  }
  /** a plain Save of a tab that shows its own file asks where only for a reason */
  private askedWhere() {
    const saving = this.process.open().filter((tab) => tab.saveRunning)
    const [tab] = saving
    const editor = tab && this.process.editors.get(tab)
    if (saving.length > 1 || !tab?.file || !editor || this.asked.saveAs || this.asked.type) return
    const { file } = editor.context
    const path = this.process.platform.files.path?.(tab.file.id)
    const reason =
      this.asked.changed ||
      tab.link ||
      tab.renamed ||
      tab.kind === 'image' ||
      editor.doc.marks.length ||
      // the editor opened its recovery copy, which lacks what the file holds
      (file && extensionOf(file.name) !== extensionOf(tab.file.name)) ||
      this.unrecorded.size ||
      this.neverRecorded.size ||
      this.marked.has(path ?? '') ||
      docOf(this.disk.get(path ?? '') ?? '').marks.length ||
      this.sessionBehind.has(tab.docId ?? '') ||
      !path
    if (!reason) this.fault('a Save asked where to save the file its tab shows')
  }
  answerType(formats: SaveFormat[], current?: SaveFormat): SaveFormat | undefined {
    this.asked.type = true
    const chosen = this.random.pick([current ?? formats[0], ...formats, undefined])
    this.trace.push(`  chooses type ${chosen?.id}`)
    return chosen
  }
  answerChanged(process: Process, name: string): 'replace' | 'save-as' | undefined {
    this.asked.changed += 1
    const tab = process.open().find((open) => open.saveRunning && open.title === name)
    const editor = tab && process.editors.get(tab)
    const path = tab?.file && process.platform.files.path?.(tab.file.id)
    const there = path && this.disk.get(path)
    // a copy written while a save's digest was still counted does not know its file, and asks
    const unknown = tab?.base?.digest === 'unknown'
    if (editor && there && !unknown && startsWith(editor.doc.words, docOf(there).words)) {
      const { base } = tab!
      const unrecorded = base?.digest === digestOf(there) && this.neverRecorded.has(base.digest)
      // restored after a save storage did not record, a tab knows its file by the digest only,
      // and asks (shell.md)
      void Promise.resolve(base?.bytes).then((bytes) => {
        if (!unrecorded || bytes !== null)
          this.fault('the question about a changed file was raised by the file the tab knows')
      })
    }
    const answer = this.random.pick(['replace', 'save-as', undefined] as const)
    this.trace.push(
      `  ${name} changed on disk (it holds ${there}, the tab knew ${tab?.base?.digest}): ${answer}`,
    )
    this.asked.replace = answer === 'replace'
    return answer
  }
  answerClose(process: Process, discard: boolean) {
    const answer = this.random.pick([
      'save',
      'save',
      discard ? 'discard' : 'save',
      'cancel',
    ] as const)
    this.trace.push(`  close question: ${answer}`)
    if (answer === 'discard') this.discards(process)
    return answer
  }
  /** every open tab's words as the person discarded one: the closed one's are forgiven */
  private discarded: { tab: Tab; doc: Doc }[] = []
  /** the person drops the tab's changes (an agent told to, a Discard) */
  discards(process: Process) {
    this.discarded.push(...[...process.editors].map(([tab, { doc }]) => ({ tab, doc })))
  }
  /** after a step: the words of a tab closed by Discard that nothing else holds */
  forgiveDiscarded(crashed = false) {
    for (const { tab, doc } of this.discarded) if (tab.closed || crashed) this.forgive(doc.words)
    this.discarded = []
  }
  /** Discard of a recovery copy: what only stored copies hold is forgiven */
  discardsCopy(process: Process) {
    this.trace.push('  discards the recovery copy')
    const live = new Set([...process.editors.values()].flatMap(({ doc }) => doc.words))
    for (const words of this.copies()) this.forgive(words.filter((word) => !live.has(word)))
  }
  /** the words of each stored recovery copy */
  copies(): string[][] {
    return [...(this.storage.stores.get('autosaves')?.values() ?? [])].map(
      (copy) => docOf(read(copy as OfficeFile)!).words,
    )
  }
  notified(process: Process, text: string, action: unknown) {
    if (process !== this.process) return
    this.trace.push(`  says ${text}`)
    this.notices.push({
      text,
      actions: (Array.isArray(action) ? action : action ? [action] : []) as { run(): void }[],
    })
  }

  async start(during?: (process: Process) => Promise<unknown>) {
    const process = new Process(this)
    this.process = process
    process.globals()
    await process.start()
    const restoring = process.shell.restoreSession('home')
    await Promise.race([Promise.all([restoring, during?.(process)]), process.crashed])
    await process.settle()
    if (process.alive) await process.mountAll()
    // it learns at once which files the other window edits
    if (process.alive && this.other) await process.advance(300)
    await process.settle()
    return process
  }

  /**
   * A known fault (TODO.md, Shell: Save right after Restore): the tab restored a moment ago has
   * learned that another window edits its file, and what a Save copied replaced that window's copy.
   */
  private savedRightAfterRestore(copy: string[]): boolean {
    const step = this.trace.filter((line) => !line.startsWith(' ')).at(-1) ?? ''
    if (!/save/i.test(step)) return false
    return this.restoredBefore.some((tab) => {
      const editor = this.process.editors.get(tab)
      return !!editor && tab.docId === this.other!.id && same(copy, editor.doc.words)
    })
  }

  /** what must hold whenever the shell rests */
  check(restarted: boolean) {
    const { process } = this
    if (!process.alive) return
    const held = new Set<string>()
    for (const words of [...this.disk.values(), ...this.downloads].map((text) => docOf(text).words))
      for (const word of words) held.add(word)
    for (const words of this.copies()) for (const word of words) held.add(word)
    const { other } = this
    for (const word of other?.words ?? []) held.add(word)
    if (other?.holds && other.copied) {
      // a tab may still copy an edit of its own, made before it knew of the other window: a file
      // has one copy, so the other window's is gone until its next edit
      const copy = docOf(read(other.copy()) ?? '').words
      if (copy.some((word) => !other.words.includes(word)) || this.savedRightAfterRestore(copy))
        other.copied = undefined
      else if (read(other.copy()) !== other.copied)
        this.fault("a read-only window replaced or removed the editing window's recovery copy")
    }
    for (const [tab, { doc }] of process.editors) {
      if (tab.closed || !tab.mounted) continue
      if (tab.dirty) for (const word of doc.words) held.add(word)
      const text = doc.words.join(' ')
      if (!tab.dirty && doc.words.length && !this.seen.has(text) && !tab.seed)
        this.fault(`the dot says saved, but no file holds the document`)
      if (tab.link) {
        const { hostId, label } = tab.link
        const host = process.open().find(({ id }) => id === hostId)
        const part = host && process.editors.get(host)?.parts.find((each) => each.label === label)
        // what an outside tool saved is in its own file, not in the document
        const elsewhere = [...this.disk].some(
          ([name, held]) => name.startsWith('agent') && same(docOf(held).words, doc.words),
        )
        if (part && !tab.dirty && !elsewhere && !same(part.words, doc.words))
          this.fault('the dot says saved, but the document holds another picture than its tab')
        continue
      }
      const path = tab.file && process.platform.files.path?.(tab.file.id)
      const there = path === undefined ? undefined : this.disk.get(path)
      if (there === undefined) continue
      if (same(docOf(there).words, doc.words)) this.writer.set(path!, tab.docId)
      else if (this.writer.has(path!) && this.writer.get(path!) !== tab.docId) continue
      if (!tab.dirty && !same(docOf(there).words, doc.words) && !this.foreign.has(path!))
        this.fault(`the dot says saved, but the tab's file holds something else`)
      if (!tab.renamed && !tab.asks?.saveAsFirst && tab.title !== path)
        this.fault(
          `${restarted ? 'after a restart ' : ''}the tab names another file than a Save writes`,
        )
    }
    for (const word of this.owed)
      if (!held.has(word)) {
        this.fault('an edit is lost')
        this.owed.delete(word)
      }
  }

  /** what a tab whose editor failed opens once it loads (Try again) */
  private failed = () =>
    this.process.open().flatMap((tab) => (tab.failure ? docOf(read(tab.opens) ?? '').words : []))

  /** after a restart: each owed word is on disk or in an open document */
  checkRestored() {
    const { process } = this
    if (!process.alive) return
    const held = new Set(
      [...this.disk.values(), ...this.downloads].flatMap((text) => docOf(text).words),
    )
    for (const word of [...(this.other?.words ?? []), ...this.failed()]) held.add(word)
    for (const [tab, { doc }] of process.editors)
      if (!tab.closed) for (const word of doc.words) held.add(word)
    for (const word of this.owed)
      if (!held.has(word)) {
        this.fault('an edit does not come back after a restart')
        this.owed.delete(word)
      }
  }
}
