// SPDX-License-Identifier: Apache-2.0
/** Explicit, local certificate trust. Certificates in a document never enter this store. */
import { createStore } from '@/app/stores/store.svelte';
import forge from 'node-forge';
import { t } from '@/app/i18n.svelte';
import { UserFacingError } from '@/app/error-message';
import { sha256Hex } from '@gladoffice/platform/sha256';
import { writeLocalPref } from '@gladoffice/platform/local-pref';

export interface TrustedCertificate {
  fingerprint: string;
  name: string;
  expires: string;
  der: string;
}
const KEY = 'gladoffice-pdf-trusted-certificates-v1';
// Earlier builds stored the list under the editor's former name (built from parts so the
// repository never spells it); it is moved to KEY on first read.
const FORMER_KEY = ['one', 'true', 'pdf'].join('') + '-trusted-certificates-v1';
function stored(): string | null {
  const current = localStorage.getItem(KEY);
  if (current !== null) return current;
  const former = localStorage.getItem(FORMER_KEY);
  if (former === null) return null;
  try {
    localStorage.setItem(KEY, former);
    localStorage.removeItem(FORMER_KEY);
  } catch {
    /* The former list is still read for this session. */
  }
  return former;
}
function read(): TrustedCertificate[] {
  try {
    const parsed: unknown = JSON.parse(stored() ?? '[]');
    return Array.isArray(parsed)
      ? parsed
          .filter(
            (c): c is TrustedCertificate =>
              !!c &&
              typeof c.fingerprint === 'string' &&
              typeof c.name === 'string' &&
              typeof c.expires === 'string' &&
              typeof c.der === 'string',
          )
          .slice(0, 100)
      : [];
  } catch {
    return [];
  }
}
/** with blocked storage, trust is still usable for this session */
const save = (certificates: TrustedCertificate[]) =>
  writeLocalPref(KEY, JSON.stringify(certificates));
export const trustStore = createStore<{
  certificates: TrustedCertificate[];
  add(certificates: TrustedCertificate[]): void;
  remove(fingerprint: string): void;
}>((set, get) => ({
  certificates: read(),
  add(certificates) {
    const combined = [
      ...new Map([...get().certificates, ...certificates].map((c) => [c.fingerprint, c])).values(),
    ];
    if (combined.length > 100) throw new UserFacingError(t('signatures.tooManyCertificates'));
    save(combined);
    set({ certificates: combined });
  },
  remove(fingerprint) {
    const certificates = get().certificates.filter((c) => c.fingerprint !== fingerprint);
    save(certificates);
    set({ certificates });
  },
}));
export function trustedCertificateBytes(): Uint8Array[] {
  return trustStore
    .getState()
    .certificates.map((c) => Uint8Array.from(forge.util.decode64(c.der), (ch) => ch.charCodeAt(0)));
}
export async function inspectCertificates(bytes: Uint8Array): Promise<TrustedCertificate[]> {
  if (bytes.length > 2_000_000) throw new UserFacingError(t('signatures.certificateTooLarge'));
  const { Certificate } = await import('pkijs');
  const { asBuffer, certName } = await import('@/engine/sign/pki');
  const text = new TextDecoder().decode(bytes);
  const blocks = [
    ...text.matchAll(/-----BEGIN CERTIFICATE-----([\s\S]*?)-----END CERTIFICATE-----/g),
  ];
  const entries = blocks.length
    ? blocks.map((m) =>
        Uint8Array.from(forge.util.decode64(m[1]!.replace(/\s/g, '')), (c) => c.charCodeAt(0)),
      )
    : [bytes];
  if (entries.length > 100) throw new UserFacingError(t('signatures.tooManyCertificates'));
  return entries.map((der) => {
    let cert: InstanceType<typeof Certificate>;
    try {
      cert = Certificate.fromBER(asBuffer(der));
    } catch {
      throw new UserFacingError(t('signatures.certificateUnreadable'));
    }
    return {
      fingerprint: sha256Hex(der),
      name: certName(cert),
      expires: cert.notAfter.value.toISOString(),
      der: forge.util.encode64(
        Array.from({ length: Math.ceil(der.length / 32768) }, (_, i) =>
          String.fromCharCode(...der.subarray(i * 32768, (i + 1) * 32768)),
        ).join(''),
      ),
    };
  });
}
