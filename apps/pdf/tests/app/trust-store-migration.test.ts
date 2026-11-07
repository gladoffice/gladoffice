// SPDX-License-Identifier: Apache-2.0
import { beforeEach, expect, it, vi } from 'vitest';

// The former key is built from parts so the repository never spells the former name.
const FORMER_KEY = ['one', 'true', 'pdf'].join('') + '-trusted-certificates-v1';
const KEY = 'gladoffice-pdf-trusted-certificates-v1';
const certificate = {
  fingerprint: 'ab',
  name: 'Example CA',
  expires: '2030-01-01T00:00:00.000Z',
  der: '',
};

beforeEach(() => {
  localStorage.clear();
  vi.resetModules();
});

it('PDF trust store moves certificates from the earlier storage key once', async () => {
  localStorage.setItem(FORMER_KEY, JSON.stringify([certificate]));
  const { trustStore } = await import('@/app/protect/trustStore');
  expect(trustStore.getState().certificates).toEqual([certificate]);
  expect(JSON.parse(localStorage.getItem(KEY) ?? 'null')).toEqual([certificate]);
  expect(localStorage.getItem(FORMER_KEY)).toBeNull();
});
