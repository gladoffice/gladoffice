// SPDX-License-Identifier: Apache-2.0
import { beforeEach, expect, it, vi } from 'vitest';

const KEY = 'gladoffice.pdf.trustedCertificates';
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

it('PDF trust store loads and removes trusted certificates', async () => {
  localStorage.setItem(KEY, JSON.stringify([certificate]));
  const { trustStore } = await import('@/app/protect/trustStore');
  expect(trustStore.getState().certificates).toEqual([certificate]);
  trustStore.getState().remove(certificate.fingerprint);
  expect(trustStore.getState().certificates).toEqual([]);
  expect(JSON.parse(localStorage.getItem(KEY) ?? 'null')).toEqual([]);
});
