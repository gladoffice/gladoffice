// SPDX-License-Identifier: Apache-2.0
import type { EditJournal } from '../edit-journal'

const activities = new WeakMap<EditJournal, number>()
const reservations = new WeakMap<EditJournal, { afterRelease: (() => void)[] }>()

/** Shared source authority for async save/load work and synchronous adoption. */
export function beginSheetsSourceActivity(journal: EditJournal): (() => void) | null {
  if (reservations.has(journal)) return null
  activities.set(journal, (activities.get(journal) ?? 0) + 1)
  let active = true
  return () => {
    if (!active) return
    active = false
    const count = (activities.get(journal) ?? 1) - 1
    if (count) activities.set(journal, count)
    else activities.delete(journal)
  }
}
export function sheetsSourceReserved(journal: EditJournal): boolean {
  return reservations.has(journal)
}
export function assertSheetsSourceQuiescent(journal: EditJournal): void {
  if (reservations.has(journal) || activities.has(journal))
    throw new Error('Workbook source is busy or reserved')
}
export function reserveSheetsSourceActivity(journal: EditJournal): () => void {
  assertSheetsSourceQuiescent(journal)
  const token = { afterRelease: [] as (() => void)[] }
  reservations.set(journal, token)
  return () => {
    if (reservations.get(journal) !== token) return
    reservations.delete(journal)
    for (const action of token.afterRelease) queueMicrotask(action)
  }
}

/** Defer destructive source teardown until the synchronous adoption releases. */
export function afterSheetsSourceReservation(journal: EditJournal, action: () => void): void {
  const reservation = reservations.get(journal)
  if (reservation) reservation.afterRelease.push(action)
  else action()
}
