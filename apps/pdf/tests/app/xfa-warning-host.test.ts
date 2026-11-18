// SPDX-License-Identifier: Apache-2.0
import '../engine/helpers/pdfium';
import { fireEvent, screen, waitFor } from '@testing-library/dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import XfaWarningHost from '@/app/components/dialogs/XfaWarningHost.svelte';
import { installXfaWarningSession, xfaWarningStore } from '@/app/forms/xfa-session';
import type { XfaWarningSnapshot } from '@/app/forms/xfa-warning';
import { PdfDocument } from '@/engine/pdfium/document';
import { initI18n, i18next } from '@/app/i18n';
import { xfaFixture } from '../engine/helpers/xfa';

const sessions: ReturnType<typeof installXfaWarningSession>[] = [];
const documents: PdfDocument[] = [];
let component: ReturnType<typeof mount>;
beforeEach(async () => {
  await initI18n('en');
});
afterEach(async () => {
  await unmount(component);
  for (const session of sessions.splice(0)) session.dispose();
  for (const doc of documents.splice(0)) if (!doc.isDisposed) doc.dispose();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

function render() {
  const target = document.createElement('div');
  document.body.append(target);
  component = mount(XfaWarningHost, { target });
  flushSync();
}

async function install() {
  const doc = await PdfDocument.open(xfaFixture('foreground', true));
  documents.push(doc);
  let snapshot: XfaWarningSnapshot = {
    document: doc,
    documentKey: {},
    revision: 0,
    canSave: true,
    willRewrite: true,
  };
  const session = installXfaWarningSession(() => snapshot);
  sessions.push(session);
  return {
    session,
    change(patch: Partial<XfaWarningSnapshot>) {
      snapshot = { ...snapshot, ...patch };
    },
  };
}
function button(key: string) {
  return screen.getByRole('button', { name: i18next.t(key) });
}
function beginSave(session: ReturnType<typeof installXfaWarningSession>) {
  let promise!: Promise<boolean>;
  flushSync(() => {
    promise = session.beforeSave('user');
  });
  return promise;
}

it('mounted XFA host accepts the current save request and removes its modal', async () => {
  const { session } = await install();
  render();
  const result = beginSave(session);
  expect(screen.getByRole('dialog', { name: i18next.t('forms.xfa.saveTitle') })).toBeVisible();
  expect(button('common.cancel')).toHaveFocus();
  fireEvent.click(button('forms.xfa.continueSave'));
  await expect(result).resolves.toBe(true);
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(xfaWarningStore.getState().state).toBeNull();
});

it('mounted XFA host cannot apply an old response to a newly installed session', async () => {
  const old = await install();
  render();
  const oldResult = beginSave(old.session);
  const stale = xfaWarningStore.getState();
  const next = await install();
  flushSync();
  await expect(oldResult).resolves.toBe(false);
  const nextResult = beginSave(next.session);
  const settled = vi.fn();
  void nextResult.then(settled);
  const current = xfaWarningStore.getState();
  expect(current.state).not.toBe(stale.state);
  flushSync(() => {
    stale.respond(stale.state!, true);
    current.respond(stale.state!, true);
    old.session.dispose();
  });
  await Promise.resolve();
  expect(settled).not.toHaveBeenCalled();
  expect(xfaWarningStore.getState().state).toBe(current.state);
  expect(screen.getByRole('dialog')).toBeVisible();
  fireEvent.click(button('forms.xfa.continueSave'));
  await expect(nextResult).resolves.toBe(true);
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});

it('mounted XFA host rejects an old token after the same session starts a newer save', async () => {
  const { session, change } = await install();
  render();
  const oldResult = beginSave(session);
  const stale = xfaWarningStore.getState();
  flushSync(() => {
    change({ revision: 1 });
    session.sync();
  });
  await expect(oldResult).resolves.toBe(false);
  const result = beginSave(session);
  const current = xfaWarningStore.getState().state;
  flushSync(() => stale.respond(stale.state!, true));
  expect(xfaWarningStore.getState().state).toBe(current);
  expect(screen.getByRole('dialog')).toBeVisible();
  fireEvent.click(button('common.cancel'));
  await expect(result).resolves.toBe(false);
});

it.each(['button', 'escape', 'unmount', 'session-close'] as const)(
  'mounted XFA host cancels through %s and restores its launcher',
  async (method) => {
    const { session } = await install();
    const launcher = document.createElement('button');
    launcher.textContent = 'Save launcher';
    document.body.append(launcher);
    launcher.focus();
    render();
    const result = beginSave(session);
    if (method === 'button') fireEvent.click(button('common.cancel'));
    if (method === 'escape')
      fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
    if (method === 'unmount') {
      await unmount(component);
      flushSync();
    }
    if (method === 'session-close') flushSync(() => session.dispose());
    await expect(result).resolves.toBe(false);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(xfaWarningStore.getState().state).toBeNull();
    expect(launcher).toHaveFocus();
  },
);

it('mounted XFA open notice closes without authorizing a later user save', async () => {
  const { session } = await install();
  render();
  flushSync(() => session.sync());
  expect(screen.getByRole('dialog', { name: i18next.t('forms.xfa.title') })).toBeVisible();
  expect(screen.queryByRole('button', { name: i18next.t('forms.xfa.continueSave') })).toBeNull();
  // the title bar's close button and the footer's Close both dismiss the notice
  const closers = screen.getAllByRole('button', { name: i18next.t('common.close') });
  expect(closers).toHaveLength(2);
  fireEvent.click(closers.at(-1)!);
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  const result = beginSave(session);
  expect(screen.getByRole('dialog', { name: i18next.t('forms.xfa.saveTitle') })).toBeVisible();
  fireEvent.click(button('common.cancel'));
  await expect(result).resolves.toBe(false);
});
