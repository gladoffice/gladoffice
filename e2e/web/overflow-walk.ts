// SPDX-License-Identifier: Apache-2.0
// The overflow walk (docs/testing/overflow.md, Walk): opens every surface it can find in one
// editor or page, shows it in English and in the five text variants, and writes down what the
// detector sees. It finds menus, tabs and dialogs by what they say of themselves, with the UI
// sweep's clicking (e2e/sweep/clicker.ts), and follows each to the surfaces behind it.
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Frame, Page } from '@playwright/test'
import {
  clickControl,
  clickable,
  closeOverlays,
  covered,
  overlayControls,
  overlays,
  plain,
  topControls,
  type Found,
  type Overlay,
  type Root,
} from '../sweep/clicker'
import { deniedReason, opensUi } from '../sweep/deny'
import { CONTENT, measureOverflow, type Fault, type Measured } from './overflow-detector'
import {
  carrier,
  dictionaryNames,
  showLanguage,
  textsOf,
  variants,
  type Prepared,
  type Variant,
} from './overflow-variants'

type Shown = 'en' | Variant | 'long-words' | 'long-word'

/** one line of finds.jsonl */
export interface Find {
  editor: string
  surface: string
  width: number
  variant: Shown
  selector: string
  /** the dictionary and key of the text, when it is known */
  key?: string
  text: string
  kind: Fault['kind']
  /** pixels over */
  over: number
  control: boolean
  other?: string
  by?: string
  /** only with letters 10 % wider */
  wide?: true
  crop?: string
}
/** what one walk wrote: parts/<editor>-<width>.json */
export interface Part {
  editor: string
  width: number
  finds: Find[]
  surfaces: { name: string; ms: number }[]
  /** openers seen but not opened, with the reason */
  missed: { name: string; reason: string }[]
  /** component files with something on the page */
  components: string[]
  /** interface texts seen per variant, and those that changed with it */
  coverage: Record<string, { seen: number; changed: number; same: number }>
  /** texts that stayed English, with where they were seen */
  english: { text: string; surface: string; variant: string; known: boolean }[]
  /** whether what was open stayed open through a language switch */
  switches: { kept: number; closed: string[] }
  ms: number
}

/** user content of two kinds */
export const longWords =
  'Quarterly budget review for the northern and southern regions with the comments of every department and the final numbers of last year'
export const longWord = 'Donaudampfschifffahrtsgesellschaftskapitaen'.repeat(3).slice(0, 120)

const DEPTH = 4
/** controls of one class tried on one surface: those that say they open something, and others */
const PER_CLASS = { opens: 40, plain: 14 }

interface Step {
  key: string
  name: string
  /** pressed with the right button at a spot instead */
  menuAt?: string
  /** where the last press found it: on the page itself, its mark and its place in the list */
  top?: boolean
  role?: string
  id?: string
  command?: string
  place?: number
}
interface Task {
  path: Step[]
  /** what the opener says of itself: opens UI, or a plain button that may */
  says: boolean
  /** the opener of the dialog or menu it stands in; a dialog's tabs show one set of controls */
  owner: string
}
export interface State {
  name: string
  go: (page: Page, root: Root) => Promise<void>
}

export class Walk {
  private state: State = { name: 'at rest', go: async () => undefined }
  readonly part: Part
  /** a page of the shell: its address, which a press may leave */
  staysAt?: string
  private langs: readonly Variant[]
  private done = new Set<string>()
  private known = new Set<string>()
  private crops = new Map<string, number>()
  private requests = 0
  private rest: Overlay[] = []
  private keys = new Map<Shown, Map<string, string>>()
  private components = new Set<string>()
  private englishSeen = new Set<string>()

  constructor(
    private page: Page,
    private prepared: Prepared,
    private out: string,
    editor: string,
    width: number,
    /** opens the editor afresh and gives its root; a click may have left it */
    private open: () => Promise<Root>,
    private root: Root,
    /** `en` walks the five variants; a kind of long content is shown in English alone */
    private base: 'en' | 'long-words' | 'long-word' = 'en',
  ) {
    this.langs = base === 'en' ? variants : []
    this.part = {
      editor,
      width,
      finds: [],
      surfaces: [],
      missed: [],
      components: [],
      coverage: {},
      english: [],
      switches: { kept: 0, closed: [] },
      ms: 0,
    }
    page.on('request', () => this.requests++)
    page.on('requestfinished', () => this.requests--)
    page.on('requestfailed', () => this.requests--)
    mkdirSync(join(out, 'crops'), { recursive: true })
    mkdirSync(join(out, 'parts'), { recursive: true })
    for (const shown of ['en', ...variants] as const) this.keys.set(shown, this.keysOf(shown))
  }

  /** the text as shown → its dictionary and key */
  private keysOf(shown: 'en' | Variant): Map<string, string> {
    const map = new Map<string, string>()
    for (const name of dictionaryNames(this.prepared)) {
      const { folders, inline } = this.prepared.dictionaries
      const texts =
        shown === 'en'
          ? (folders[name] ?? inline[name]!.langs).en!
          : textsOf(this.prepared, name, shown)
      for (const [key, text] of Object.entries(texts)) {
        const value = (shown === 'en' ? text.split('|')[0]! : text).replace(/\s+/g, ' ').trim()
        if (value && !map.has(value)) map.set(value, `${name}#${key}`)
      }
    }
    return map
  }

  /** whether a control's name is the interface's: a text of a dictionary, a shortcut after it */
  private englishText(name: string): boolean {
    const texts = this.keys.get('en')!
    const words = name.replace(/\s+/g, ' ').trim().split(' ')
    for (let n = words.length; n > 0; n--) if (texts.has(words.slice(0, n).join(' '))) return true
    return false
  }

  private frames(): Frame[] {
    const main = this.page.mainFrame()
    return this.root.frame === main ? [main] : [main, this.root.frame]
  }

  /** no request is under way; what loads on first use starts a frame or two after its cause */
  private async loaded(): Promise<void> {
    const until = Date.now() + 8000
    let quiet = 0
    while (quiet < 2 && Date.now() < until) {
      await this.page.waitForTimeout(40)
      quiet = this.requests <= 0 ? quiet + 1 : 0
    }
    // an answer that never came must not slow every later wait
    if (this.requests < 0 || quiet < 2) this.requests = 0
  }

  /** the frames show the language, its dictionaries have arrived and nothing moves */
  private async settle(lang: string): Promise<void> {
    for (const frame of this.frames())
      await frame
        .waitForFunction((lang) => document.documentElement.lang.startsWith(lang), lang, {
          timeout: 20_000,
        })
        .catch(() => undefined)
    await this.loaded()
    for (const frame of this.frames())
      await frame
        .evaluate(async () => {
          for (const animation of document.getAnimations())
            if (animation.effect?.getComputedTiming().endTime !== Infinity)
              try {
                animation.finish()
              } catch {
                // an animation without an end
              }
          for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(r))
        })
        .catch(() => undefined)
  }

  private async show(shown: 'en' | Variant): Promise<void> {
    const lang = shown === 'en' ? 'en' : carrier[shown]
    await showLanguage(this.page, lang)
    await this.settle(lang)
  }

  /**
   * The surface in English, then in every variant. Most stay open through a switch; one that
   * closes is opened again in the new language, by the places of its openers.
   */
  async measure(surface: string, path: Step[] = []): Promise<void> {
    const started = Date.now()
    const open = (await this.extra()).length
    await this.settle('en')
    const english = await this.look(surface, this.base, undefined)
    let closed = false
    for (const variant of this.langs) {
      await this.show(variant)
      if ((await this.extra()).length < open) {
        closed = true
        // the opener may still think itself open: the first press then only closes it
        for (let i = 0; i < 2 && (await this.extra()).length < open; i++) {
          await closeOverlays(this.page, this.root, this.rest)
          for (const step of path) {
            if (step.top && step.role === 'tab') continue
            await this.pressPlace(step)
            await this.page.waitForTimeout(250)
          }
          await this.settle(carrier[variant])
        }
        if ((await this.extra()).length < open) {
          this.part.missed.push({ name: surface, reason: `did not open again in ${variant}` })
          continue
        }
      }
      await this.look(surface, variant, english)
    }
    if (this.langs.length) await this.show('en')
    if (closed) this.part.switches.closed.push(surface)
    else if (open) this.part.switches.kept++
    this.part.surfaces.push({ name: surface, ms: Date.now() - started })
  }

  /** the control of a step by its mark or its place in its list: its name is in another language */
  private async pressPlace(step: Step): Promise<void> {
    if (step.menuAt) return void (await this.press(step))
    const list = (await this.inReach()).filter((c) => c.top === step.top)
    const found =
      list.find(({ control }) => step.command && control.attrs['data-command'] === step.command) ??
      list.find(({ control }) => control.id === step.id) ??
      list[step.place ?? -1]
    if (found) await clickControl(found.frame, found.control).catch(() => undefined)
  }

  private async look(
    surface: string,
    shown: Shown,
    english: Measured[] | undefined,
  ): Promise<Measured[]> {
    const all: Measured[] = []
    for (const [i, frame] of this.frames().entries()) {
      const measured = await frame.evaluate(measureOverflow, { wide: false, content: CONTENT })
      all.push(measured)
      const faults = [...measured.faults]
      const before = english?.[i]
      if (before) {
        for (const [path, text] of Object.entries(measured.gone))
          if (before.texts[path] !== undefined || before.controls.includes(path))
            faults.push({
              kind: 'gone',
              over: 0,
              control: before.controls.includes(path),
              text: text || (before.texts[path] ?? ''),
              path,
              where: path,
              rect: { x: 0, y: 0, width: this.part.width, height: 200 },
            })
        this.cover(surface, shown as Variant, before.texts, measured.texts)
      }
      for (const file of measured.components) this.components.add(file)
      for (const fault of faults) await this.keep(surface, shown, frame, fault)
      if (shown !== 'en' && !shown.startsWith('long')) {
        const wide = await frame.evaluate(measureOverflow, { wide: true, content: CONTENT })
        const had = new Set(faults.map((f) => f.path + f.kind))
        for (const fault of wide.faults)
          if (!had.has(fault.path + fault.kind)) await this.keep(surface, shown, frame, fault)
      }
    }
    return all
  }

  /** which texts changed with the variant */
  private cover(
    surface: string,
    variant: Variant,
    before: Record<string, string>,
    after: Record<string, string>,
  ): void {
    const count = (this.part.coverage[variant] ??= { seen: 0, changed: 0, same: 0 })
    const english = this.keys.get('en')!
    const own = this.keys.get(variant)!
    for (const [path, text] of Object.entries(before)) {
      const now = after[path]
      if (now === undefined || !/[A-Za-z]{2}/.test(text)) continue
      count.seen++
      if (now !== text) count.changed++
      // the dictionary itself keeps the English word (a brand, a format)
      else if (own.has(text)) count.same++
      else if (!this.englishSeen.has(`${variant}|${text}`)) {
        this.englishSeen.add(`${variant}|${text}`)
        this.part.english.push({ text, surface, variant, known: english.has(text) })
      }
    }
  }

  private async keep(surface: string, shown: Shown, frame: Frame, fault: Fault): Promise<void> {
    const { editor, width } = this.part
    const mark = [fault.where, fault.kind, fault.by, fault.text, shown].join('|')
    if (this.known.has(mark)) return
    this.known.add(mark)
    const find: Find = {
      editor,
      surface,
      width,
      variant: shown,
      selector: fault.where,
      key: this.keys.get(shown.startsWith('long') ? 'en' : (shown as Variant))?.get(fault.text),
      text: fault.text,
      kind: fault.kind,
      over: fault.over,
      control: fault.control,
      other: fault.other,
      by: fault.by,
      wide: fault.wide,
    }
    // three pictures of one cause are enough to judge it
    const cause = `${fault.where}|${fault.kind}|${fault.by}`
    const taken = this.crops.get(cause) ?? 0
    if (taken < 3) {
      this.crops.set(cause, taken + 1)
      const name = `${editor}-${width}-${createHash('sha256').update(mark).digest('hex').slice(0, 10)}.png`
      if (await this.crop(frame, fault, name)) find.crop = `crops/${name}`
    }
    this.part.finds.push(find)
  }

  /** the fault with some of its surroundings, framed in red */
  private async crop(frame: Frame, fault: Fault, name: string): Promise<boolean> {
    const at = { x: 0, y: 0 }
    if (frame !== this.page.mainFrame()) {
      const box = await (await frame.frameElement()).boundingBox()
      if (box) Object.assign(at, { x: box.x, y: box.y })
    }
    const down = await this.scrollTo(frame, fault.rect.y + fault.rect.height)
    const { x, width, height } = fault.rect
    const y = fault.rect.y - down
    const view = this.page.viewportSize()!
    const left = Math.max(0, Math.min(at.x + x - 110, view.width - 60))
    const top = Math.max(0, Math.min(at.y + y - 60, view.height - 60))
    const clip = {
      x: left,
      y: top,
      width: Math.min(view.width - left, Math.max(120, Math.min(width, 700) + 220)),
      height: Math.min(view.height - top, Math.max(80, Math.min(height, 300) + 120)),
    }
    try {
      await frame.evaluate(
        ({ rect, wide }) => {
          const mark = document.createElement('div')
          mark.id = 'overflow-mark'
          mark.popover = 'manual'
          mark.style.cssText = `all:initial;position:fixed;box-sizing:border-box;pointer-events:none;border:1px solid red;left:${rect.x - 2}px;top:${rect.y - 2}px;width:${rect.width + 4}px;height:${rect.height + 4}px`
          document.body.append(mark)
          mark.showPopover()
          if (!wide) return
          const sheet = document.createElement('style')
          sheet.id = 'overflow-wide'
          sheet.textContent = '* { letter-spacing: 0.055em !important }'
          document.head.append(sheet)
        },
        { rect: { x, y, width, height }, wide: !!fault.wide },
      )
      await this.page.screenshot({ path: join(this.out, 'crops', name), clip, timeout: 10_000 })
      return true
    } catch {
      return false
    } finally {
      await frame
        .evaluate(() => {
          document.getElementById('overflow-mark')?.remove()
          document.getElementById('overflow-wide')?.remove()
        })
        .catch(() => undefined)
      if (down) await this.scrollTo(frame, -down)
    }
  }

  /** scrolls the page until `bottom` is in the window, or back by a negative number */
  private scrollTo = (frame: Frame, bottom: number): Promise<number> =>
    frame
      .evaluate((bottom) => {
        const by = bottom < 0 ? bottom : bottom + 80 - innerHeight
        if (bottom > 0 && by <= 80) return 0
        const big = [...document.querySelectorAll('main, body *')].filter(
          (el) => el.clientWidth > innerWidth / 2 && el.scrollHeight > el.clientHeight + 40,
        )
        for (const el of [document.scrollingElement!, ...big]) {
          const before = el.scrollTop
          el.scrollBy({ top: by, behavior: 'instant' })
          if (el.scrollTop !== before) return el.scrollTop - before
        }
        return 0
      }, bottom)
      .catch(() => 0)

  /** long user text in every text field that is open; the fields get their own text back */
  private async longText(surface: string, within: Overlay[]): Promise<void> {
    for (const { frame, id } of within) {
      const fill = (text: string | null) =>
        frame.evaluate(
          ({ id, text }) => {
            const fields = document
              .querySelector(`[data-sweep-overlay="${id}"]`)
              ?.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
                'input:not([type]), input[type="text"], input[type="search"], textarea',
              )
            let n = 0
            for (const field of fields ?? []) {
              if (field.readOnly || field.disabled || !field.checkVisibility()) continue
              if (/decimal|numeric/.test(field.inputMode) || field.role === 'spinbutton') continue
              const own = field.dataset.overflowOwn ?? (field.dataset.overflowOwn = field.value)
              const proto =
                field instanceof HTMLInputElement ? HTMLInputElement : HTMLTextAreaElement
              Object.getOwnPropertyDescriptor(proto.prototype, 'value')!.set!.call(
                field,
                text ?? own,
              )
              field.dispatchEvent(new Event('input', { bubbles: true }))
              n++
            }
            return n
          },
          { id, text },
        )
      for (const [shown, text] of [
        ['long-words', longWords],
        ['long-word', longWord],
      ] as const) {
        if (!(await fill(text).catch(() => 0))) break
        await this.settle('en')
        await this.look(surface, shown, undefined).catch(() => undefined)
      }
      await fill(null).catch(() => undefined)
    }
  }

  private extra = async () =>
    (await overlays(this.page, this.root)).filter((o) => !this.rest.some((r) => r.id === o.id))

  /** every control in reach now: the open menus and dialogs, the last one first, then the rest */
  private async inReach(): Promise<{ frame: Frame; control: Found; top: boolean }[]> {
    const list: { frame: Frame; control: Found; top: boolean }[] = []
    for (const overlay of (await this.extra()).reverse())
      for (const control of await overlayControls(overlay).catch(() => []))
        list.push({ frame: overlay.frame, control, top: false })
    // a page of the shell that is a dialog over Home: Home has its own walk
    if (!this.staysAt || !this.rest.length)
      for (const control of await topControls(this.root).catch(() => []))
        list.push({ frame: this.root.frame, control, top: true })
    // a list or a dialog that belongs to the page as it opens (Settings)
    for (const overlay of this.rest)
      for (const control of await overlayControls(overlay).catch(() => []))
        list.push({ frame: overlay.frame, control, top: true })
    return list
  }

  /** opens a place the walk does not find by itself, and measures it */
  async also(name: string, go: () => Promise<unknown>): Promise<void> {
    try {
      await go()
      await this.page.waitForTimeout(600)
      await this.measure(name)
      await this.page.keyboard.press('Escape')
    } catch (error) {
      this.part.missed.push({
        name,
        reason: (error as Error).message.split('\n')[0]!.slice(0, 160),
      })
    }
  }

  private async alive(): Promise<boolean> {
    if (this.root.frame.isDetached()) return false
    if (this.staysAt) {
      const open = await overlays(this.page, this.root)
      if (this.page.url() !== this.staysAt || open.length < this.rest.length) return false
    }
    return this.root.frame
      .evaluate((scope) => {
        const root = document.querySelector(scope)
        return !!root && root.checkVisibility() && innerWidth > 0
      }, this.root.scope)
      .catch(() => false)
  }

  private async reopen(): Promise<void> {
    this.root = await this.open()
    this.requests = 0
    this.rest = await overlays(this.page, this.root)
    await this.state.go(this.page, this.root).catch(() => undefined)
  }

  /** how much is drawn: a popover that shows another page of itself names nothing new */
  private async size(): Promise<number> {
    let size = 0
    for (const frame of this.frames())
      size += await frame.evaluate(() => document.body.querySelectorAll('*').length).catch(() => 0)
    return size
  }

  private async press(step: Step): Promise<string | null> {
    if (step.menuAt) {
      const target = this.root.frame.locator(`[data-overflow-spot="${step.menuAt}"]`).first()
      if (!(await target.count())) await this.spots()
      return target
        .click({ button: 'right', timeout: 4000 })
        .then(() => null)
        .catch((error: Error) => error.message.split('\n')[0]!)
    }
    const reach = await this.inReach()
    const found = reach.find(({ control }) => control.key === step.key)
    if (!found) return 'not there any more'
    const beside = reach.filter((c) => c.top === found.top)
    Object.assign(step, {
      top: found.top,
      role: found.control.attrs.role,
      id: found.control.id,
      command: found.control.attrs['data-command'],
      place: beside.indexOf(found),
    })
    // the open tab stays: a second press would fold a ribbon
    if (found.control.attrs.role === 'tab') {
      const on = await found.frame
        .locator(`[data-sweep-id="${found.control.id}"]`)
        .getAttribute('aria-selected', { timeout: 1000 })
        .catch(() => null)
      if (on === 'true') return null
    }
    try {
      await clickControl(found.frame, found.control)
      return null
    } catch (error) {
      return (error as Error).message.split('\n')[0]!.slice(0, 160)
    }
  }

  /** follows one path from rest; what it opened is measured and its own openers returned */
  private async visit(task: Task, again = false): Promise<Task[]> {
    const { path } = task
    const name = path.map((step) => step.name || step.key).join(' › ')
    const miss = (reason: string) => {
      if (task.says) this.part.missed.push({ name, reason })
      return []
    }
    if (!(await this.alive()) || !(await closeOverlays(this.page, this.root, this.rest)))
      await this.reopen()
    for (const [i, step] of path.slice(0, -1).entries()) {
      // a panel an earlier visit left open is not pressed shut
      const next = path[i + 1]!
      if (
        !next.menuAt &&
        (await this.inReach()).some((c) => c.control.key === next.key && c.control.name)
      )
        continue
      const error = await this.press(step)
      if (error) return again ? miss(`the way there: ${error}`) : this.afresh(task)
      await this.page.waitForTimeout(220)
    }
    const last = path.at(-1)!
    const before = await this.inReach()
    const seen = new Set(before.map(({ control }) => control.key))
    const openBefore = new Set((await this.extra()).map((o) => o.id))
    const sizeBefore = task.says ? await this.size() : 0
    const error = await this.press(last)
    if (error) return again || !task.says ? miss(error) : this.afresh(task)
    await this.page.waitForTimeout(task.says ? 350 : 200)
    // its code loads on first use
    if (this.requests > 0 || task.says) await this.loaded()
    if (task.says && !(await this.extra()).some((o) => !openBefore.has(o.id)))
      await this.page.waitForTimeout(500)
    if (!(await this.alive())) {
      await this.reopen()
      return miss('leaves the editor')
    }
    const opened = (await this.extra()).filter((o) => !openBefore.has(o.id))
    const now = await this.inReach()
    const fresh = now.filter(({ control }) => !seen.has(control.key))
    const role = before.find(({ control }) => control.key === last.key)?.control.attrs.role
    if (
      !opened.length &&
      !(await covered(this.root)) &&
      role !== 'tab' &&
      fresh.length < 2 &&
      !(task.says && (await this.size()) > sizeBefore + 5)
    )
      return miss('nothing opened')
    await this.measure(name, path)
    if (this.langs.length) await this.longText(name, opened)
    if (path.length >= DEPTH) {
      for (const { control } of fresh)
        if (clickable(control))
          this.part.missed.push({ name: `${name} › ${control.name}`, reason: 'too deep' })
      return []
    }
    const tasks = this.tasks(fresh, path, opened.length ? name : task.owner)
    // an expander or a panel that Escape leaves open is pressed shut
    await closeOverlays(this.page, this.root, this.rest).catch(() => undefined)
    if (role !== 'tab' && !last.menuAt && fresh.some((f) => f.top)) {
      const still = await topControls(this.root).catch(() => [] as Found[])
      if (fresh.some((f) => f.top && still.some((s) => s.key === f.control.key)))
        await this.press(last)
    }
    return tasks
  }

  /** an earlier press may have changed the editor: the same path once more, from a fresh one */
  private async afresh(task: Task): Promise<Task[]> {
    await this.reopen()
    return this.visit(task, true)
  }

  private tasks(list: { control: Found; top: boolean }[], path: Step[], owner: string): Task[] {
    const tasks: Task[] = []
    const counts = new Map<string, number>()
    for (const { control, top } of list) {
      // the same control on the page at rest is one; in a dialog it belongs to that dialog
      const mark = top ? control.key : `${owner}>${control.key}`
      if (this.done.has(mark)) continue
      this.done.add(mark)
      const says = clickable(control)
      const item = /^menuitem/.test(control.attrs.role ?? '')
      const reason = deniedReason(control)
      const name = [...path.map((step) => step.name), control.name].join(' › ')
      if (reason) {
        if (opensUi(control)) this.part.missed.push({ name, reason: `not pressed: ${reason}` })
        continue
      }
      // a plain button in a dialog acts; at rest or in a menu it may open a panel
      if (!says && !(plain(control) && (top || item))) continue
      // the user's own names in a list (sheets, layers) are alike; a menu's items are not
      const own =
        (item || /^(option|tab)$/.test(control.attrs.role ?? '')) &&
        !!control.name &&
        !this.englishText(control.name)
      const kind = `${own}|${says}|${control.attrs.role ?? ''}|${(control.attrs.class ?? '').replace(/\b(svelte|s)-\S+/g, '')}`
      const n = (counts.get(kind) ?? 0) + 1
      counts.set(kind, n)
      if (n > (own ? 2 : says ? PER_CLASS.opens : PER_CLASS.plain)) {
        if (says) this.part.missed.push({ name, reason: 'more of the same kind' })
        continue
      }
      tasks.push({ path: [...path, { key: control.key, name: control.name }], says, owner })
    }
    // what is on the page now first; a tab, which changes the page, last
    const isTab = (task: Task) => (task.path.at(-1)!.key.split('|')[1] === 'tab' ? 1 : 0)
    return tasks.sort((a, b) => isTab(a) - isTab(b) || Number(b.says) - Number(a.says))
  }

  /** marks the places to press with the right button: one of each kind of row, tab and canvas */
  private spots = () =>
    this.root.frame.evaluate((scope) => {
      const kinds = new Map<string, Element>()
      const all =
        '[role="tab"], [role="option"], [role="row"], [role="treeitem"], [role="listitem"], li, ' +
        'canvas, [data-page-thumb], img, svg image, [data-viewer-content], .cm-content, ' +
        '[contenteditable="true"], [data-artboard-page], table, p, h1'
      for (const el of document.querySelector(scope)?.querySelectorAll(all) ?? []) {
        const r = el.getBoundingClientRect()
        if (!el.checkVisibility({ opacityProperty: true }) || r.width < 8 || r.height < 8) continue
        if (r.right < 0 || r.bottom < 0 || r.left > innerWidth || r.top > innerHeight) continue
        const kind = `${el.getAttribute('role') ?? el.tagName.toLowerCase()} ${[...el.classList]
          .filter((c) => !/^(s|svelte)-/.test(c))
          .slice(0, 2)
          .join('.')}`
        if (!kinds.has(kind)) kinds.set(kind, el)
      }
      return [...kinds].slice(0, 24).map(([kind, el]) => {
        el.setAttribute('data-overflow-spot', kind)
        return kind
      })
    }, this.root.scope)

  /** the whole walk; `states` are selections that bring further controls (a picture, a table) */
  async run(minutes: number, states: State[] = []): Promise<Part> {
    const started = Date.now()
    const end = started + minutes * 60_000
    this.rest = await overlays(this.page, this.root)
    const all = [this.state, ...states]
    for (const [i, state] of all.entries()) {
      // most of the time is for the editor as it opens
      const share = i ? 1 / (all.length - i) : states.length ? 0.6 : 1
      const deadline = Date.now() + (end - Date.now()) * share
      this.state = state
      try {
        if (i) {
          await closeOverlays(this.page, this.root, this.rest)
          await state.go(this.page, this.root)
          await this.page.waitForTimeout(500)
        }
        await this.measure(state.name)
      } catch (error) {
        this.part.missed.push({
          name: state.name,
          reason: (error as Error).message.split('\n')[0]!,
        })
        continue
      }
      const queue = this.tasks(await this.inReach(), [], '')
      for (const spot of await this.spots().catch(() => [] as string[])) {
        if (this.done.has(`spot ${spot}`)) continue
        this.done.add(`spot ${spot}`)
        queue.push({
          path: [{ key: `spot ${spot}`, name: `context menu of ${spot}`, menuAt: spot }],
          says: false,
          owner: '',
        })
      }
      while (queue.length) {
        const task = queue.shift()!
        if (Date.now() > deadline) {
          for (const left of [task, ...queue])
            if (left.says)
              this.part.missed.push({
                name: left.path.map((s) => s.name).join(' › '),
                reason: 'out of time',
              })
          break
        }
        try {
          // level by level: a walk that is cut off has seen the first level everywhere
          queue.push(...(await this.visit(task)))
        } catch (error) {
          this.part.missed.push({
            name: task.path.map((s) => s.name).join(' › '),
            reason: (error as Error).message.split('\n')[0]!.slice(0, 200),
          })
          try {
            await this.reopen()
          } catch {
            // once more; a second failure ends the walk
            await this.reopen()
          }
        }
        // a page that crashes later loses nothing found so far
        this.part.ms = Date.now() - started
        this.write()
      }
    }
    this.write()
    return this.part
  }

  write(): void {
    const { editor, width } = this.part
    this.part.components = [...this.components]
    writeFileSync(
      join(this.out, 'parts', `${editor}-${width}.json`),
      JSON.stringify(this.part, null, 1),
    )
  }
}
