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
/** A source reservation held across a whole transaction, including its awaits. */
export interface SheetsSourceHold {
  readonly journal: EditJournal
  readonly held: boolean
  release(): void
}
const holdTokens = new WeakMap<SheetsSourceHold, object>()
/** `hold` lets its owner nest exact source sequences inside the held reservation. */
export function assertSheetsSourceQuiescent(journal: EditJournal, hold?: SheetsSourceHold): void {
  const reservation = reservations.get(journal)
  if ((reservation && (!hold || holdTokens.get(hold) !== reservation)) || activities.has(journal))
    throw new Error('Workbook source is busy or reserved')
}
export function holdSheetsSource(journal: EditJournal): SheetsSourceHold {
  assertSheetsSourceQuiescent(journal)
  const token = { afterRelease: [] as (() => void)[] }
  reservations.set(journal, token)
  const hold: SheetsSourceHold = {
    journal,
    get held() {
      return reservations.get(journal) === token
    },
    release() {
      if (reservations.get(journal) !== token) return
      reservations.delete(journal)
      for (const action of token.afterRelease) queueMicrotask(action)
    },
  }
  holdTokens.set(hold, token)
  return hold
}
export function reserveSheetsSourceActivity(
  journal: EditJournal,
  hold?: SheetsSourceHold,
): () => void {
  if (hold) {
    // Nested inside the owner's hold: the outer hold keeps the barrier.
    assertSheetsSourceQuiescent(journal, hold)
    return () => {}
  }
  const created = holdSheetsSource(journal)
  return () => created.release()
}

/** Defer destructive source teardown until the synchronous adoption releases. */
export function afterSheetsSourceReservation(journal: EditJournal, action: () => void): void {
  const reservation = reservations.get(journal)
  if (reservation) reservation.afterRelease.push(action)
  else action()
}
