// SPDX-License-Identifier: Apache-2.0
/** The Calendar and contacts viewer's content and converters (docs/spec/viewers.md). */
import { mount, unmount } from 'svelte'
import type { EditorContext, OfficeFile } from '@gladoffice/platform'
import { inSlices } from '@gladoffice/platform/slices'
import type { Converter, Viewer } from '@gladoffice/viewer-kit'
import { CALENDAR_FORMATS } from './formats'
import { en, stringsFor, text, uiLang, type Strings } from './i18n'
import { icsSteps } from './ics'
import { fileText } from './lines'
import { contactRows, eventRows, writeCsv } from './table'
import { parseVcf } from './vcard'
import CalendarView from './CalendarView.svelte'
import ContactsView from './ContactsView.svelte'

export async function openCalendar(file: OfficeFile, context: EditorContext): Promise<Viewer> {
  const source = await fileText(file.bytes)
  const isCalendar = /^BEGIN:VCALENDAR/im.test(source)
  const { events, todos } = isCalendar ? await inSlices(icsSteps(source)) : { events: [], todos: 0 }
  // a calendar that holds no event and never ends is not one (viewers.md, The viewer frame)
  const broken = isCalendar && !events.length && !/^END:VCALENDAR/im.test(source)
  if (broken || (!isCalendar && !/^BEGIN:VCARD/im.test(source))) {
    const code = uiLang(context.lang)
    throw new Error(text(await stringsFor(code), code, 'notCalendar'))
  }
  const contacts = isCalendar ? [] : parseVcf(source)

  const state = $state({ lang: context.lang, strings: en as Strings })
  async function setLang(lang: string) {
    state.lang = lang
    const strings = await stringsFor(uiLang(lang))
    if (state.lang === lang) state.strings = strings
  }
  void setLang(context.lang)

  const rows = () =>
    isCalendar ? eventRows(events, state.strings, state.lang) : contactRows(contacts, state.strings)
  const converters: Converter[] = [
    {
      ...CALENDAR_FORMATS.csv,
      convert: async () => writeCsv(rows()),
    },
    {
      ...CALENDAR_FORMATS.xlsx,
      async convert() {
        const { writeXlsx } = await import('./xlsx')
        return writeXlsx(rows(), isCalendar ? state.strings.events : state.strings.contacts)
      },
    },
  ]

  return {
    mount(target) {
      const app = isCalendar
        ? mount(CalendarView, {
            target,
            props: {
              events,
              todos,
              get lang() {
                return state.lang
              },
              get strings() {
                return state.strings
              },
            },
          })
        : mount(ContactsView, {
            target,
            props: {
              contacts,
              get lang() {
                return state.lang
              },
              get strings() {
                return state.strings
              },
            },
          })
      return () => void unmount(app)
    },
    converters,
    reader: () =>
      import('./reader').then((m) =>
        m.calendarReader(isCalendar ? { events, todos } : { contacts }),
      ),
    setLang: (lang) => void setLang(lang),
  }
}
