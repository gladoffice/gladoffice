// SPDX-License-Identifier: Apache-2.0
import type { StoreApi } from 'zustand';
import type { MutationLease } from '@/engine/mutation-reservation';
import { pdfMutationGate } from './mutation-reservation';

let notifications: (() => void)[] | null = null;

/** Install inside the Zustand initializer so React's captured api is wrapped too. */
export function deferStagedPublications<T>(api: StoreApi<T>): void {
  const subscribe = api.subscribe;
  api.subscribe = (listener) => {
    let active = true;
    const unsubscribe = subscribe((state, previous) => {
      if (notifications)
        notifications.push(() => {
          if (active) listener(state, previous);
        });
      else listener(state, previous);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  };
}

/** Only a fully validated private staged commit may batch observable publication. */
export function publishStagedCommit<T>(
  token: MutationLease,
  adopt: () => T,
): { value: T; observerFailures: number } {
  if (!pdfMutationGate.ownsReservation(token))
    throw new Error('Invalid staged publication authority');
  if (notifications) throw new Error('A staged publication is already active');
  const pending: (() => void)[] = [];
  notifications = pending;
  let value!: T;
  let adoptionFailure: unknown;
  let failed = false;
  try {
    value = adopt();
  } catch (error) {
    failed = true;
    adoptionFailure = error;
  } finally {
    notifications = null;
  }
  let observerFailures = 0;
  for (const notify of pending) {
    // Both stores and the durable decision are already installed. A presentation
    // failure cannot turn this into an unchanged edit or stop another observer.
    try {
      notify();
    } catch {
      observerFailures++;
    }
  }
  if (failed) throw adoptionFailure;
  return { value, observerFailures };
}
