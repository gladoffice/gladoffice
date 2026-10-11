// SPDX-License-Identifier: Apache-2.0
import type { AgentErrorCode, AgentSurface, Reply, UndoStatus } from '@gladoffice/platform';
import type * as Run from './run-contract';
import type { PdfAgentSurface } from './agent-surface';

/**
 * The PDF agent behind the plain shared contract (docs/spec/agent-rpc.md). The PDF
 * run ledger keeps its own stamps and operation IDs for its selective inverses; the
 * shell sees only inspect, run, execute and undo.
 */
export function createPdfSharedSurface(pdf: PdfAgentSurface, sessionId: string): AgentSurface {
  let sequence = 0;
  let granted: Promise<Run.Reply<Run.RunState[]>> | undefined;
  /** The context each run started from, and the stamp its last edit left. */
  const runs = new Map<string, Run.DocumentStamp>();
  const request = () => ({ sessionId, requestId: `${sessionId}:pdf:${++sequence}` });
  const code = (legacy: Run.AgentErrorCode): AgentErrorCode =>
    legacy === 'aborted' || legacy === 'expired'
      ? 'stale'
      : legacy === 'conflict'
        ? 'busy'
        : legacy === 'indeterminate'
          ? 'invalid'
          : legacy;
  const convert = <T>(reply: Run.Reply<T>): Reply<T> =>
    reply.ok ? reply : { ok: false, code: code(reply.code), message: reply.message };
  // The dock only asks with a configured provider; the PDF run ledger wants one grant.
  const grant = () => (granted ??= pdf.setAccess({ generation: 1, available: true }));
  const inspect = async (selectionId?: string) => {
    const access = await grant();
    if (!access.ok) {
      granted = undefined;
      return access;
    }
    return pdf.inspect({ ...request(), ...(selectionId ? { selectionId } : {}) });
  };
  return {
    async inspect({ selectionId }) {
      const reply = await inspect(selectionId);
      if (!reply.ok) return convert(reply);
      const { manifest, document, selection } = reply.value;
      return {
        ok: true,
        value: {
          manifest: {
            domain: 'pdf',
            tools: manifest.tools.map((entry) => entry.tool),
            systemPrompt: manifest.systemPrompt,
          },
          document,
          selection,
        },
      };
    },
    async beginRun({ runId, selectionId, attachmentIds }) {
      const context = await inspect(selectionId);
      if (!context.ok) return convert(context);
      const begun = await pdf.beginRun({
        ...request(),
        runId,
        contextId: context.value.contextId,
        expected: context.value.stamp,
        policyRevision: context.value.manifest.policyRevision,
        accessGeneration: 1,
        attachmentIds,
      });
      if (!begun.ok) return convert(begun);
      runs.set(runId, context.value.stamp);
      return { ok: true, value: null };
    },
    async execute({ runId, call }) {
      const expected = runs.get(runId);
      if (!expected) return { ok: false, code: 'stale', message: 'The run has ended.' };
      const reply = await pdf.execute({
        ...request(),
        runId,
        operationId: `${runId}:${++sequence}`,
        expected,
        call,
      });
      if (!reply.ok) return convert(reply);
      if (reply.value.receipts.length) runs.set(runId, reply.value.current);
      return {
        ok: true,
        value: { ...reply.value.execution, mutated: reply.value.receipts.length > 0 },
      };
    },
    async endRun({ runId }) {
      if (!runs.has(runId)) return { ok: true, value: null };
      runs.delete(runId);
      await pdf.endRun({ ...request(), runId, outcome: 'canceled' });
      return { ok: true, value: null };
    },
    async undoRun({ runId }) {
      const context = await inspect();
      if (!context.ok) return convert(context);
      const reply = await pdf.undo({
        ...request(),
        target: { runId },
        expected: context.value.stamp,
      });
      if (!reply.ok) return convert(reply);
      const status: UndoStatus =
        reply.value.status === 'undone'
          ? 'undone'
          : reply.value.status === 'conflict'
            ? 'not-latest'
            : 'gone';
      return { ok: true, value: status };
    },
  };
}
