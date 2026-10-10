// SPDX-License-Identifier: Apache-2.0
/** A live editor's mutation barrier. Isolated staging editors need no gate. */
export interface MutationLease {
  release(): void;
}

export class MutationReservedError extends Error {
  constructor() {
    super('The document is reserved for an output transaction');
    this.name = 'MutationReservedError';
  }
}

export class MutationGate {
  private active = 0;
  private reservation: MutationLease | null = null;
  private listeners = new Set<() => void>();

  get reserved(): boolean {
    return this.reservation !== null;
  }

  /** Hold through all awaits and synchronous publication/subscriber callbacks. */
  enter(): MutationLease {
    if (this.reserved) throw new MutationReservedError();
    this.active++;
    let live = true;
    return {
      release: () => {
        if (!live) return;
        live = false;
        this.active--;
      },
    };
  }

  /** Identity check for private privileged commits; structural lookalikes never authorize. */
  ownsReservation(token: MutationLease): boolean {
    return this.reservation === token;
  }

  /** Busy means conflict, never an optimistic acknowledgement of quiescence. */
  reserve(): MutationLease | null {
    if (this.active || this.reserved) return null;
    let live = true;
    const reservation = {
      release: () => {
        if (!live) return;
        live = false;
        this.reservation = null;
        this.notify();
      },
    };
    this.reservation = reservation;
    this.notify();
    return reservation;
  }

  /** Only authoritative editor disposal may release a reservation without its token. */
  releaseReservation(): void {
    this.reservation?.release();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    for (const listener of [...this.listeners]) {
      // Presentation observers cannot break the authoritative lock lifecycle.
      try {
        listener();
      } catch {
        /* the mutation barrier remains authoritative */
      }
    }
  }
}
