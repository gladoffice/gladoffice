// SPDX-License-Identifier: Apache-2.0
/**
 * Events or contacts as the agent reads them (docs/spec/viewers.md, AI): one JSON entry
 * each, a contact's photo named, not sent. DOM-free; loaded with the first agent call.
 */
import type { ViewerReader } from '@gladoffice/viewer-kit'
import { eventTime, type CalEvent } from './ics'
import type { Contact } from './vcard'

const PARTS = ['entries']
const UNITS = { DAILY: 'day', WEEKLY: 'week', MONTHLY: 'month', YEARLY: 'year' } as const

const event = (e: CalEvent) => ({
  summary: e.summary,
  start: eventTime(e, e.start),
  end: eventTime(e, e.end),
  ...(e.allDay ? { allDay: true } : {}),
  ...(e.location ? { location: e.location } : {}),
  ...(e.description ? { description: e.description } : {}),
  ...(e.organizer ? { organizer: e.organizer } : {}),
  ...(e.rule
    ? {
        repeats: {
          every: e.rule.interval,
          unit: UNITS[e.rule.freq],
          ...(e.rule.count ? { count: e.rule.count } : {}),
          ...(e.rule.until ? { until: new Date(e.rule.until).toISOString() } : {}),
        },
      }
    : {}),
})

const contact = ({ photo, ...rest }: Contact) => ({ ...rest, ...(photo ? { photo: true } : {}) })

export function calendarReader(file: {
  events?: CalEvent[]
  todos?: number
  contacts?: Contact[]
}): ViewerReader {
  const entries = file.events ? file.events.map(event) : (file.contacts ?? []).map(contact)
  return {
    async info() {
      return {
        ...(file.events ? { events: entries.length } : { contacts: entries.length }),
        ...(file.todos ? { todosLeftOut: file.todos } : {}),
        parts: PARTS,
      }
    },
    async read({ part = 'entries' }) {
      if (part !== 'entries')
        throw new Error(`Unknown part "${part}"; the parts are ${PARTS.join(', ')}.`)
      return { data: entries }
    },
  }
}
