// SPDX-License-Identifier: Apache-2.0
/**
 * Where Annotate for AI (docs/spec/ai.md, PDF editor) shows once it is loaded: the page view, the
 * app and the File row draw what is here. Nothing of it loads before an AI is reachable.
 */
import type { Component } from 'svelte';
import type { AgentToolCapability, EditorContext, ToolExecution } from '@gladoffice/platform';
import type { AnnotateHost } from '@gladoffice/annotate/host';
import type { AnnotateState } from '@gladoffice/annotate/state';
import { recordUncaughtError } from '@gladoffice/platform/error-report';

export type AnnotateContext = Pick<EditorContext, 'agentHost' | 'agentSessionId' | 'onAnnotate'>;
export interface AnnotateParts {
  readonly state: AnnotateState;
  readonly t: AnnotateHost['t'];
  /** hands a set to the in-app AI */
  readonly send: AnnotateHost['send'];
  /** an AI is reachable and the PDF takes marks */
  offered(): boolean;
  toggle(): void;
  readonly Layer: Component<{ pageIndex: number; zoom: number; revision: number }>;
  readonly Bar: Component<Pick<AnnotateHost, 't' | 'send'>>;
  /** the set the user sent, for the agent surface; null while none waits */
  sent(): { tool: AgentToolCapability; note: string; read(): ToolExecution } | null;
}

class AnnotateSlot {
  parts = $state.raw<AnnotateParts | null>(null);
}
export const annotateSlot = new AnnotateSlot();

/** Annotate is there while an AI is reachable, and gone with the last one. */
export function annotateFor(context: AnnotateContext) {
  let ai = { app: false, pictures: true, outside: [] as string[] };
  let session: Promise<{ reach(now: typeof ai): void; stop(): void }> | undefined;
  let disposed = false;
  const wanted = () => !disposed && (ai.app || ai.outside.length > 0);
  function reach(change: Partial<typeof ai>) {
    ai = { ...ai, ...change };
    if (!session && !wanted()) return;
    const own = (session ??= import('./session.svelte').then((module) =>
      module.startAnnotate(context),
    ));
    own.then(
      (started) => {
        if (session !== own) return;
        if (wanted()) return started.reach(ai);
        session = undefined;
        started.stop();
      },
      (error: unknown) => {
        // as the Ask AI controls: no Annotate, and the next change tries again
        session = undefined;
        recordUncaughtError(error);
      },
    );
  }
  return {
    reach,
    dispose() {
      disposed = true;
      reach({});
    },
  };
}
