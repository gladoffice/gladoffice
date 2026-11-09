// SPDX-License-Identifier: Apache-2.0
// The visitor's occasion choice in the browser (docs/spec/styles-site.md, Today's style, The
// visitor's choice and The occasion menu): one state shared by every island of a page, made
// from what the head script picked (`gladofficeToday`, lib/today.mjs) and the theme sheets'
// own text; it stores the choice and swaps the sheets in place.
import { CHOICE_KEY } from './today.mjs'

/** what an occasion's theme sheet says of it, in the page language */
interface Sheet {
  id: string
  template: string
  name: string
  /** the template's first style, '' when it has no page */
  style: string
  styleName: string
}

/** what the head script left (`Pick` in lib/today.mjs, with the sheets' folder) */
interface Head {
  b: string
  key: string
  chosen: boolean
  date: string
  today: string
  day: string
}

type Mode = 'today' | 'chosen' | 'none'

/** reads an occasion's sheet: its id, template, name and style in `lang` (else English) */
export function readSheet(css: string, lang: string): Sheet | null {
  const read = (name: string) => {
    const m = new RegExp(`--${name}:("(?:[^"\\\\]|\\\\.)*")`).exec(css)
    if (!m) return ''
    try {
      return JSON.parse(m[1]!) as string
    } catch {
      return ''
    }
  }
  const id = read('today-id')
  const template = read('today-template')
  const name = read(`today-name-${lang}`) || read('today-name-en')
  if (!id || !template || !name) return null
  const style = read('today-style')
  return {
    id,
    template,
    name,
    style,
    styleName: style ? read(`today-style-name-${lang}`) || read('today-style-name-en') : '',
  }
}

/** a link pattern (`__ID__` for the id) filled in */
export const linkTo = (pattern: string, id: string) =>
  pattern.replace('__ID__', encodeURIComponent(id))

/** the occasion state of a page (one per page: `occasion`, below) */
export class Occasion {
  /** false until the head's pick and the sheets are read (and always without the head script) */
  ready = $state(false)
  mode = $state<Mode>('today')
  /** the occasion shown, null in the default look or when no sheet answered */
  current = $state.raw<Sheet | null>(null)
  /** today's occasion, null on a day without one */
  today = $state.raw<Sheet | null>(null)
  /** the day a chosen occasion was chosen from, YYYY-MM-DD or '' */
  date = $state('')
  /** today, YYYY-MM-DD (`?today=` for another day) */
  day = $state('')
  #head: Head | undefined
  #lang = 'en'
  #started: Promise<void> | undefined
  #pending: HTMLLinkElement | undefined

  /** reads the head's pick once per page; every island calls it */
  init(lang: string): Promise<void> {
    return (this.#started ??= this.#init(lang))
  }

  async #init(lang: string) {
    const head = (window as unknown as { gladofficeToday?: Head }).gladofficeToday
    if (!head) return
    this.#head = head
    this.#lang = lang
    this.day = head.day
    const today = await this.#sheet(head.today)
    this.today = today
    if (!head.key) this.mode = 'none'
    else if (!head.chosen) {
      this.mode = 'today'
      this.current = today
    } else {
      this.current = await this.#sheet(head.key)
      // today's own occasion, chosen: today's template
      const own = !!this.current && this.current.id === today?.id
      this.mode = own ? 'today' : 'chosen'
      this.date = own ? '' : head.date
    }
    if (head.key && !this.current) this.#apply('', null)
    else if (this.current) document.documentElement.setAttribute('data-today', this.current.id)
    this.ready = true
  }

  /** an occasion chosen (the calendar): shown and stored with the day it was chosen from;
   * today's own occasion is back to today's template */
  async choose(id: string, date: string) {
    if (!this.#head) return
    if (id === this.today?.id) return this.backToToday()
    this.#store(`${id}|${date}`)
    const sheet = await this.#sheet(id)
    this.mode = 'chosen'
    this.date = date
    this.current = sheet
    this.#apply(id, sheet)
  }

  /** back to today's template: the stored choice cleared */
  backToToday() {
    if (!this.#head) return
    this.#store(null)
    this.mode = 'today'
    this.date = ''
    this.current = this.today
    this.#apply(this.#head.today, this.today)
  }

  /** the default look, stored as `none` */
  useNone() {
    if (!this.#head) return
    this.#store('none')
    this.mode = 'none'
    this.date = ''
    this.current = null
    this.#apply('', null)
  }

  async #sheet(key: string): Promise<Sheet | null> {
    if (!key || !this.#head) return null
    try {
      const response = await fetch(this.#head.b + key + '.css')
      return response.ok ? readSheet(await response.text(), this.#lang) : null
    } catch {
      return null
    }
  }

  /** stores the choice (null clears it) and takes `?occasion=` out of the address */
  #store(value: string | null) {
    try {
      if (value === null) localStorage.removeItem(CHOICE_KEY)
      else localStorage.setItem(CHOICE_KEY, value)
    } catch {
      // storage refused: the choice holds for this page only
    }
    const url = new URL(location.href)
    if (url.searchParams.has('occasion')) {
      url.searchParams.delete('occasion')
      history.replaceState(history.state, '', url)
    }
  }

  /** the page in a sheet's theme, swapped once the new sheet has loaded; none: the default look */
  #apply(key: string, sheet: Sheet | null) {
    const root = document.documentElement
    // a swap still loading is dropped: the last choice wins
    this.#pending?.remove()
    this.#pending = undefined
    if (!key || !sheet || !this.#head) {
      document.getElementById('today-theme')?.remove()
      root.removeAttribute('data-today')
      return
    }
    const link = (this.#pending = document.createElement('link'))
    link.rel = 'stylesheet'
    link.href = this.#head.b + key + '.css'
    link.onload = () => {
      document.getElementById('today-theme')?.remove()
      link.id = 'today-theme'
      this.#pending = undefined
      root.setAttribute('data-today', sheet.id)
    }
    link.onerror = () => link.remove()
    document.head.append(link)
  }
}

/** the page's one occasion state */
export const occasion = new Occasion()

/** the occasion menu's and the calendar block's strings (`occasionStrings`, lib/strings.ts) */
export interface OccasionStrings {
  menu: string
  usingToday: string
  using: string
  short: string
  useNone: string
  backToToday: string
  calendar: string
  /** the row of the template in GladOffice: its label, its buttons and their full names */
  templateIn: string
  preview: string
  use: string
  previewNamed: string
  useNamed: string
  style: string
  inUse: string
  noneInUse: string
  /** the calendar icon link's name (status and icon: one link to the calendar) */
  openCalendar: string
  /** the day card: move the month to the card's day */
  showMonth: string
  newTab: string
}

/** the links the menu fills with an id (`__ID__`) */
export interface OccasionLinks {
  preview: string
  use: string
  style: string
  /** the calendar item of the menu; none on the calendar itself */
  calendar?: string
  /** the calendar, where the status and its icon lead (on every page) */
  calendarPage: string
}
