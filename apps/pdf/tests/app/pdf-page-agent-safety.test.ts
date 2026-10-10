// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest';
import {
  capturePdfPageAgentScope,
  checkPdfPageAgentSafety,
  type PdfPageAgentLiveState,
} from '@/app/ai/page-operation-safety';
import type { PdfPageOperation } from '@/app/ai/page-operation-catalog';

const source = () => ({
  tabId: 'tab-a',
  sourceGeneration: 1,
  revision: 2,
  pageRevisions: [3, 4],
  providerGeneration: 5,
  runId: 'run-a',
});
const current = (): PdfPageAgentLiveState => ({
  ...source(),
  providerConfigured: true,
  documentOpen: true,
  loading: false,
  disposed: false,
  permissions: { modify: true, copy: true },
  canOpenNew: true,
});
const operation: PdfPageOperation = { kind: 'rotate', indices: [0], quarterTurns: 1 };

it('PDF page scope capture does not follow later revision-array changes', () => {
  const initial = source();
  const captured = capturePdfPageAgentScope(initial);
  initial.pageRevisions[0] = 99;
  initial.tabId = 'tab-b';
  expect(captured).toEqual(source());
  expect(Object.isFrozen(captured)).toBe(true);
  expect(Object.isFrozen(captured.pageRevisions)).toBe(true);
});

it('PDF page scope capture includes only identity and revision fields', () => {
  const hostState = { ...source(), apiKey: 'mock-secret-sentinel', privateText: 'body-sentinel' };
  const scope = capturePdfPageAgentScope(hostState);
  expect(scope).toEqual(source());
  expect(JSON.stringify(scope)).not.toContain('sentinel');
});

it('PDF page safety accepts a current authorized operation without a busy permission flag', () => {
  expect(checkPdfPageAgentSafety(operation, capturePdfPageAgentScope(source()), current())).toEqual(
    { ok: true },
  );
});

it.each([
  [{ providerConfigured: false }, 'provider-unavailable'],
  [{ providerGeneration: 6 }, 'provider-changed'],
  [{ documentOpen: false }, 'document-unavailable'],
  [{ loading: true }, 'document-unavailable'],
  [{ disposed: true }, 'document-unavailable'],
  [{ tabId: 'tab-b' }, 'stale-scope'],
  [{ sourceGeneration: 2 }, 'stale-scope'],
  [{ revision: 3 }, 'stale-scope'],
  [{ pageRevisions: [4, 4] }, 'stale-scope'],
  [{ pageRevisions: [3] }, 'stale-scope'],
  [{ runId: 'run-b' }, 'stale-scope'],
  [{ permissions: { modify: false, copy: true } }, 'permission-denied'],
] as const)('PDF page safety rejects changed live state %j', (changed, reason) => {
  expect(
    checkPdfPageAgentSafety(operation, capturePdfPageAgentScope(source()), {
      ...current(),
      ...changed,
    }),
  ).toEqual({ ok: false, reason });
});

it('PDF page safety rejects cancellation even when current permissions allow the edit', () => {
  const controller = new AbortController();
  controller.abort();
  expect(
    checkPdfPageAgentSafety(
      operation,
      capturePdfPageAgentScope(source()),
      current(),
      controller.signal,
    ),
  ).toEqual({ ok: false, reason: 'canceled' });
});

it.each([
  { kind: 'list', indices: [0] },
  { kind: 'nup', options: { perSheet: 2, direction: 'horizontal', separator: false } },
  { kind: 'splitGrid', count: 4 },
] satisfies PdfPageOperation[])(
  'PDF page safety uses copy permission for $kind',
  (copyOperation) => {
    const scope = capturePdfPageAgentScope(source());
    const live = current();
    live.permissions.modify = false;
    expect(checkPdfPageAgentSafety(copyOperation, scope, live)).toEqual({ ok: true });
    live.permissions.copy = false;
    expect(checkPdfPageAgentSafety(copyOperation, scope, live)).toEqual({
      ok: false,
      reason: 'permission-denied',
    });
  },
);

it('PDF page safety requires an unsaved-output host only for derived documents', () => {
  const live = { ...current(), canOpenNew: false };
  const scope = capturePdfPageAgentScope(source());
  expect(checkPdfPageAgentSafety({ kind: 'splitGrid', count: 2 }, scope, live)).toEqual({
    ok: false,
    reason: 'output-unavailable',
  });
  expect(checkPdfPageAgentSafety({ kind: 'list', indices: [0] }, scope, live)).toEqual({
    ok: true,
  });
  expect(checkPdfPageAgentSafety(operation, scope, live)).toEqual({ ok: true });
});
