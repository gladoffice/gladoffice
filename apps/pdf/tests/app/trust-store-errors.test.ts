// SPDX-License-Identifier: Apache-2.0
import { beforeAll, expect, it } from 'vitest';
import { changeLanguage, i18next, initI18n } from '@/app/i18n';
import { UserFacingError } from '@/app/error-message';
import { inspectCertificates, useTrustStore } from '@/app/protect/trustStore';

beforeAll(async () => {
  await initI18n();
  await changeLanguage('de');
});

const refusal = async (work: () => unknown) => {
  try {
    await work();
  } catch (error) {
    return error;
  }
  throw new Error('expected a refusal');
};

it('PDF trust store refusals are translated, never engine text', async () => {
  const unreadable = await refusal(() => inspectCertificates(new Uint8Array([1, 2, 3])));
  expect(unreadable).toBeInstanceOf(UserFacingError);
  expect((unreadable as Error).message).toBe(i18next.t('signatures.certificateUnreadable'));

  const large = await refusal(() => inspectCertificates(new Uint8Array(2_000_001)));
  expect((large as Error).message).toBe(i18next.t('signatures.certificateTooLarge'));

  const many = Array.from({ length: 101 }, (_, i) => ({
    fingerprint: String(i),
    name: `C${i}`,
    expires: '2030-01-01T00:00:00.000Z',
    der: '',
  }));
  const full = await refusal(() => useTrustStore.getState().add(many));
  expect(full).toBeInstanceOf(UserFacingError);
  expect((full as Error).message).toBe(i18next.t('signatures.tooManyCertificates'));
  expect(i18next.t('signatures.tooManyCertificates')).not.toMatch(/^signatures\./);
});
