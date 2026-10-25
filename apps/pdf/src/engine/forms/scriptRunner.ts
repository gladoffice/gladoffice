// SPDX-License-Identifier: Apache-2.0
/**
 * Where form scripts run. Browsers use a dedicated worker that is terminated
 * (and recreated on the next call) when a script overstays its budget; tests
 * install an in-process runner with `setFormScriptRunner`.
 */
import { SCRIPT_LIMITS, type FormScriptRequest, type FormScriptResult } from './sandbox';

export type FormScriptRunner = (req: FormScriptRequest) => Promise<FormScriptResult>;

let runner: FormScriptRunner | null = null;

export function setFormScriptRunner(next: FormScriptRunner | null): void {
  runner = next;
}

export function getFormScriptRunner(): FormScriptRunner {
  runner ??= createWorkerRunner();
  return runner;
}

/** Extra time for the first call, which also compiles the QuickJS module. */
const STARTUP_GRACE_MS = 10_000;

function createWorkerRunner(): FormScriptRunner {
  let worker: Worker | null = null;
  let warm = false;
  let serial = 0;
  const pending = new Map<
    number,
    {
      req: FormScriptRequest;
      resolve: (r: FormScriptResult) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  const failAll = (error: string) => {
    for (const [id, p] of pending) {
      clearTimeout(p.timer);
      p.resolve({ rc: true, value: p.req.value, writes: {}, alerts: [], error });
      pending.delete(id);
    }
  };
  const kill = (error: string) => {
    worker?.terminate();
    worker = null;
    warm = false;
    failAll(error);
  };
  const spawn = (): Worker => {
    const w = new Worker(new URL('./script.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = ({
      data,
    }: MessageEvent<{ id: number; result?: FormScriptResult; error?: string }>) => {
      const p = pending.get(data.id);
      if (!p) return;
      pending.delete(data.id);
      clearTimeout(p.timer);
      warm = true;
      p.resolve(
        data.result ?? {
          rc: true,
          value: p.req.value,
          writes: {},
          alerts: [],
          error: data.error ?? 'Script failed',
        },
      );
    };
    w.onerror = (event) => kill(event.message || 'Form script worker failed');
    return w;
  };
  return (req) =>
    new Promise<FormScriptResult>((resolve) => {
      worker ??= spawn();
      const id = ++serial;
      const budget = SCRIPT_LIMITS.timeMs + 2000 + (warm ? 0 : STARTUP_GRACE_MS);
      const timer = setTimeout(() => kill('Script timed out'), budget);
      pending.set(id, { req, resolve, timer });
      worker.postMessage({ id, req });
    });
}
