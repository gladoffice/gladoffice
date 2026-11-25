// SPDX-License-Identifier: Apache-2.0
/**
 * Serialises page render work so that scrolling stays responsive: one job at a time and
 * at most one started per frame, visible pages before thumbnails, and jobs whose key was
 * superseded are skipped. A job may answer later (a render in the PDFium worker,
 * `pageMirror.ts`); the next one starts once it has.
 */
type Priority = 0 | 1 | 2; // 0 = visible page, 1 = near page, 2 = thumbnail

interface Job<T> {
  key: string;
  priority: Priority;
  run: () => T | Promise<T>;
  resolve: (v: T) => void;
  reject: (e: unknown) => void;
  cancelled: boolean;
}

const queue: Job<unknown>[] = [];
const byKey = new Map<string, Job<unknown>>();
let scheduled = false;
let running = false;

function schedule(): void {
  if (scheduled || running) return;
  scheduled = true;
  const later =
    typeof requestAnimationFrame === 'function'
      ? (cb: () => void) => requestAnimationFrame(() => cb())
      : (cb: () => void) => setTimeout(cb, 0);
  later(pump);
}

async function pump(): Promise<void> {
  scheduled = false;
  queue.sort((a, b) => a.priority - b.priority);
  const job = queue.shift();
  if (!job) return;
  byKey.delete(job.key);
  if (!job.cancelled) {
    running = true;
    try {
      job.resolve(await job.run());
    } catch (e) {
      job.reject(e);
    } finally {
      running = false;
    }
  }
  if (queue.length) schedule();
}

export function enqueueRender<T>(
  key: string,
  priority: Priority,
  run: () => T | Promise<T>,
): Promise<T> {
  const existing = byKey.get(key);
  if (existing) {
    existing.cancelled = true;
    existing.reject(new RenderCancelled());
    const idx = queue.indexOf(existing);
    if (idx >= 0) queue.splice(idx, 1);
  }
  return new Promise<T>((resolve, reject) => {
    const job: Job<T> = { key, priority, run, resolve, reject, cancelled: false };
    queue.push(job as Job<unknown>);
    byKey.set(key, job as Job<unknown>);
    schedule();
  });
}

export function cancelRender(key: string): void {
  const job = byKey.get(key);
  if (!job) return;
  job.cancelled = true;
  job.reject(new RenderCancelled());
  byKey.delete(key);
  const idx = queue.indexOf(job);
  if (idx >= 0) queue.splice(idx, 1);
}

export class RenderCancelled extends Error {
  constructor() {
    super('render cancelled');
    this.name = 'RenderCancelled';
  }
}
